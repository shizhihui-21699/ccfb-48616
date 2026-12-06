import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { useAppState } from './state';
import Dashboard from './pages/Dashboard';
import Bars from './pages/Bars';
import Cues from './pages/Cues';
import RunShow from './pages/RunShow';
import Logs from './pages/Logs';

const NAV = [
  { to: '/dashboard', label: '总览' },
  { to: '/bars', label: '吊杆台账' },
  { to: '/cues', label: '提示单编排' },
  { to: '/run', label: '演出执行' },
  { to: '/logs', label: '运行日志' },
];

const STATUS_META: Record<string, { label: string; cls: string }> = {
  idle: { label: '空闲', cls: 'gray' },
  armed: { label: '待发', cls: 'info' },
  running: { label: '运行中', cls: 'ok' },
  paused: { label: '已暂停', cls: 'warn' },
  estop: { label: '急停', cls: 'block' },
};

export default function App() {
  const { state, connected } = useAppState();
  const status = state?.runtime.status ?? 'idle';
  const meta = STATUS_META[status] ?? STATUS_META.idle;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          padding: '0 22px',
          height: 58,
          background: 'rgba(13, 19, 26, 0.92)',
          borderBottom: '1px solid var(--border)',
          position: 'sticky',
          top: 0,
          zIndex: 30,
          backdropFilter: 'blur(8px)',
        }}
      >
        <div style={{ fontWeight: 750, fontSize: 16, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
          🎭 吊杆换景编排系统
        </div>
        <nav style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              style={({ isActive }) => ({
                padding: '6px 13px',
                borderRadius: 8,
                fontSize: 13.5,
                color: isActive ? '#eaf4ff' : 'var(--fg-dim)',
                background: isActive ? 'var(--accent-dim)' : 'transparent',
                border: '1px solid',
                borderColor: isActive ? 'var(--accent)' : 'transparent',
              })}
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="spacer" />
        <span
          className="badge"
          style={{
            background: connected ? 'rgba(53,196,138,0.15)' : 'rgba(255,77,79,0.15)',
            color: connected ? 'var(--ok)' : 'var(--danger)',
            border: `1px solid ${connected ? 'rgba(53,196,138,.4)' : 'rgba(255,77,79,.4)'}`,
          }}
        >
          ● {connected ? '已连接' : '断线重连中'}
        </span>
        <span className={`badge ${meta.cls}`}>状态:{meta.label}</span>
      </header>

      <main style={{ flex: 1, padding: '22px clamp(14px, 3vw, 34px)', maxWidth: 1500, width: '100%', margin: '0 auto' }}>
        {!state ? (
          <div className="panel muted">正在加载舞台数据…</div>
        ) : (
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/bars" element={<Bars />} />
            <Route path="/cues" element={<Cues />} />
            <Route path="/run" element={<RunShow />} />
            <Route path="/logs" element={<Logs />} />
          </Routes>
        )}
      </main>

      <footer className="faint" style={{ padding: '12px 24px', fontSize: 12, borderTop: '1px solid var(--border)' }}>
        安全原则:过载硬阻断 · 失衡锁止(整改签名/双人确认留痕)· 纵深重叠防挂碰 · 单波功率不超限 · P0 必保、超时取舍全程留痕
      </footer>
    </div>
  );
}
