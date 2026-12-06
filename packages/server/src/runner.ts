// ---------------------------------------------------------------------------
// 演出执行引擎
// 手动 GO 模式:每个波次需操作员确认后启动(舞台实际作业方式);
// 自动模式:波次到点自动衔接。引擎按 200ms 节拍回推模拟位置并广播。
// ---------------------------------------------------------------------------

import type { ActiveWave, ScheduledCue, ScheduledMove } from '@flycue/shared';
import { positionAt, scheduleCue, seedBars } from '@flycue/shared';
import { store } from './store.js';
import { broadcastState } from './ws.js';

const TICK_MS = 200;

class ShowRunner {
  private timer: NodeJS.Timeout | null = null;
  private waveStartedAt = 0;
  private waveElapsed = 0;

  get rt() {
    return store.runtime;
  }

  /** 试排(不落运行态),供提示单页面即时校验 */
  preview(cueId: string): ScheduledCue | { error: string } {
    const cue = store.getCue(cueId);
    if (!cue) return { error: '提示不存在' };
    return scheduleCue(cue, store.bars, store.settings);
  }

  arm(cueId: string): { ok: boolean; error?: string; schedule?: ScheduledCue } {
    const cue = store.getCue(cueId);
    if (!cue) return { ok: false, error: '提示不存在' };
    const schedule = scheduleCue(cue, store.bars, store.settings);
    if (schedule.blocked) {
      store.addLog('block', `提示 ${cue.cueNo} 存在阻断项,无法进入待发`, cueId);
      broadcastState();
      return { ok: false, error: '排程存在阻断项,请先处理红色问题' };
    }
    this.stopTimer();
    store.runtime = {
      status: 'armed',
      currentCueId: cueId,
      currentWaveIndex: -1,
      waves: schedule.waves.map<ActiveWave>((w) => ({
        index: w.index,
        barIds: [...w.barIds],
        state: 'pending',
        startAt: null,
        endAt: null,
      })),
      schedule,
      autoMode: store.runtime.autoMode,
    };
    for (const bar of store.bars) bar.moving = false;
    store.addLog(
      'info',
      `提示 ${cue.cueNo}「${cue.name}」已待发:${schedule.waves.length} 个波次,` +
        `预计 ${schedule.makespanSec}s,功率峰值 ${schedule.powerPeak}kW` +
        (schedule.meetsMusic ? '' : '(超出音乐时长,见排程报告)'),
      cueId,
    );
    broadcastState();
    return { ok: true, schedule };
  }

  /** 操作员确认:启动下一波 */
  go(): { ok: boolean; error?: string } {
    const rt = this.rt;
    if (rt.status !== 'armed' && rt.status !== 'paused') {
      return { ok: false, error: '当前没有待发/暂停的波次' };
    }
    const next = rt.currentWaveIndex + 1;
    if (!rt.schedule || next >= rt.waves.length) {
      return { ok: false, error: '已是最后一波' };
    }
    rt.currentWaveIndex = next;
    rt.status = 'running';
    const wave = rt.waves[next];
    wave.state = 'active';
    wave.startAt = Date.now();
    this.waveStartedAt = Date.now();
    this.waveElapsed = 0;
    for (const id of wave.barIds) {
      const bar = store.getBar(id);
      if (bar) bar.moving = true;
    }
    const cue = store.getCue(rt.currentCueId!)!;
    const moveLabels = rt.schedule.moves
      .filter((m) => m.wave === next)
      .map((m) => {
        const b = store.getBar(m.barId)!;
        return `${b.name}${m.direction === 'in' ? '降' : '升'}→${m.to}m`;
      })
      .join('、');
    store.addLog('action', `GO:提示 ${cue.cueNo} 第 ${next + 1}/${rt.waves.length} 波 — ${moveLabels}`, cue.id);

    // 需双人确认的失衡动作:留痕提醒
    for (const m of rt.schedule.moves.filter((m) => m.wave === next && m.needsOverrideAck)) {
      const bar = store.getBar(m.barId)!;
      store.addLog(
        'override',
        `双人强制确认留痕:${bar.name} 配重失衡状态下动作,操作员已确认风险`,
        cue.id,
      );
    }
    this.startTimer();
    broadcastState();
    return { ok: true };
  }

  setAutoMode(on: boolean): void {
    this.rt.autoMode = on;
    store.addLog('info', on ? '已开启自动推进模式(波次自动衔接)' : '已切换为手动 GO 模式');
    broadcastState();
  }

  pause(): void {
    if (this.rt.status !== 'running') return;
    this.rt.status = 'paused';
    this.waveElapsed += Date.now() - this.waveStartedAt;
    this.stopTimer();
    store.addLog('warn', '演出已暂停,吊杆保持当前位置', this.rt.currentCueId ?? undefined);
    broadcastState();
  }

  resume(): void {
    if (this.rt.status !== 'paused') return;
    this.rt.status = 'running';
    this.waveStartedAt = Date.now();
    this.startTimer();
    broadcastState();
  }

  /** 急停:立即停止全部动作,位置冻结,需人工复位后才能重新待发 */
  estop(): void {
    this.stopTimer();
    const rt = this.rt;
    for (const bar of store.bars) bar.moving = false;
    if (rt.status === 'running' || rt.status === 'paused' || rt.status === 'armed') {
      const active = rt.waves.find((w) => w.state === 'active');
      if (active) active.state = 'pending';
    }
    rt.status = 'estop';
    store.addLog('estop', '⚠ 紧急停止已触发:全部吊杆断电锁止,请现场检查后复位');
    broadcastState();
  }

  /** 急停后复位:回到空闲,位置保持在急停处(由现场决定如何处理) */
  resetEStop(): void {
    if (this.rt.status !== 'estop') return;
    this.stopTimer();
    this.rt.status = 'idle';
    this.rt.currentCueId = null;
    this.rt.currentWaveIndex = -1;
    this.rt.waves = [];
    this.rt.schedule = null;
    store.addLog('info', '急停已复位,系统回到空闲状态');
    broadcastState();
  }

  /** 整场复位:吊杆位置/卸景标记全部回到装台初始状态 */
  resetShow(): void {
    this.stopTimer();
    const fresh = seedBars();
    for (const freshBar of fresh) {
      const cur = store.getBar(freshBar.id);
      if (cur) {
        cur.currentPosition = freshBar.currentPosition;
        cur.removedItemIds = [];
        cur.moving = false;
        cur.overrideActive = false;
        cur.counterweightRectified = false;
      }
    }
    store.runtime = {
      status: 'idle',
      currentCueId: null,
      currentWaveIndex: -1,
      waves: [],
      schedule: null,
      autoMode: this.rt.autoMode,
    };
    store.addLog('info', '整场复位:吊杆位置与挂片状态恢复到装台初始');
    broadcastState();
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    const rt = this.rt;
    if (rt.status !== 'running' || !rt.schedule) return;
    const elapsedSec = (this.waveElapsed + (Date.now() - this.waveStartedAt)) / 1000;
    const waveIdx = rt.currentWaveIndex;
    const wave = rt.waves[waveIdx];
    const activeMoves = rt.schedule.moves.filter((m) => m.wave === waveIdx);
    const waveDuration = Math.max(...activeMoves.map((m) => m.durationSec));

    for (const m of activeMoves) {
      const bar = store.getBar(m.barId);
      if (!bar) continue;
      bar.currentPosition = positionAt(m, m.startSec + elapsedSec);
    }

    if (elapsedSec >= waveDuration) {
      this.finishWave(waveIdx, activeMoves);
      return;
    }
    broadcastState();
  }

  private finishWave(waveIdx: number, activeMoves: ScheduledMove[]): void {
    const rt = this.rt;
    const cue = store.getCue(rt.currentCueId!)!;

    // 精确归位 + 卸景
    for (const m of activeMoves) {
      const bar = store.getBar(m.barId)!;
      bar.currentPosition = m.to;
      bar.moving = false;
      if (m.removeItemIds.length) {
        for (const id of m.removeItemIds) {
          if (!bar.removedItemIds.includes(id)) bar.removedItemIds.push(id);
        }
        const names = m.removeItemIds
          .map((id) => bar.items.find((it) => it.id === id)?.name ?? id)
          .join('、');
        store.addLog(
          'action',
          `${bar.name} 到位,台上卸除:${names}。实时挂重变化,下次动作前将重新校验配重`,
          cue.id,
        );
      }
    }
    rt.waves[waveIdx].state = 'done';
    rt.waves[waveIdx].endAt = Date.now();
    store.addLog('info', `提示 ${cue.cueNo} 第 ${waveIdx + 1}/${rt.waves.length} 波完成`, cue.id);

    if (waveIdx + 1 >= rt.waves.length) {
      this.completeCue();
      return;
    }
    this.stopTimer();
    if (rt.autoMode) {
      broadcastState();
      // 安全间隔后自动 GO(间隔已含在排程时间轴,这里给操作页一个短停顿)
      setTimeout(() => {
        if (this.rt.status === 'running') this.go();
      }, Math.max(400, store.settings.waveGapSec * 1000));
    } else {
      rt.status = 'armed';
      broadcastState();
    }
  }

  private completeCue(): void {
    const rt = this.rt;
    const cue = store.getCue(rt.currentCueId!)!;
    const deferred = rt.schedule?.deferredMoves ?? [];
    rt.status = 'idle';
    rt.currentWaveIndex = -1;
    this.stopTimer();
    store.addLog(
      'info',
      `提示 ${cue.cueNo}「${cue.name}」执行完毕` +
        (deferred.length ? `,${deferred.length} 条动作已按策略延后,需并入后续提示` : ''),
      cue.id,
    );
    broadcastState();
  }
}

export const runner = new ShowRunner();
