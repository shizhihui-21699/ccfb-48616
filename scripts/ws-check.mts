// WebSocket 推送验证:经 Vite 代理连接 /ws,触发一次状态变更,确认收到广播
import WebSocket from 'ws';

const ws = new WebSocket('ws://localhost:5173/ws');
let stateCount = 0;
let gotBroadcast = false;

ws.on('message', async (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === 'state') {
    stateCount += 1;
    if (stateCount === 1) {
      // 首个 state 是连接快照;之后触发一次服务端状态变更,验证广播会主动推到所有客户端
      await fetch('http://localhost:4000/api/show/auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ on: true }),
      });
    } else if (stateCount >= 2) {
      const auto = msg.state.runtime.autoMode;
      if (auto === true) gotBroadcast = true;
      console.log(`✓ 收到第 ${stateCount} 次 state 广播,autoMode=${auto}`);
      ws.close();
    }
  }
});

setTimeout(() => {
  if (gotBroadcast && stateCount >= 2) {
    console.log('✓ WebSocket 实时推送正常(经 Vite 代理)');
    process.exit(0);
  }
  console.error(`✗ 推送验证失败:broadcast=${gotBroadcast}, states=${stateCount}`);
  process.exit(1);
}, 5000);
