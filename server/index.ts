// One port for everything: the game page (Vite in dev, built files in production)
// and the game's WebSocket at /ws. Share that port with ngrok / Cloudflare.

import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Conn, Rooms } from './rooms';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3100;
const PROD = process.env.NODE_ENV === 'production';

const app = express();
const server = http.createServer(app);

if (PROD) {
  app.use(express.static(path.join(root, 'dist')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: path.join(root, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return; // leave Vite's HMR socket alone
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

// Every tab gets a connection; it creates or joins a room with its first message.
const rooms = new Rooms();
wss.on('connection', (ws) => new Conn(ws, rooms));

server.listen(PORT, () => {
  console.log(`Arcade Football running at http://localhost:${PORT}  (${PROD ? 'production' : 'dev'})`);
});
