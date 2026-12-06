import { useMemo, useState } from 'react';
import type { LogEntry } from '@flycue/shared';
import { useAppState } from '../state';
import { api } from '../api';
import { Badge, useToast } from '../components/ui';

const LEVELS: LogEntry['level'][] = ['info', 'action', 'warn', 'block', 'override', 'estop'];
const LABEL: Record<LogEntry['level'], string> = {
  info: '信息',
  action: '操作',
  warn: '警告',
  block: '阻断',
  override: '安全确认',
  estop: '急停',
};
const BADGE: Record<LogEntry['level'], 'info' | 'ok' | 'warn' | 'block' | 'purple' | 'gray'> = {
  info: 'info',
  action: 'ok',
  warn: 'warn',
  block: 'block',
  override: 'purple',
  estop: 'block',
};

export default function Logs() {
  const { state } = useAppState();
  const toast = useToast();
  const [levels, setLevels] = useState<Set<LogEntry['level']>>(new Set(LEVELS));
  const [keyword, setKeyword] = useState('');

  const rows = useMemo(() => {
    if (!state) return [];
    const kw = keyword.trim();
    return [...state.logs]
      .reverse()
      .filter((l) => levels.has(l.level))
      .filter((l) => !kw || l.message.includes(kw) || (l.cueId ?? '').includes(kw));
  }, [state, levels, keyword]);

  if (!state) return null;

  const toggle = (lv: LogEntry['level']) => {
    const next = new Set(levels);
    if (next.has(lv)) next.delete(lv);
    else next.add(lv);
    setLevels(next);
  };

  return (
    <div className="panel">
      <div className="toolbar">
        <h3 style={{ margin: 0 }}>运行日志({state.logs.length} 条,留痕可追溯)</h3>
        <div className="spacer" />
        <input
          placeholder="搜索关键字 / 提示 ID"
          style={{ width: 240 }}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button
          className="danger small"
          onClick={async () => {
            if (!confirm('恢复出厂种子数据将清空当前台账与日志,确认?')) return;
            try {
              await api.resetSeed();
              toast('已恢复种子数据', 'ok');
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        >
          恢复种子数据
        </button>
      </div>

      <div className="toolbar" style={{ margin: '12px 0' }}>
        {LEVELS.map((lv) => (
          <button
            key={lv}
            className="small"
            style={{
              opacity: levels.has(lv) ? 1 : 0.35,
              borderColor: levels.has(lv) ? 'var(--accent-dim)' : 'var(--border)',
            }}
            onClick={() => toggle(lv)}
          >
            {LABEL[lv]}
          </button>
        ))}
      </div>

      <div className="scroll-area" style={{ maxHeight: '68vh' }}>
        <table>
          <thead>
            <tr><th style={{ width: 170 }}>时间</th><th style={{ width: 90 }}>级别</th><th>内容</th></tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td className="mono faint">{new Date(l.ts).toLocaleString('zh-CN')}</td>
                <td><Badge level={BADGE[l.level]}>{LABEL[l.level]}</Badge></td>
                <td
                  className={
                    l.level === 'estop' || l.level === 'block'
                      ? 'danger-text'
                      : l.level === 'warn' || l.level === 'override'
                        ? 'warn-text'
                        : ''
                  }
                >
                  {l.message}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={3} className="faint">没有符合条件的日志</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
