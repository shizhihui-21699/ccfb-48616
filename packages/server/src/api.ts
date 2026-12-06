// ---------------------------------------------------------------------------
// REST API:配置管理 + 演出控制
// ---------------------------------------------------------------------------

import { Router } from 'express';
import type { Bar, Cue, HungItem, StageSettings } from '@flycue/shared';
import { evaluateBalance, fullLoad, scheduleCue } from '@flycue/shared';
import { store } from './store.js';
import { runner } from './runner.js';
import { broadcastState } from './ws.js';

export const api = Router();

const ok = (data: unknown) => ({ ok: true, data });
const fail = (error: string, status = 400) => ({ ok: false, error, status });

function guardNotRunning(): string | null {
  const s = store.runtime.status;
  if (s === 'running' || s === 'paused' || s === 'armed') {
    return '演出进行中,请先完成当前提示或整场复位后再修改配置';
  }
  return null;
}

// ---- 全局状态 -------------------------------------------------------------
api.get('/state', (_req, res) => res.json(ok(store.snapshot())));

api.get('/preview/:cueId', (req, res) => {
  const result = runner.preview(req.params.cueId);
  if ('error' in result) res.status(404).json(fail(result.error, 404));
  else res.json(ok(result));
});

// ---- 设置 -----------------------------------------------------------------
api.put('/settings', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const patch = req.body as Partial<StageSettings>;
  const next: StageSettings = { ...store.settings, ...patch };
  if (next.barCount !== store.settings.barCount) {
    return res.status(400).json(fail('吊杆数量由装台台账固定,不允许通过设置修改'));
  }
  for (const key of ['powerLimitKw', 'balanceToleranceKg', 'waveGapSec', 'parkEpsilon'] as const) {
    if (typeof next[key] !== 'number' || Number.isNaN(next[key]) || next[key] < 0) {
      return res.status(400).json(fail(`${key} 必须为非负数字`));
    }
  }
  store.settings = next;
  store.persist();
  broadcastState();
  res.json(ok(store.settings));
});

// ---- 吊杆 -----------------------------------------------------------------
api.get('/bars', (_req, res) => res.json(ok(store.bars)));

api.put('/bars/:id', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const id = Number(req.params.id);
  const bar = store.getBar(id);
  if (!bar) return res.status(404).json(fail('吊杆不存在', 404));
  const patch = req.body as Partial<Bar>;
  const editable: (keyof Bar)[] = [
    'name', 'ratedLoad', 'motorPower', 'speed', 'travel', 'stagePosition',
  ];
  for (const key of editable) {
    if (patch[key] !== undefined) {
      (bar[key] as unknown) = patch[key];
    }
  }
  store.persist();
  broadcastState();
  res.json(ok(bar));
});

// 挂片增删
api.post('/bars/:id/items', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const bar = store.getBar(Number(req.params.id));
  if (!bar) return res.status(404).json(fail('吊杆不存在', 404));
  const it = req.body as Omit<HungItem, 'id'>;
  if (!it?.name || typeof it.weight !== 'number') {
    return res.status(400).json(fail('物件名称与重量必填'));
  }
  const item: HungItem = { ...it, id: `it-${Date.now()}-${bar.items.length + 1}` };
  bar.items.push(item);
  // 装台阶段新增挂片:同步纳入满载配重基准
  bar.counterweightBaseline = fullLoad(bar);
  store.persist();
  broadcastState();
  res.json(ok(bar));
});

api.delete('/bars/:id/items/:itemId', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const bar = store.getBar(Number(req.params.id));
  if (!bar) return res.status(404).json(fail('吊杆不存在', 404));
  const before = bar.items.length;
  bar.items = bar.items.filter((it) => it.id !== req.params.itemId);
  bar.removedItemIds = bar.removedItemIds.filter((id) => id !== req.params.itemId);
  if (bar.items.length === before) return res.status(404).json(fail('物件不存在', 404));
  bar.counterweightBaseline = fullLoad(bar);
  store.persist();
  broadcastState();
  res.json(ok(bar));
});

// ---- 配重管理 -------------------------------------------------------------
// 注意:整改签名/双人确认是演出中处理"中途卸景失衡"的正规手段,不做演出中锁定。
api.post('/bars/:id/rectify', (req, res) => {
  const bar = store.getBar(Number(req.params.id));
  if (!bar) return res.status(404).json(fail('吊杆不存在', 404));
  const { signoffName } = req.body as { signoffName?: string };
  if (!signoffName || !String(signoffName).trim()) {
    return res.status(400).json(fail('配重整改必须填写整改/确认人姓名(签名留痕)'));
  }
  bar.counterweightRectified = true;
  bar.overrideActive = false;
  store.addLog(
    'override',
    `配重整改签名:${bar.name} 已由 ${String(signoffName).trim()} 确认重新调配重,失衡锁止解除`,
  );
  store.persist();
  broadcastState();
  res.json(ok(bar));
});

api.post('/bars/:id/override', (req, res) => {
  const bar = store.getBar(Number(req.params.id));
  if (!bar) return res.status(404).json(fail('吊杆不存在', 404));
  const bal = evaluateBalance(bar, store.settings);
  if (bal.state === 'overloaded') {
    return res.status(403).json(fail('过载为硬阻断,不允许强制确认;必须减载'));
  }
  if (bal.state === 'ok') {
    return res.status(400).json(fail('该吊杆配重正常,无需强制确认'));
  }
  const { confirmerA, confirmerB } = req.body as { confirmerA?: string; confirmerB?: string };
  if (!confirmerA?.trim() || !confirmerB?.trim() || confirmerA.trim() === confirmerB.trim()) {
    return res.status(400).json(fail('强制确认需两名不同人员姓名(双人确认制度)'));
  }
  bar.overrideActive = true;
  bar.counterweightRectified = false;
  store.addLog(
    'override',
    `双人强制确认:${bar.name} 在配重失衡(偏差 ${bal.delta}kg)下获准动作,` +
      `确认人 ${confirmerA.trim()} / ${confirmerB.trim()},风险已告知并留痕`,
  );
  store.persist();
  broadcastState();
  res.json(ok(bar));
});

api.post('/bars/:id/clear-safety', (_req, res) => {
  const bar = store.getBar(Number(_req.params.id));
  if (!bar) return res.status(404).json(fail('吊杆不存在', 404));
  bar.overrideActive = false;
  bar.counterweightRectified = false;
  store.persist();
  broadcastState();
  res.json(ok(bar));
});

// ---- 提示单 ---------------------------------------------------------------
api.get('/cues', (_req, res) => res.json(ok(store.cues)));

api.post('/cues', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const cue = req.body as Cue;
  if (!cue?.cueNo?.trim() || !Array.isArray(cue.moves)) {
    return res.status(400).json(fail('提示编号与动作列表必填'));
  }
  if (store.cues.some((c) => c.cueNo === cue.cueNo)) {
    return res.status(409).json(fail(`提示编号 ${cue.cueNo} 已存在`));
  }
  const entity: Cue = {
    id: cue.id || `cue-${Date.now()}`,
    cueNo: cue.cueNo,
    name: cue.name ?? '',
    moves: cue.moves,
    musicDurationSec: cue.musicDurationSec ?? null,
    note: cue.note ?? '',
  };
  store.cues.push(entity);
  store.persist();
  broadcastState();
  res.json(ok(entity));
});

api.put('/cues/:id', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const cue = store.getCue(req.params.id);
  if (!cue) return res.status(404).json(fail('提示不存在', 404));
  const patch = req.body as Partial<Cue>;
  if (patch.cueNo !== undefined) cue.cueNo = patch.cueNo;
  if (patch.name !== undefined) cue.name = patch.name;
  if (patch.note !== undefined) cue.note = patch.note;
  if (patch.musicDurationSec !== undefined) cue.musicDurationSec = patch.musicDurationSec;
  if (patch.moves !== undefined) cue.moves = patch.moves;
  store.persist();
  broadcastState();
  res.json(ok(cue));
});

api.delete('/cues/:id', (req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  const idx = store.cues.findIndex((c) => c.id === req.params.id);
  if (idx < 0) return res.status(404).json(fail('提示不存在', 404));
  const [removed] = store.cues.splice(idx, 1);
  store.persist();
  broadcastState();
  res.json(ok(removed));
});

// 任意动作组合的即时试排(编辑器里未保存也能校验)
api.post('/simulate', (req, res) => {
  const cue = req.body as Cue;
  if (!cue?.moves) return res.status(400).json(fail('需要提示对象'));
  const probe: Cue = { ...cue, id: cue.id ?? 'probe' };
  res.json(ok(scheduleCue(probe, store.bars, store.settings)));
});

// ---- 演出控制 -------------------------------------------------------------
api.post('/show/arm/:cueId', (req, res) => {
  const result = runner.arm(req.params.cueId);
  if (!result.ok) return res.status(409).json(fail(result.error ?? '待发失败', 409));
  res.json(ok(result.schedule));
});

api.post('/show/go', (_req, res) => {
  const result = runner.go();
  if (!result.ok) return res.status(409).json(fail(result.error ?? 'GO 失败', 409));
  res.json(ok(true));
});

api.post('/show/auto', (req, res) => {
  runner.setAutoMode(Boolean(req.body?.on));
  res.json(ok(store.runtime.autoMode));
});

api.post('/show/pause', (_req, res) => {
  runner.pause();
  res.json(ok(true));
});

api.post('/show/resume', (_req, res) => {
  runner.resume();
  res.json(ok(true));
});

api.post('/show/estop', (_req, res) => {
  runner.estop();
  res.json(ok(true));
});

api.post('/show/reset-estop', (_req, res) => {
  runner.resetEStop();
  res.json(ok(true));
});

api.post('/show/reset', (_req, res) => {
  runner.resetShow();
  res.json(ok(true));
});

// ---- 日志 / 数据维护 ------------------------------------------------------
api.get('/logs', (_req, res) => res.json(ok(store.logs)));

api.post('/reset-seed', (_req, res) => {
  const guard = guardNotRunning();
  if (guard) return res.status(409).json(fail(guard, 409));
  store.resetToSeed();
  broadcastState();
  res.json(ok(store.snapshot()));
});
