/* global URL, process */

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('../dist/', import.meta.url)));
const host = process.env.CBW_WEB_HOST?.trim() || '0.0.0.0';
const parsedPort = Number(process.env.CBW_WEB_PORT ?? 5173);
const port = Number.isSafeInteger(parsedPort) && parsedPort > 0 && parsedPort < 65_536 ? parsedPort : 5173;
const contentTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2' };

function safePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0] || '/');
  const relative = normalize(decoded).replace(/^([/\\])+/, '');
  const candidate = join(root, relative);
  return candidate === root || candidate.startsWith(`${root}${sep}`) ? candidate : null;
}

const server = createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' });
    response.end();
    return;
  }
  if (request.url?.split('?')[0] === '/health') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(JSON.stringify({ status: 'healthy' }));
    return;
  }
  let filePath;
  try { filePath = safePath(request.url ?? '/'); } catch { filePath = null; }
  if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) filePath = join(root, 'index.html');
  if (!existsSync(filePath)) { response.writeHead(503); response.end('前端资源尚未构建。'); return; }
  const headers = { 'cache-control': filePath.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable', 'content-type': contentTypes[extname(filePath)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' };
  response.writeHead(200, headers);
  if (request.method === 'HEAD') { response.end(); return; }
  createReadStream(filePath).on('error', () => { if (!response.headersSent) response.writeHead(500); response.end(); }).pipe(response);
});

server.listen(port, host, () => process.stdout.write(`前端静态服务已监听 ${host}:${port}\n`));
