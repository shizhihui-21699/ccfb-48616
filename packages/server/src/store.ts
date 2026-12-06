// ---------------------------------------------------------------------------
// 数据存储:配置类数据(settings/bars/cues/logs)落 JSON,演出运行态只在内存
// ---------------------------------------------------------------------------

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type {
  AppState,
  Bar,
  Cue,
  LogEntry,
  RuntimeState,
  StageSettings,
} from '@flycue/shared';
import { DEFAULT_SETTINGS, seedBars, seedCues } from '@flycue/shared';

const DATA_FILE = resolve(process.cwd(), 'data/store.json');

interface Persisted {
  settings: StageSettings;
  bars: Bar[];
  cues: Cue[];
  logs: LogEntry[];
}

function idleRuntime(): RuntimeState {
  return {
    status: 'idle',
    currentCueId: null,
    currentWaveIndex: -1,
    waves: [],
    schedule: null,
    autoMode: false,
  };
}

class Store {
  settings: StageSettings = { ...DEFAULT_SETTINGS };
  bars: Bar[] = [];
  cues: Cue[] = [];
  logs: LogEntry[] = [];
  runtime: RuntimeState = idleRuntime();
  private logSeq = 0;

  load(): void {
    if (existsSync(DATA_FILE)) {
      try {
        const raw = JSON.parse(readFileSync(DATA_FILE, 'utf8')) as Persisted;
        this.settings = { ...DEFAULT_SETTINGS, ...raw.settings };
        this.bars = raw.bars ?? [];
        this.cues = raw.cues ?? [];
        this.logs = raw.logs ?? [];
        this.logSeq = this.logs.length;
        this.resetRuntimePositions();
        return;
      } catch (err) {
        console.error('[store] 数据文件损坏,回退种子数据:', err);
      }
    }
    this.settings = { ...DEFAULT_SETTINGS };
    this.bars = seedBars();
    this.cues = seedCues();
    this.logs = [];
    this.persist();
  }

  /** 每次启动:运行态归零,位置/卸景标记回到装台状态 */
  private resetRuntimePositions(): void {
    for (const bar of this.bars) {
      bar.removedItemIds = [];
      bar.moving = false;
      bar.overrideActive = false;
      bar.counterweightRectified = false;
    }
    this.runtime = idleRuntime();
  }

  persist(): void {
    mkdirSync(dirname(DATA_FILE), { recursive: true });
    const data: Persisted = {
      settings: this.settings,
      bars: this.bars,
      cues: this.cues,
      logs: this.logs.slice(-2000),
    };
    writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  }

  resetToSeed(): void {
    this.settings = { ...DEFAULT_SETTINGS };
    this.bars = seedBars();
    this.cues = seedCues();
    this.logs = [];
    this.logSeq = 0;
    this.runtime = idleRuntime();
    this.persist();
  }

  getBar(id: number): Bar | undefined {
    return this.bars.find((b) => b.id === id);
  }

  getCue(id: string): Cue | undefined {
    return this.cues.find((c) => c.id === id);
  }

  addLog(
    level: LogEntry['level'],
    message: string,
    cueId?: string,
  ): LogEntry {
    this.logSeq += 1;
    const entry: LogEntry = {
      id: `log-${this.logSeq}`,
      ts: new Date().toISOString(),
      level,
      message,
      ...(cueId ? { cueId } : {}),
    };
    this.logs.push(entry);
    if (this.logs.length > 2000) this.logs = this.logs.slice(-2000);
    this.persist();
    return entry;
  }

  snapshot(): AppState {
    return {
      settings: this.settings,
      bars: this.bars,
      cues: this.cues,
      runtime: this.runtime,
      logs: this.logs.slice(-300),
    };
  }
}

export const store = new Store();
