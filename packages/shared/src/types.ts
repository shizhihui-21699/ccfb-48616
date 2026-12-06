// ---------------------------------------------------------------------------
// 吊杆换景编排系统 — 领域类型定义(前后端共享)
// ---------------------------------------------------------------------------

export type ItemType = 'scenery' | 'light' | 'curtain' | 'prop';

/** 挂在吊杆上的物件:景片/灯具/幕布等 */
export interface HungItem {
  id: string;
  name: string;
  type: ItemType;
  /** 单件重量 kg */
  weight: number;
  /**
   * 景片纵深包络(舞台进深方向,米)。
   * 吊杆本身在台上有固定位置,但景片可能有厚度并前后探出,
   * 两台纵深包络重叠的吊杆在交错升降时存在挂碰风险。
   */
  depthNear: number;
  depthFar: number;
  /** 最低下垂位置(米,自栅顶向下的行程坐标),用于碰撞行程判定 */
  lowestPoint: number;
}

/**
 * 吊杆。编号 1..30。
 * 位置坐标约定:0 = 栅顶(吊杆最高处), travel = 台口/最低限位(米)。
 */
export interface Bar {
  id: number;
  name: string;
  /** 吊杆在舞台进深方向的安装位置(米) */
  stagePosition: number;
  /** 额定载荷 kg */
  ratedLoad: number;
  /** 电机额定功率 kW */
  motorPower: number;
  /** 额定升降速度 m/s */
  speed: number;
  /** 最大行程 米 */
  travel: number;
  /** 当前挂载物件 */
  items: HungItem[];
  /**
   * 装台配重基准(kg)。按满载配置,记录的是"满载总挂重",
   * 运行时实时挂重偏离该值超过容差即判失衡(跑车风险)。
   */
  counterweightBaseline: number;
  /** 配重整改标记:舞美/配重班组确认已重新调配重并签名 */
  counterweightRectified: boolean;
  /** 强制确认(双人确认)后允许在失衡状态下动作,留痕 */
  overrideActive: boolean;
  /** 演出运行时:已卸除的物件 id(中途卸景) */
  removedItemIds: string[];
  /** 演出运行时:当前位置(米,0=栅顶) */
  currentPosition: number;
  /** 演出运行时:是否正在动作 */
  moving: boolean;
}

export type MoveDirection = 'in' | 'out';
export type MovePriority = 0 | 1 | 2;

/** 一个提示里对某根吊杆的一条动作 */
export interface CueMove {
  barId: number;
  /** 目标位置(米,0=栅顶,travel=最低) */
  target: number;
  /**
   * 优先级(超时裁剪策略):
   * 0=必保(P0,如主景/安全相关),1=重要(P1),2=可延后(P2)
   */
  priority: MovePriority;
  /** 可选:该动作完成后在台上卸除的物件 id 列表 */
  removeItemIds?: string[];
}

/** 换景提示(Cue) */
export interface Cue {
  id: string;
  cueNo: string;
  name: string;
  moves: CueMove[];
  /** 音乐/换景允许时长(秒);为空则不做时长约束 */
  musicDurationSec: number | null;
  note?: string;
}

export type IssueLevel = 'block' | 'warn' | 'info';
export type IssueKind =
  | 'bar-not-found'
  | 'duplicate-bar'
  | 'overload'
  | 'unbalanced'
  | 'depth-collision'
  | 'static-occupied'
  | 'power-exceeded'
  | 'overrun'
  | 'deferred'
  | 'info';

export interface ScheduleIssue {
  level: IssueLevel;
  kind: IssueKind;
  message: string;
  barIds?: number[];
}

export interface ScheduledMove {
  barId: number;
  from: number;
  to: number;
  direction: MoveDirection;
  priority: MovePriority;
  /** 功率 kW */
  power: number;
  /** 纯行程耗时 秒 */
  durationSec: number;
  duration: number;
  removeItemIds: string[];
  /** 排程后:所在波次索引 */
  wave: number;
  /** 排程后:开始时间/结束时间(秒,相对提示起点) */
  startSec: number;
  endSec: number;
  /** 失衡但被豁免的动作,需要操作员留痕确认 */
  needsOverrideAck: boolean;
  deferred: boolean;
}

export interface ScheduledWave {
  index: number;
  barIds: number[];
  power: number;
  startSec: number;
  endSec: number;
}

export interface ScheduledCue {
  cueId: string;
  waves: ScheduledWave[];
  moves: ScheduledMove[];
  deferredMoves: ScheduledMove[];
  makespanSec: number;
  powerPeak: number;
  issues: ScheduleIssue[];
  /** 是否存在阻断级问题;为 true 时该提示不可执行 */
  blocked: boolean;
  /** 是否满足音乐时长 */
  meetsMusic: boolean;
  musicDurationSec: number | null;
}

/** 演出运行状态 */
export type ShowStatus = 'idle' | 'armed' | 'running' | 'paused' | 'estop';

/** 波次运行态 */
export type WaveState = 'pending' | 'active' | 'done' | 'skipped';

export interface ActiveWave {
  index: number;
  barIds: number[];
  state: WaveState;
  startAt: number | null;
  endAt: number | null;
}

export interface RuntimeState {
  status: ShowStatus;
  currentCueId: string | null;
  currentWaveIndex: number;
  waves: ActiveWave[];
  /** 当前提示排程快照(执行用) */
  schedule: ScheduledCue | null;
  /** 自动推进模式 */
  autoMode: boolean;
}

/** 日志条目 */
export interface LogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'block' | 'action' | 'override' | 'estop';
  cueId?: string;
  message: string;
}

/** 舞台与全局约束参数 */
export interface StageSettings {
  barCount: number;
  /** 单个提示的电机总功率上限 kW */
  powerLimitKw: number;
  /** 配重失衡容差 kg:实时挂重与满载配重基准之差超过该值即判失衡 */
  balanceToleranceKg: number;
  /** 同波次结束到下一波次启动的安全间隔 秒 */
  waveGapSec: number;
  /** 栅顶/最低位判定容差 米 */
  parkEpsilon: number;
}

export interface AppState {
  settings: StageSettings;
  bars: Bar[];
  cues: Cue[];
  runtime: RuntimeState;
  logs: LogEntry[];
}

// ---------------------------------------------------------------------------
// WebSocket 消息
// ---------------------------------------------------------------------------

export type ServerMessage =
  | { type: 'state'; state: AppState }
  | { type: 'log'; entry: LogEntry };

export type ClientMessage =
  | { type: 'ping' };
