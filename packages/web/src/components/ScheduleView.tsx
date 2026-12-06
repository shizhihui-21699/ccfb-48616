import type { ScheduledCue, ScheduledMove, ScheduleIssue } from '@flycue/shared';
import { PRIORITY_LABEL } from '@flycue/shared';
import { Badge } from './ui';

const LEVEL_LABEL: Record<ScheduleIssue['level'], string> = {
  block: '阻断',
  warn: '警告',
  info: '提示',
};

export function IssueList({ issues }: { issues: ScheduleIssue[] }) {
  if (issues.length === 0) {
    return <div className="issue info" style={{ marginBottom: 0 }}>全部检查通过,无冲突与告警。</div>;
  }
  return (
    <div>
      {issues.map((iss, i) => (
        <div key={i} className={`issue ${iss.level}`}>
          <Badge level={iss.level === 'block' ? 'block' : iss.level === 'warn' ? 'warn' : 'info'}>
            {LEVEL_LABEL[iss.level]}
          </Badge>{' '}
          <span style={{ marginLeft: 6 }}>{iss.message}</span>
        </div>
      ))}
    </div>
  );
}

export function MoveRow({ move, barName }: { move: ScheduledMove; barName: string }) {
  return (
    <tr>
      <td className="mono">{barName}</td>
      <td>
        <Badge level={move.priority === 0 ? 'block' : move.priority === 1 ? 'warn' : 'gray'}>
          {PRIORITY_LABEL[move.priority]}
        </Badge>
      </td>
      <td className="mono">
        {move.from.toFixed(1)} → {move.to.toFixed(1)} m
      </td>
      <td>{move.direction === 'in' ? '下降进场' : '上升退场'}</td>
      <td className="mono">{move.durationSec.toFixed(1)} s</td>
      <td className="mono">{move.power} kW</td>
      <td>
        {move.needsOverrideAck && <Badge level="purple">双人确认</Badge>}
        {move.deferred && <Badge level="warn">已延后</Badge>}
        {!move.needsOverrideAck && !move.deferred && <span className="faint">—</span>}
      </td>
    </tr>
  );
}

export function ScheduleView({
  schedule,
  barNameOf,
  highlightWave,
}: {
  schedule: ScheduledCue;
  barNameOf: (id: number) => string;
  highlightWave?: number;
}) {
  return (
    <div>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <Badge level={schedule.blocked ? 'block' : 'ok'}>
          {schedule.blocked ? '不可执行' : '可执行'}
        </Badge>
        <Badge level={schedule.meetsMusic ? 'ok' : 'warn'}>
          {schedule.musicDurationSec == null
            ? '无音乐时长约束'
            : schedule.meetsMusic
              ? `满足音乐时长 ${schedule.musicDurationSec}s`
              : `超时 ${(schedule.makespanSec - schedule.musicDurationSec).toFixed(1)}s`}
        </Badge>
        <span className="pill">总耗时 {schedule.makespanSec}s</span>
        <span className="pill">波次 {schedule.waves.length}</span>
        <span className="pill">功率峰值 {schedule.powerPeak} kW</span>
        {schedule.deferredMoves.length > 0 && (
          <Badge level="warn">延后 {schedule.deferredMoves.length} 条动作</Badge>
        )}
      </div>

      {schedule.waves.length > 0 && (
        <div className="timeline">
          {schedule.waves.map((w) => (
            <div
              key={w.index}
              className={`wave-card ${highlightWave === w.index ? 'active' : ''}`}
            >
              <div className="toolbar" style={{ marginBottom: 8 }}>
                <strong>第 {w.index + 1} 波</strong>
                <div className="spacer" />
                <span className="pill mono">
                  {w.startSec.toFixed(1)}–{w.endSec.toFixed(1)}s
                </span>
              </div>
              <div style={{ marginBottom: 8 }}>
                {w.barIds.map((id) => (
                  <div key={id} className="mono" style={{ fontSize: 12.5 }}>
                    ▸ {barNameOf(id)}
                  </div>
                ))}
              </div>
              <div className="faint" style={{ fontSize: 12 }}>
                合计功率 <span className="mono">{w.power} kW</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <details style={{ marginTop: 10 }}>
        <summary className="muted" style={{ cursor: 'pointer' }}>
          动作明细({schedule.moves.length} 条执行 + {schedule.deferredMoves.length} 条延后)
        </summary>
        <div className="scroll-area" style={{ marginTop: 8 }}>
          <table>
            <thead>
              <tr>
                <th>吊杆</th>
                <th>优先级</th>
                <th>行程</th>
                <th>方向</th>
                <th>耗时</th>
                <th>功率</th>
                <th>标记</th>
              </tr>
            </thead>
            <tbody>
              {schedule.moves.map((m) => (
                <MoveRow key={m.barId} move={m} barName={barNameOf(m.barId)} />
              ))}
              {schedule.deferredMoves.map((m) => (
                <MoveRow key={`d-${m.barId}`} move={{ ...m, deferred: true }} barName={barNameOf(m.barId)} />
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <div style={{ marginTop: 14 }}>
        <h4>排程报告</h4>
        <IssueList issues={schedule.issues} />
      </div>
    </div>
  );
}
