import { useEffect, useMemo, useState } from 'react';
import type { Cue } from '@flycue/shared';
import { useAppState } from '../state';
import { api } from '../api';
import { Badge, useToast } from '../components/ui';
import { ScheduleView } from '../components/ScheduleView';

export default function RunShow() {
  const { state, liveLogs } = useAppState();
  const toast = useToast();
  const [selectedCueId, setSelectedCueId] = useState<string>('');
  const [showReport, setShowReport] = useState(false);

  useEffect(() => {
    if (!state) return;
    if (state.runtime.currentCueId) {
      setSelectedCueId(state.runtime.currentCueId);
    } else if (!selectedCueId && state.cues.length) {
      setSelectedCueId(state.cues[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.runtime.currentCueId]);

  const barNameOf = useMemo(() => {
    const map = new Map(state?.bars.map((b) => [b.id, b.name]));
    return (id: number) => map.get(id) ?? `${id}#`;
  }, [state]);

  if (!state) return null;
  const rt = state.runtime;
  const cue: Cue | undefined = state.cues.find((c) => c.id === selectedCueId);
  const activeCue = rt.currentCueId
    ? state.cues.find((c) => c.id === rt.currentCueId)
    : undefined;
  const activeWave = rt.waves[rt.currentWaveIndex];
  const nextWave = rt.waves[rt.currentWaveIndex + 1];
  const isEStop = rt.status === 'estop';

  const call = async (fn: () => Promise<unknown>, okMsg?: string) => {
    try {
      await fn();
      if (okMsg) toast(okMsg, 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const movingBars = state.bars.filter((b) => b.moving);

  return (
    <div>
      {/* 急停横幅 */}
      {isEStop && (
        <div
          className="panel"
          style={{
            borderColor: 'var(--danger)',
            background: 'rgba(255,77,79,0.12)',
            marginBottom: 16,
          }}
        >
          <div className="toolbar">
            <strong className="danger-text" style={{ fontSize: 17 }}>
              ⚠ 紧急停止状态:全部吊杆已断电锁止
            </strong>
            <div className="spacer" />
            <button
              className="primary"
              onClick={() => call(api.resetEStop, '急停已复位')}
            >
              现场检查完毕,复位急停
            </button>
          </div>
        </div>
      )}

      <div className="grid cols-2" style={{ gridTemplateColumns: '1.15fr 0.85fr' }}>
        {/* 左:当前操作工位 */}
        <div>
          <div className="panel">
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>操作员工位</h3>
              <div className="spacer" />
              <Badge level={rt.autoMode ? 'purple' : 'gray'}>
                {rt.autoMode ? '自动推进' : '手动 GO'}
              </Badge>
              <button
                className="small"
                onClick={() => call(() => api.setAuto(!rt.autoMode))}
                disabled={isEStop}
              >
                切换{rt.autoMode ? '手动' : '自动'}
              </button>
            </div>

            {activeCue && rt.schedule ? (
              <div style={{ marginTop: 14 }}>
                <div className="faint" style={{ fontSize: 12.5 }}>当前提示</div>
                <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>
                  <span className="mono">{activeCue.cueNo}</span> {activeCue.name}
                </div>
                <div className="toolbar" style={{ marginBottom: 14 }}>
                  <span className="pill">
                    波次 {Math.max(rt.currentWaveIndex + 1, 0)}/{rt.waves.length}
                  </span>
                  <span className="pill">预计 {rt.schedule.makespanSec}s</span>
                  <span className="pill">峰值 {rt.schedule.powerPeak}kW</span>
                  {!rt.schedule.meetsMusic && <Badge level="warn">超音乐时长,见报告</Badge>}
                </div>

                {/* 下一步推送 */}
                <div
                  className="panel"
                  style={{
                    background: 'var(--bg-elev)',
                    borderColor:
                      rt.status === 'armed' && nextWave ? 'var(--accent)' : 'var(--border)',
                    boxShadow:
                      rt.status === 'armed' && nextWave
                        ? '0 0 0 1px var(--accent), 0 0 26px rgba(61,165,255,.2)'
                        : undefined,
                  }}
                >
                  {rt.status === 'running' && activeWave ? (
                    <>
                      <Badge level="ok">执行中</Badge>
                      <div style={{ margin: '10px 0' }}>
                        {activeWave.barIds.map((id) => {
                          const bar = state.bars.find((b) => b.id === id)!;
                          return (
                            <div key={id} className="toolbar" style={{ marginBottom: 6 }}>
                              <span className="mono" style={{ minWidth: 96 }}>{bar.name}</span>
                              <div className="progress" style={{ flex: 1 }}>
                                <div
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      (bar.currentPosition / Math.max(bar.travel, 0.01)) * 100,
                                    )}%`,
                                  }}
                                />
                              </div>
                              <span className="pill mono">{bar.currentPosition.toFixed(2)} m</span>
                            </div>
                          );
                        })}
                      </div>
                      <button onClick={() => call(api.pause)}>暂停</button>
                    </>
                  ) : rt.status === 'paused' ? (
                    <>
                      <Badge level="warn">已暂停</Badge>
                      <p className="muted">吊杆保持当前位置,现场确认后继续。</p>
                      <button className="primary" onClick={() => call(api.resume)}>继续运行</button>
                    </>
                  ) : nextWave ? (
                    <>
                      <Badge level="info">下一步</Badge>
                      <h4 style={{ margin: '10px 0 6px' }}>
                        第 {nextWave.index + 1} 波:{' '}
                        {nextWave.barIds.map((id) => barNameOf(id)).join('、')}
                      </h4>
                      <div className="muted" style={{ marginBottom: 12 }}>
                        {rt.schedule.moves
                          .filter((m) => m.wave === nextWave.index)
                          .map((m) => {
                            const b = state.bars.find((x) => x.id === m.barId)!;
                            return (
                              <div key={m.barId} className="mono" style={{ fontSize: 13 }}>
                                ▸ {b.name}:{m.from.toFixed(1)}m → {m.to.toFixed(1)}m
                                ({m.direction === 'in' ? '降' : '升'}, {m.durationSec.toFixed(1)}s,
                                {m.power}kW)
                                {m.needsOverrideAck && (
                                  <span className="warn-text"> · 双人确认留痕动作</span>
                                )}
                              </div>
                            );
                          })}
                      </div>
                      <button
                        className="primary"
                        style={{ fontSize: 16, padding: '10px 26px' }}
                        disabled={isEStop}
                        onClick={() => call(api.go, 'GO 已下发')}
                      >
                        ▶ GO(启动第 {nextWave.index + 1} 波)
                      </button>
                    </>
                  ) : (
                    <Badge level="ok">本提示全部波次已完成</Badge>
                  )}
                </div>

                <div className="toolbar" style={{ marginTop: 14 }}>
                  <button onClick={() => setShowReport(true)}>查看排程报告</button>
                  <button className="ghost" onClick={() => call(api.resetShow, '已整场复位')}>
                    整场复位
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: 14 }}>
                <div className="faint" style={{ marginBottom: 8 }}>选择待发提示</div>
                <div className="toolbar">
                  <select
                    style={{ width: 320 }}
                    value={selectedCueId}
                    onChange={(e) => setSelectedCueId(e.target.value)}
                    disabled={isEStop}
                  >
                    {state.cues.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.cueNo} — {c.name}({c.moves.length} 杆
                        {c.musicDurationSec != null ? ` / ${c.musicDurationSec}s` : ''})
                      </option>
                    ))}
                  </select>
                  <button
                    className="primary"
                    disabled={!cue || isEStop}
                    onClick={async () => {
                      try {
                        await api.arm(cue!.id);
                        toast(`${cue!.cueNo} 已待发,等待 GO`, 'ok');
                      } catch (e) {
                        toast((e as Error).message, 'error');
                      }
                    }}
                  >
                    待发(试排并锁定)
                  </button>
                </div>
                {cue && (
                  <p className="faint" style={{ marginTop: 10, fontSize: 12.5 }}>
                    待发时系统会重新跑一遍完整校验:纵深碰撞、配重锁止、功率上限、音乐时长。存在阻断项将拒绝待发。
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 波次总览 */}
          {rt.schedule && (
            <div className="panel">
              <h3>波次进度</h3>
              <div className="timeline">
                {rt.waves.map((w) => (
                  <div
                    key={w.index}
                    className={`wave-card ${w.state === 'active' ? 'active' : ''} ${
                      w.state === 'done' ? 'done' : ''
                    }`}
                  >
                    <div className="toolbar" style={{ marginBottom: 6 }}>
                      <strong>第 {w.index + 1} 波</strong>
                      <div className="spacer" />
                      <Badge
                        level={
                          w.state === 'active' ? 'ok' : w.state === 'done' ? 'gray' : 'info'
                        }
                      >
                        {w.state === 'active' ? '动作中' : w.state === 'done' ? '完成' : '待执行'}
                      </Badge>
                    </div>
                    {w.barIds.map((id) => (
                      <div key={id} className="mono" style={{ fontSize: 12.5 }}>
                        ▸ {barNameOf(id)}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 右:吊杆实时状态 + 急停 */}
        <div>
          <div className="panel">
            <button
              className="danger"
              style={{ width: '100%', fontSize: 20, padding: '16px', fontWeight: 750 }}
              onClick={() => call(api.estop, '急停已触发')}
            >
              ⛔ 紧急停止
            </button>
            <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>
              急停立即切断全部电机、冻结位置并记录日志;复位前无法下发任何动作。
            </div>
          </div>

          <div className="panel">
            <h3>吊杆实时状态</h3>
            <div className="scroll-area" style={{ maxHeight: '46vh' }}>
              <table>
                <thead>
                  <tr><th>吊杆</th><th>位置</th><th>状态</th></tr>
                </thead>
                <tbody>
                  {state.bars
                    .filter((b) => b.moving || b.items.length > 0 || b.removedItemIds.length > 0)
                    .map((b) => (
                      <tr key={b.id}>
                        <td className="mono">{b.name}</td>
                        <td className="mono">{b.currentPosition.toFixed(2)} m</td>
                        <td>
                          {b.moving ? (
                            <Badge level="ok">动作中</Badge>
                          ) : b.removedItemIds.length > 0 ? (
                            <Badge level="warn">已卸景 {b.removedItemIds.length} 件</Badge>
                          ) : (
                            <Badge level="gray">静止</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {movingBars.length > 0 && (
              <div className="faint mono" style={{ marginTop: 8, fontSize: 12.5 }}>
                {movingBars.length} 根吊杆动作中
              </div>
            )}
          </div>

          <div className="panel">
            <h3>实时消息</h3>
            <div style={{ maxHeight: 240, overflow: 'auto', fontSize: 12.5 }}>
              {liveLogs.length === 0 && <div className="faint">暂无实时消息</div>}
              {[...liveLogs].reverse().map((l) => (
                <div key={l.id} style={{ marginBottom: 6 }}>
                  <span className="faint mono">{new Date(l.ts).toLocaleTimeString('zh-CN')}</span>{' '}
                  <span
                    className={
                      l.level === 'estop' || l.level === 'block'
                        ? 'danger-text'
                        : l.level === 'warn' || l.level === 'override'
                          ? 'warn-text'
                          : ''
                    }
                  >
                    {l.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {showReport && rt.schedule && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowReport(false)}>
          <div className="modal" style={{ width: 'min(980px, 100%)' }}>
            <div className="toolbar" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>
                排程报告 — {activeCue?.cueNo} {activeCue?.name}
              </h3>
              <div className="spacer" />
              <button className="ghost small" onClick={() => setShowReport(false)}>关闭 ✕</button>
            </div>
            <ScheduleView schedule={rt.schedule} barNameOf={barNameOf} highlightWave={rt.currentWaveIndex} />
          </div>
        </div>
      )}
    </div>
  );
}
