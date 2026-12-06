// ---------------------------------------------------------------------------
// 纯领域规则:负载、配重、纵深碰撞 — 不依赖 IO,前后端同一份判定
// ---------------------------------------------------------------------------

import type {
  Bar,
  HungItem,
  StageSettings,
  ScheduledMove,
  CueMove,
  MoveDirection,
} from './types.js';

const EPS = 1e-9;

/** 当前实际挂载重量(扣除演出中已卸除的物件) */
export function currentLoad(bar: Bar): number {
  return bar.items
    .filter((it) => !bar.removedItemIds.includes(it.id))
    .reduce((sum, it) => sum + it.weight, 0);
}

/** 装台满载重量(配重基准对应的挂重) */
export function fullLoad(bar: Bar): number {
  return bar.items.reduce((sum, it) => sum + it.weight, 0);
}

export type BalanceState = 'ok' | 'unbalanced' | 'overloaded';

export interface BalanceResult {
  state: BalanceState;
  currentLoad: number;
  baseline: number;
  /** 配重差:基准 - 当前挂重(正值表示杆侧偏轻,配重侧偏重,有跑车风险) */
  delta: number;
  message: string;
}

/**
 * 配重判定。配重铁按满载配好:
 * - 挂重超过额定载荷 -> 过载(硬阻断,任何豁免都不允许)
 * - 卸景后实时挂重比基准轻超过容差 -> 失衡(锁止,需整改签名或双人确认留痕)
 */
export function evaluateBalance(
  bar: Bar,
  settings: StageSettings,
): BalanceResult {
  const load = currentLoad(bar);
  if (load > bar.ratedLoad + EPS) {
    return {
      state: 'overloaded',
      currentLoad: load,
      baseline: bar.counterweightBaseline,
      delta: bar.counterweightBaseline - load,
      message: `吊杆 ${bar.name} 过载:当前 ${load}kg > 额定 ${bar.ratedLoad}kg,禁止动作`,
    };
  }
  const delta = bar.counterweightBaseline - load;
  if (Math.abs(delta) > settings.balanceToleranceKg + EPS) {
    return {
      state: 'unbalanced',
      currentLoad: load,
      baseline: bar.counterweightBaseline,
      delta,
      message:
        `吊杆 ${bar.name} 配重失衡:基准 ${bar.counterweightBaseline}kg / 当前 ${load}kg,` +
        `偏差 ${delta > 0 ? '+' : ''}${delta}kg(中途卸景后未调配重,有跑车风险)`,
    };
  }
  return {
    state: 'ok',
    currentLoad: load,
    baseline: bar.counterweightBaseline,
    delta,
    message: `吊杆 ${bar.name} 配重正常(${load}kg)`,
  };
}

/** 区间是否重叠(含边界容差) */
export function intervalsOverlap(
  aNear: number,
  aFar: number,
  bNear: number,
  bFar: number,
): boolean {
  const lo = Math.max(Math.min(aNear, aFar), Math.min(bNear, bFar));
  const hi = Math.min(Math.max(aNear, aFar), Math.max(bNear, bFar));
  return hi - lo > EPS;
}

/**
 * 两根吊杆的景片纵深包络是否重叠。
 * 取各自所有挂片的纵深并集(包络)。
 */
export function depthEnvelopeOverlap(a: Bar, b: Bar): boolean {
  const ea = envelopeOf(a);
  const eb = envelopeOf(b);
  if (!ea || !eb) return false;
  return intervalsOverlap(ea.near, ea.far, eb.near, eb.far);
}

export function envelopeOf(bar: Bar): { near: number; far: number } | null {
  const live = bar.items.filter((it) => !bar.removedItemIds.includes(it.id));
  if (live.length === 0) return null;
  return {
    near: Math.min(...live.map((it) => Math.min(it.depthNear, it.depthFar))),
    far: Math.max(...live.map((it) => Math.max(it.depthNear, it.depthFar))),
  };
}

/** 物件最低点(取杆上挂片的最大下垂) */
export function lowestPointOf(bar: Bar): number {
  const live = bar.items.filter((it) => !bar.removedItemIds.includes(it.id));
  if (live.length === 0) return bar.currentPosition;
  return Math.max(...live.map((it) => it.lowestPoint));
}

export function directionOf(from: number, to: number): MoveDirection {
  return to > from + EPS ? 'in' : 'out';
}

/**
 * 两个动作的竖直行程区间是否交错(路径在空间上相遇)。
 * 动作区间取 [吊杆位置, 位置+最低点下垂] 的扫掠范围。
 */
export function travelRangesCross(
  aFrom: number,
  aLow: number,
  aTo: number,
  bFrom: number,
  bLow: number,
  bTo: number,
): boolean {
  const aStart = Math.min(aFrom, aTo);
  const aEnd = Math.max(aLow, Math.max(aFrom, aTo));
  const bStart = Math.min(bFrom, bTo);
  const bEnd = Math.max(bLow, Math.max(bFrom, bTo));
  return intervalsOverlap(aStart, aEnd, bStart, bEnd);
}

/** 构造一条待排程动作(功率/耗时/方向在此固化) */
export function buildScheduledMove(
  bar: Bar,
  move: CueMove,
): ScheduledMove {
  const from = bar.currentPosition;
  const to = clampTarget(move.target, bar);
  const distance = Math.abs(to - from);
  const durationSec = bar.speed > 0 ? distance / bar.speed : 0;
  return {
    barId: bar.id,
    from,
    to,
    direction: directionOf(from, to),
    priority: move.priority,
    power: bar.motorPower,
    durationSec,
    duration: durationSec,
    removeItemIds: move.removeItemIds ?? [],
    wave: -1,
    startSec: 0,
    endSec: 0,
    needsOverrideAck: false,
    deferred: false,
  };
}

export function clampTarget(target: number, bar: Bar): number {
  return Math.min(Math.max(target, 0), bar.travel);
}

/** 波次内功率合计 */
export function sumPower(moves: ScheduledMove[]): number {
  return round1(moves.reduce((s, m) => s + m.power, 0));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function itemLabel(it: HungItem): string {
  const map: Record<HungItem['type'], string> = {
    scenery: '景片',
    light: '灯具',
    curtain: '幕布',
    prop: '道具',
  };
  return `${map[it.type]}·${it.name}`;
}

export const PRIORITY_LABEL: Record<number, string> = {
  0: 'P0 必保',
  1: 'P1 重要',
  2: 'P2 可延',
};
