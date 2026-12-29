import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const webDist = path.join(rootDir, 'web', 'dist');

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) return info.address;
    }
  }
  return '127.0.0.1';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ joinUrl: `http://${getLanIp()}:${PORT}/phone.html` }));
    return;
  }

  let filePath = path.join(webDist, url.pathname === '/' ? 'tv.html' : url.pathname);
  if (!filePath.startsWith(webDist) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws' });
let tvSocket = null;
const phoneSockets = new Map();
let lastStateMsg = null;

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  const role = url.searchParams.get('role');
  const clientId = url.searchParams.get('clientId') || 'unknown';

  if (role === 'tv') {
    tvSocket = ws;
    ws.on('message', data => {
      const text = data.toString();
      lastStateMsg = text;
      for (const pws of phoneSockets.values()) {
        if (pws.readyState === 1) pws.send(text);
      }
    });
    ws.on('close', () => {
      if (tvSocket === ws) tvSocket = null;
    });
  } else {
    phoneSockets.set(clientId, ws);
    if (lastStateMsg) ws.send(lastStateMsg);
    ws.on('message', data => {
      if (tvSocket && tvSocket.readyState === 1) tvSocket.send(data.toString());
    });
    ws.on('close', () => {
      phoneSockets.delete(clientId);
      if (tvSocket && tvSocket.readyState === 1) {
        tvSocket.send(JSON.stringify({ type: 'clientDisconnected', clientId }));
      }
    });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLanIp();
  console.log(`\n⚔️  Crown & Clash Dev Server running!`);
  console.log(`   TV Screen:        http://localhost:${PORT}/tv.html`);
  console.log(`   Phone Controller: http://${ip}:${PORT}/phone.html\n`);
});
