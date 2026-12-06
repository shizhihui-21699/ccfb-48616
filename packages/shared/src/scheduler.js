// ---------------------------------------------------------------------------
// 换景提示排程器
//
// 约束处理:
//  1. 纵深重叠 + 反向交错 -> 强制串行(前驱图),同向可同波
//  2. 纵深重叠且静止杆占着行程 -> 阻断,提示先让位
//  3. 过载 -> 硬阻断;失衡 -> 锁止(整改签名放行,或标记需双人确认留痕)
//  4. 单波电机总功率 <= powerLimitKw,波间安全间隔
//  5. 超音乐时长:先砍 P2 再砍 P1(逐档重排),P0 必保;仍超时则如实报超时
// ---------------------------------------------------------------------------
import { buildScheduledMove, currentLoad, depthEnvelopeOverlap, evaluateBalance, lowestPointOf, round1, round2, sumPower, travelRangesCross, } from './rules.js';
export function scheduleCue(cue, bars, settings) {
    const issues = [];
    const barMap = new Map(bars.map((b) => [b.id, b]));
    // ---- 1. 基础校验 + 构造动作 -------------------------------------------
    const seen = new Set();
    const raw = [];
    let blocked = false;
    for (const m of cue.moves) {
        const bar = barMap.get(m.barId);
        if (!bar) {
            blocked = true;
            issues.push({
                level: 'block',
                kind: 'bar-not-found',
                message: `提示 ${cue.cueNo}:吊杆 ${m.barId} 不存在`,
                barIds: [m.barId],
            });
            continue;
        }
        if (seen.has(m.barId)) {
            blocked = true;
            issues.push({
                level: 'block',
                kind: 'duplicate-bar',
                message: `提示 ${cue.cueNo}:吊杆 ${bar.name} 在同一提示中出现多次`,
                barIds: [m.barId],
            });
            continue;
        }
        seen.add(m.barId);
        raw.push(buildScheduledMove(bar, m));
    }
    if (blocked) {
        return emptySchedule(raw, issues, true, cue);
    }
    // ---- 2. 负载/配重闸门 -------------------------------------------------
    for (const sm of raw) {
        const bar = barMap.get(sm.barId);
        const bal = evaluateBalance(bar, settings);
        if (bal.state === 'overloaded') {
            blocked = true;
            issues.push({ level: 'block', kind: 'overload', message: bal.message, barIds: [bar.id] });
        }
        else if (bal.state === 'unbalanced') {
            if (bar.counterweightRectified) {
                issues.push({
                    level: 'info',
                    kind: 'info',
                    message: `${bal.message};配重班组已签名整改,允许本提示动作`,
                    barIds: [bar.id],
                });
            }
            else if (bar.overrideActive) {
                sm.needsOverrideAck = true;
                issues.push({
                    level: 'warn',
                    kind: 'unbalanced',
                    message: `${bal.message};已启用双人强制确认,执行时需操作员再次确认并留痕`,
                    barIds: [bar.id],
                });
            }
            else {
                blocked = true;
                issues.push({
                    level: 'block',
                    kind: 'unbalanced',
                    message: `${bal.message};请先在配重管理中签名整改,或启用双人强制确认`,
                    barIds: [bar.id],
                });
            }
        }
    }
    // ---- 3. 碰撞建模 -------------------------------------------------------
    // predecessors[x] = 必须在 x 之前完成的动作下标集合
    const predecessors = raw.map(() => new Set());
    const movingIds = new Set(raw.map((m) => m.barId));
    // 3a. 动作之间:纵深重叠 + 行程交错
    for (let i = 0; i < raw.length; i++) {
        for (let j = i + 1; j < raw.length; j++) {
            const a = raw[i];
            const b = raw[j];
            const barA = barMap.get(a.barId);
            const barB = barMap.get(b.barId);
            if (!depthEnvelopeOverlap(barA, barB))
                continue;
            const lowA = lowestPointOf(barA);
            const lowB = lowestPointOf(barB);
            const cross = travelRangesCross(a.from, lowA, a.to, b.from, lowB, b.to);
            if (!cross)
                continue;
            if (a.direction !== b.direction) {
                // 反向交错升降会挂住:编号小的先动(确定性策略),强制分波
                if (a.direction === 'out')
                    predecessors[i].add(j);
                else
                    predecessors[j].add(i);
                issues.push({
                    level: 'warn',
                    kind: 'depth-collision',
                    message: `吊杆 ${barA.name} 与 ${barB.name} 景片纵深重叠且反向交错,` +
                        `已强制串行:${barA.direction === a.direction ? barA.name : barB.name} 先动作`,
                    barIds: [barA.id, barB.id],
                });
            }
            else {
                issues.push({
                    level: 'info',
                    kind: 'depth-collision',
                    message: `吊杆 ${barA.name} 与 ${barB.name} 纵深重叠,同向同速升降,允许同波`,
                    barIds: [barA.id, barB.id],
                });
            }
        }
    }
    // 3b. 动作 vs 静止杆:静止杆占着行程且未停在安全端位 -> 阻断
    for (const sm of raw) {
        const mover = barMap.get(sm.barId);
        for (const staticBar of bars) {
            if (movingIds.has(staticBar.id))
                continue;
            if (!depthEnvelopeOverlap(mover, staticBar))
                continue;
            const parkedTop = staticBar.currentPosition <= settings.parkEpsilon;
            const parkedBottom = staticBar.currentPosition >= staticBar.travel - settings.parkEpsilon;
            if (parkedTop || parkedBottom)
                continue;
            const lowStatic = lowestPointOf(staticBar);
            const cross = travelRangesCross(sm.from, lowestPointOf(mover), sm.to, staticBar.currentPosition, lowStatic, staticBar.currentPosition);
            if (cross) {
                blocked = true;
                issues.push({
                    level: 'block',
                    kind: 'static-occupied',
                    message: `吊杆 ${mover.name} 升降行程与静止吊杆 ${staticBar.name} 的挂片冲突` +
                        `(纵深重叠、${staticBar.name} 悬在 ${round2(staticBar.currentPosition)}m 未归端位),` +
                        `请先把 ${staticBar.name} 升到栅顶或降至最低位`,
                    barIds: [mover.id, staticBar.id],
                });
            }
        }
    }
    if (blocked) {
        return emptySchedule(raw, issues, true, cue);
    }
    // ---- 4. 功率约束波次装箱 + 超时裁剪 -----------------------------------
    const full = packWaves(raw, predecessors, settings, issues);
    let active = raw.map((m) => m);
    let result = full;
    if (cue.musicDurationSec != null && result.makespanSec > cue.musicDurationSec) {
        const trimOrder = [...active].sort((a, b) => b.priority - a.priority || a.barId - b.barId);
        for (const victim of trimOrder) {
            if (victim.priority === 0)
                continue; // P0 必保,绝不裁剪
            const next = active.filter((m) => m !== victim);
            const trial = packWaves(next.map((m) => ({ ...m, wave: -1, startSec: 0, endSec: 0 })), rebuildPredecessors(next, predecessors, raw), settings, []);
            const deferredNames = barMap.get(victim.barId).name;
            active = next;
            result = trial;
            issues.push({
                level: 'warn',
                kind: 'deferred',
                message: `音乐时长 ${cue.musicDurationSec}s 不足,按优先级策略延后 P${victim.priority} 动作:` +
                    `吊杆 ${deferredNames}(需 ${round2(victim.durationSec)}s),并入下一提示处理`,
                barIds: [victim.barId],
            });
            if (result.makespanSec <= cue.musicDurationSec)
                break;
        }
    }
    const deferredMoves = raw
        .filter((m) => !active.some((a2) => a2.barId === m.barId))
        .map((m) => ({ ...m, deferred: true }));
    const meetsMusic = cue.musicDurationSec == null ? true : result.makespanSec <= cue.musicDurationSec;
    if (!meetsMusic) {
        const over = round2(result.makespanSec - (cue.musicDurationSec ?? 0));
        issues.push({
            level: 'warn',
            kind: 'overrun',
            message: `即使只保留 P0 必保动作,仍超音乐时长 ${over}s。` +
                `建议:提高电机速度/拆分提示/提前预置/与指挥确认延拍。P0 动作照常执行,不做静默删减。`,
        });
    }
    return {
        cueId: cue.id,
        waves: result.waves,
        moves: result.moves,
        deferredMoves,
        makespanSec: round2(result.makespanSec),
        powerPeak: result.powerPeak,
        issues,
        blocked: false,
        meetsMusic,
        musicDurationSec: cue.musicDurationSec,
    };
}
// ---------------------------------------------------------------------------
// 波次装箱:列表调度,每次取"前驱已完成"的就绪动作,按优先级贪心放入最早可容纳波
// ---------------------------------------------------------------------------
function packWaves(moves, predecessors, settings, issues) {
    const done = new Set();
    const waveOf = new Map();
    const waveBuckets = [];
    let blocked = false;
    const indexByBar = new Map(moves.map((m, i) => [m.barId, i]));
    while (done.size < moves.length) {
        const ready = [];
        for (let i = 0; i < moves.length; i++) {
            if (done.has(i))
                continue;
            const preds = predecessors[i];
            let ok = true;
            for (const p of preds) {
                // 前驱可能已被裁剪,按 barId 映射回现存下标
                const predBar = moves[p]?.barId;
                if (predBar == null)
                    continue;
                const liveIdx = indexByBar.get(predBar);
                if (!done.has(liveIdx)) {
                    ok = false;
                    break;
                }
            }
            if (ok)
                ready.push(i);
        }
        if (ready.length === 0) {
            // 前驱图成环(理论上方向规则不会产生),保护性中断
            blocked = true;
            issues.push({
                level: 'block',
                kind: 'depth-collision',
                message: '排程出现循环等待,请检查提示动作设置',
            });
            break;
        }
        // 高优先级、长耗时优先装箱,减少功率碎片
        ready.sort((a, b) => moves[a].priority - moves[b].priority ||
            moves[b].durationSec - moves[a].durationSec ||
            moves[a].barId - moves[b].barId);
        const waveIndex = waveBuckets.length;
        const bucket = [];
        let usedPower = 0;
        for (const i of ready) {
            const m = moves[i];
            if (m.power > settings.powerLimitKw + 1e-9) {
                blocked = true;
                issues.push({
                    level: 'block',
                    kind: 'power-exceeded',
                    message: `吊杆 ${m.barId} 单机电功率 ${m.power}kW 已超过提示总功率上限 ${settings.powerLimitKw}kW,无法排程`,
                    barIds: [m.barId],
                });
                continue;
            }
            if (usedPower + m.power <= settings.powerLimitKw + 1e-9) {
                bucket.push(m);
                waveOf.set(i, waveIndex);
                usedPower = round1(usedPower + m.power);
                done.add(i);
            }
        }
        if (bucket.length === 0) {
            // 全部就绪动作都装不下(单机超功率已阻断);避免死循环
            blocked = true;
            break;
        }
        waveBuckets.push(bucket);
    }
    // 时间轴:波内并行,波时长取最慢动作;波间加安全间隔
    const waves = [];
    let cursor = 0;
    let powerPeak = 0;
    for (let w = 0; w < waveBuckets.length; w++) {
        const bucket = waveBuckets[w];
        const waveDuration = Math.max(...bucket.map((m) => m.durationSec));
        const start = cursor;
        const end = round2(start + waveDuration);
        for (const m of bucket) {
            m.wave = w;
            m.startSec = round2(start);
            m.endSec = round2(start + m.durationSec);
        }
        const power = sumPower(bucket);
        powerPeak = Math.max(powerPeak, power);
        waves.push({
            index: w,
            barIds: bucket.map((m) => m.barId),
            power,
            startSec: round2(start),
            endSec: end,
        });
        cursor = end + settings.waveGapSec;
    }
    const makespanSec = waves.length
        ? Math.max(...waves.map((w) => w.endSec))
        : 0;
    return {
        moves,
        waves,
        makespanSec: round2(makespanSec),
        powerPeak: round1(powerPeak),
        issues,
        blocked,
    };
}
function rebuildPredecessors(active, original, raw) {
    const rawIndexByBar = new Map(raw.map((m, i) => [m.barId, i]));
    const activeIndexByBar = new Map(active.map((m, i) => [m.barId, i]));
    return active.map((m) => {
        const rawIdx = rawIndexByBar.get(m.barId);
        const out = new Set();
        for (const predRaw of original[rawIdx]) {
            const predBar = raw[predRaw].barId;
            const live = activeIndexByBar.get(predBar);
            if (live != null)
                out.add(live);
        }
        return out;
    });
}
function emptySchedule(moves, issues, blocked, cue) {
    return {
        cueId: cue.id,
        waves: [],
        moves,
        deferredMoves: [],
        makespanSec: 0,
        powerPeak: 0,
        issues,
        blocked,
        meetsMusic: cue.musicDurationSec == null,
        musicDurationSec: cue.musicDurationSec,
    };
}
// 供执行引擎使用:按排程计算某时刻各杆模拟位置
export function positionAt(sm, elapsedSec) {
    if (elapsedSec <= sm.startSec)
        return sm.from;
    if (elapsedSec >= sm.endSec)
        return sm.to;
    const t = (elapsedSec - sm.startSec) / Math.max(sm.endSec - sm.startSec, 1e-9);
    return sm.from + (sm.to - sm.from) * t;
}
export function directionLabel(d) {
    return d === 'in' ? '下降(进场)' : '上升(退场)';
}
export { currentLoad };
