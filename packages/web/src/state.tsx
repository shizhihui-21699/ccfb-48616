import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AppState, LogEntry, ServerMessage } from '@flycue/shared';
import { api } from './api';

interface StateContextValue {
  state: AppState | null;
  connected: boolean;
  /** 连接后收到的实时日志(页面刷新即清空) */
  liveLogs: LogEntry[];
  refresh: () => Promise<void>;
}

const StateContext = createContext<StateContextValue | null>(null);

export function StateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [connected, setConnected] = useState(false);
  const [liveLogs, setLiveLogs] = useState<LogEntry[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<number>(0);

  const refresh = useCallback(async () => {
    setState(await api.state());
  }, []);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function connect() {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed) return;
        setConnected(true);
        retryRef.current = 0;
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as ServerMessage;
          if (msg.type === 'state') {
            setState(msg.state);
          } else if (msg.type === 'log') {
            setLiveLogs((prev) => [...prev.slice(-199), msg.entry]);
          }
        } catch {
          // 忽略坏帧
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setConnected(false);
        retryRef.current = Math.min(retryRef.current + 1, 6);
        const delay = 500 * 2 ** retryRef.current;
        timer = setTimeout(connect, delay);
      };
      ws.onerror = () => ws.close();
    }

    refresh().catch((err) => console.error('初始加载失败:', err));
    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ state, connected, liveLogs, refresh }),
    [state, connected, liveLogs, refresh],
  );

  return <StateContext.Provider value={value}>{children}</StateContext.Provider>;
}

export function useAppState(): StateContextValue {
  const ctx = useContext(StateContext);
  if (!ctx) throw new Error('useAppState 必须在 StateProvider 内使用');
  return ctx;
}
