// 端到端冒烟:试排结果 + 配重锁止 + 执行流 + 急停
// 运行:先启动后端(npm run dev:server),再 npx tsx scripts/smoke.mts

const BASE = 'http://localhost:4000/api';

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`${path} -> ${body.error}`);
  return body.data;
}

async function main() {
  // 每次冒烟从出厂种子开始,避免上一轮残留的卸景/位置/运行态污染试排结果
  const before = await call('/state');
  if (before.runtime.status === 'estop') {
    await call('/show/reset-estop', { method: 'POST' });
  }
  if (before.runtime.status !== 'idle') {
    await call('/show/reset', { method: 'POST' });
  }
  await call('/reset-seed', { method: 'POST' });
  const state = await call('/state');
  const cueByNo = Object.fromEntries(state.cues.map((c) => [c.cueNo, c]));
  let pass = 0;
  const check = (name: string, cond: boolean, extra = '') => {
    if (!cond) {
      console.error(`✗ ${name} ${extra}`);
      process.exitCode = 1;
    } else {
      pass += 1;
      console.log(`✓ ${name} ${extra}`);
    }
  };

  // 1. Q2:2#/3# 纵深重叠反向交错 -> 必须分到不同波次
  const q2 = await call(`/preview/${cueByNo.Q2.id}`);
  const m2 = Object.fromEntries(q2.moves.map((m) => [m.barId, m]));
  check('Q2 无阻断', q2.blocked === false);
  check('Q2 重叠杆强制串行(2# 与 3# 不同波)', m2[2].wave !== m2[3].wave,
    `wave ${m2[2].wave} vs ${m2[3].wave}`);
  check('Q2 报告含挂碰串行说明', q2.issues.some((i) => i.kind === 'depth-collision'));
  check('Q2 单波功率不超 22kW', q2.waves.every((w) => w.power <= 22));

  // 2. Q3:5#/6# 同向 -> 同波;上一场悬空的 3#/12# 必须在第一波先归位让位
  const q3 = await call(`/preview/${cueByNo.Q3.id}`);
  const m3 = Object.fromEntries(q3.moves.map((m) => [m.barId, m]));
  check('Q3 无阻断', q3.blocked === false,
    JSON.stringify(q3.issues.filter((i) => i.level === 'block')));
  check('Q3 5#/6# 同向且无串行前驱(同波与否由功率装箱决定)',
    m3[5].direction === m3[6].direction);
  check('Q3 悬空 3#/12# 排在第一波让位', m3[3].wave === 0 && m3[12].wave === 0,
    `3#=${m3[3]?.wave} 12#=${m3[12]?.wave}`);
  check('Q3 让位波早于进场波(5# 在 3# 之后)', m3[5].wave > m3[3].wave);
  check('Q3 每波功率不超上限', q3.waves.every((w) => w.power <= state.settings.powerLimitKw));

  // 3. Q6:12s 音乐时长 -> 应延后 P2,P0 保留。
  // 终场时各杆已在台上低位(动作行程长),先临时改写 Q6 为"位置预置"并执行,
  // 把杆位推进到演出后期状态,再恢复 Q6 定义做超时试排。
  const latePositions: Record<number, number> = { 1: 6, 12: 8, 15: 7, 20: 2, 9: 4, 10: 3 };
  const q6Original = structuredClone(cueByNo.Q6);
  const setupCue = {
    ...q6Original,
    name: '终场位置预置(冒烟专用)',
    musicDurationSec: null,
    moves: [
      // 3# 初始悬在 10m,先归位让出竖向通道
      { barId: 3, target: 0, priority: 0 },
      ...Object.entries(latePositions).map(([idStr, pos]) => ({
        barId: Number(idStr),
        target: pos,
        priority: 1 as const,
      })),
    ],
  };
  const setupSched = await call('/simulate', { method: 'POST', body: JSON.stringify(setupCue) });
  check('终场位置预置试排可执行', setupSched.blocked === false);

  await call(`/cues/${q6Original.id}`, { method: 'PUT', body: JSON.stringify(setupCue) });
  await call(`/show/arm/${q6Original.id}`, { method: 'POST' });
  await call('/show/go', { method: 'POST' });
  let sProbe = await call('/state');
  for (let waited = 0; waited < 90; waited++) {
    if (sProbe.runtime.status === 'idle') break;
    if (sProbe.runtime.status === 'armed') await call('/show/go', { method: 'POST' });
    await new Promise((r) => setTimeout(r, 1000));
    sProbe = await call('/state');
  }
  check('终场位置预置执行完成', sProbe.runtime.status === 'idle');
  // 恢复 Q6 定义,此时杆已在演出后期位置
  await call(`/cues/${q6Original.id}`, { method: 'PUT', body: JSON.stringify(q6Original) });

  const q6 = await call(`/preview/${cueByNo.Q6.id}`);
  const deferredIds = q6.deferredMoves.map((m) => m.barId).sort();
  check('Q6 触发延后策略', q6.deferredMoves.length >= 1, JSON.stringify(deferredIds));
  check('Q6 P0 的 20# 绝不延后', !deferredIds.includes(20));
  check('Q6 优先延后 P2 杆(1# 或 12#)', deferredIds.some((id) => [1, 12].includes(id)),
    JSON.stringify(deferredIds));
  check('Q6 留有裁剪/超时类报告', q6.issues.some((i) => ['deferred', 'overrun'].includes(i.kind)));
  // 复位杆位,后续测试从干净状态继续
  await call('/show/reset', { method: 'POST' });

  // 4. 执行 Q4 卸景 -> 26# 配重失衡 -> Q5 试排被阻断
  await call('/show/reset', { method: 'POST' });
  await call(`/show/arm/${cueByNo.Q4.id}`, { method: 'POST' });
  const armed1 = await call('/state');
  check('Q4 待发成功', armed1.runtime.status === 'armed');
  await call('/show/go', { method: 'POST' });

  // 手动 GO 模式:逐波确认直到提示完成
  let s2 = await call('/state');
  for (let waited = 0; waited < 90; waited++) {
    const rt = s2.runtime;
    if (rt.status === 'idle') break;
    if (rt.status === 'armed') {
      await call('/show/go', { method: 'POST' });
    }
    await new Promise((r) => setTimeout(r, 1000));
    s2 = await call('/state');
  }
  let bar26 = s2.bars.find((b) => b.id === 26);
  check('Q4 全部波次执行完成', s2.runtime.status === 'idle');
  check('Q4 执行后 26# 宫殿片已卸除', bar26.removedItemIds.includes('it-palace-26'));

  const q5 = await call(`/preview/${cueByNo.Q5.id}`);
  const issue26 = q5.issues.find((i) => i.kind === 'unbalanced' && i.barIds?.includes(26));
  check('Q5 试排报 26# 配重失衡', Boolean(issue26));
  check('Q5 因失衡锁止被阻断', q5.blocked === true);

  // 5. 双人强制确认 -> Q5 解除阻断,动作带留痕标记
  await call('/bars/26/override', {
    method: 'POST',
    body: JSON.stringify({ confirmerA: '张监督', confirmerB: '李舞美' }),
  });
  const q5b = await call(`/preview/${cueByNo.Q5.id}`);
  check('双人确认后 Q5 解除阻断', q5b.blocked === false);
  const m26 = q5b.moves.find((m) => m.barId === 26);
  check('26# 动作带双人确认留痕标记', m26.needsOverrideAck === true);

  // 6. 急停:待发 Q1 -> 急停 -> GO 被拒 -> 复位恢复
  await call('/show/reset', { method: 'POST' });
  await call(`/show/arm/${cueByNo.Q1.id}`, { method: 'POST' });
  await call('/show/estop', { method: 'POST' });
  const estopState = await call('/state');
  check('急停状态生效', estopState.runtime.status === 'estop');
  try {
    await call('/show/go', { method: 'POST' });
    check('急停时 GO 被拒绝', false);
  } catch {
    check('急停时 GO 被拒绝', true);
  }
  await call('/show/reset-estop', { method: 'POST' });
  const resetState = await call('/state');
  check('急停复位后回到空闲', resetState.runtime.status === 'idle');

  // 7. 过载硬豁免:调低 2# 额定载荷 -> override 必须被拒
  await call('/bars/2', { method: 'PUT', body: JSON.stringify({ ratedLoad: 100 }) });
  try {
    await call('/bars/2/override', {
      method: 'POST',
      body: JSON.stringify({ confirmerA: '甲', confirmerB: '乙' }),
    });
    check('过载杆强制确认被拒(硬阻断)', false);
  } catch {
    check('过载杆强制确认被拒(硬阻断)', true);
  }
  await call('/bars/2', { method: 'PUT', body: JSON.stringify({ ratedLoad: 800 }) });
  await call('/show/reset', { method: 'POST' });

  console.log(`\n${pass} 项检查通过`);
}

main().catch((err) => {
  console.error('冒烟脚本异常:', err);
  process.exit(1);
});
