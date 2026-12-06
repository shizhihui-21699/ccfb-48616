import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import type { LogEntry, ServerMessage } from '@flycue/shared';
import { store } from './store.js';

let wss: WebSocketServer | null = null;

export function initWebSocket(server: Server): void {
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    send(ws, { type: 'state', state: store.snapshot() });
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === 'ping') send(ws, { type: 'ping' } as unknown as ServerMessage);
      } catch {
        // 忽略非法帧
      }
    });
  });
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

export function broadcastState(): void {
  if (!wss) return;
  const msg: ServerMessage = { type: 'state', state: store.snapshot() };
  for (const client of wss.clients) send(client, msg);
}

export function broadcastLog(entry: LogEntry): void {
  if (!wss) return;
  const msg: ServerMessage = { type: 'log', entry };
  for (const client of wss.clients) send(client, msg);
}
