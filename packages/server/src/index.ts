import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { store } from './store.js';
import { initWebSocket } from './ws.js';
import { api } from './api.js';

const PORT = Number(process.env.PORT ?? 4000);

store.load();

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api', api);

// 统一错误处理
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error('[api] 未捕获错误:', err);
    res.status(500).json({ ok: false, error: '服务器内部错误' });
  },
);

const server = createServer(app);
initWebSocket(server);

server.listen(PORT, () => {
  console.log(`[flycue] 后端已启动:http://localhost:${PORT}`);
  console.log(`[flycue] WebSocket:ws://localhost:${PORT}/ws`);
});
