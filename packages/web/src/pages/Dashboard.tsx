import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Bar } from '@flycue/shared';
import { currentLoad, evaluateBalance, fullLoad } from '@flycue/shared';
import { useAppState } from '../state';
import { Badge } from '../components/ui';

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="panel" style={{ padding: '14px 16px' }}>
      <div className="faint" style={{ fontSize: 12.5, marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: tone ?? 'var(--fg)' }} className="mono">
        {value}
      </div>
      {sub && <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function balanceBadge(bar: Bar, tolerance: number) {
  const bal = evaluateBalance(bar, {
    barCount: 30, powerLimitKw: 0, balanceToleranceKg: tolerance, waveGapSec: 0, parkEpsilon: 0,
  });
  if (bal.state === 'overloaded') return <Badge level="block">过载</Badge>;
  if (bal.state === 'unbalanced') return <Badge level="warn">失衡 {bal.delta > 0 ? '+' : ''}{bal.delta}kg</Badge>;
  return <Badge level="ok">正常</Badge>;
}

export default function Dashboard() {
  const { state } = useAppState();
  if (!state) return null;
  const { bars, cues, settings } = state;

  const stats = useMemo(() => {
    const loaded = bars.filter((b) => b.items.length > 0);
    const overloaded = bars.filter((b) => evaluateBalance(b, settings).state === 'overloaded');
    const unbalanced = bars.filter((b) => evaluateBalance(b, settings).state === 'unbalanced');
    const totalLoad = bars.reduce((s, b) => s + currentLoad(b), 0);
    const inMotion = bars.filter((b) => b.moving).length;
    return { loaded: loaded.length, overloaded, unbalanced, totalLoad, inMotion };
  }, [bars, settings]);

  const problemBars = [...stats.overloaded, ...stats.unbalanced];

  return (
    <div>
      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <Stat label="吊杆总数 / 已挂片" value={`${bars.length} / ${stats.loaded}`} sub="30 根固定编位" />
        <Stat label="当前总挂重" value={`${stats.totalLoad} kg`} sub="含演出中已卸景扣减" />
        <Stat
          label="配重异常"
          value={`${problemBars.length}`}
          sub={`过载 ${stats.overloaded.length} · 失衡 ${stats.unbalanced.length}`}
          tone={problemBars.length ? 'var(--warn)' : 'var(--ok)'}
        />
        <Stat label="动作中吊杆" value={`${stats.inMotion}`} sub="实时推送" tone={stats.inMotion ? 'var(--accent)' : undefined} />
      </div>

      <div className="grid cols-2">
        <div className="panel">
          <h3>安全关注吊杆</h3>
          {problemBars.length === 0 ? (
            <div className="muted">全部吊杆配重正常,无过载。</div>
          ) : (
            <div className="scroll-area">
              <table>
                <thead>
                  <tr><th>吊杆</th><th>挂重/基准</th><th>额定</th><th>状态</th><th>放行方式</th></tr>
                </thead>
                <tbody>
                  {problemBars.map((b) => {
                    const load = currentLoad(b);
                    return (
                      <tr key={b.id}>
                        <td className="mono">{b.name}</td>
                        <td className="mono">{load} / {fullLoad(b)} kg</td>
                        <td className="mono">{b.ratedLoad} kg</td>
                        <td>{balanceBadge(b, settings.balanceToleranceKg)}</td>
                        <td>
                          {b.counterweightRectified ? <Badge level="ok">已整改签名</Badge>
                            : b.overrideActive ? <Badge level="purple">双人确认</Badge>
                            : <Link to="/bars"><Badge level="block">锁止中,去处理</Badge></Link>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="panel">
          <h3>今晚提示单({cues.length} 个提示)</h3>
          <div className="scroll-area">
            <table>
              <thead>
                <tr><th>编号</th><th>名称</th><th>动作杆数</th><th>音乐时长</th></tr>
              </thead>
              <tbody>
                {cues.map((c) => (
                  <tr key={c.id}>
                    <td className="mono">
                      <Link to="/cues">{c.cueNo}</Link>
                    </td>
                    <td>{c.name}</td>
                    <td className="mono">{c.moves.length}</td>
                    <td className="mono">{c.musicDurationSec == null ? '—' : `${c.musicDurationSec}s`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Link to="/run"><button className="primary">进入操作员执行页 →</button></Link>
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>全局约束参数</h3>
        <div className="grid cols-4">
          <div>
            <div className="faint" style={{ fontSize: 12 }}>单提示功率上限</div>
            <div className="mono" style={{ fontSize: 18 }}>{settings.powerLimitKw} kW</div>
          </div>
          <div>
            <div className="faint" style={{ fontSize: 12 }}>配重失衡容差</div>
            <div className="mono" style={{ fontSize: 18 }}>±{settings.balanceToleranceKg} kg</div>
          </div>
          <div>
            <div className="faint" style={{ fontSize: 12 }}>波次安全间隔</div>
            <div className="mono" style={{ fontSize: 18 }}>{settings.waveGapSec} s</div>
          </div>
          <div>
            <div className="faint" style={{ fontSize: 12 }}>端位判定容差</div>
            <div className="mono" style={{ fontSize: 18 }}>{settings.parkEpsilon} m</div>
          </div>
        </div>
        <div className="faint" style={{ fontSize: 12.5, marginTop: 10 }}>
          参数可在「吊杆台账」页底部调整;排程器与执行引擎共享同一份纯 TypeScript 规则,页面试排结果与现场执行完全一致。
        </div>
      </div>
    </div>
  );
}
