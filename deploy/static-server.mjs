/* global URL, process */

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { extname, join, normalize, sep, resolve } from 'node:path';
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

export function createWebServer(options = {}) {
const upstream = new URL(options.apiUpstream ?? process.env.CBW_API_UPSTREAM ?? 'http://127.0.0.1:8787');
if (!['http:', 'https:'].includes(upstream.protocol) || upstream.username || upstream.password) throw new Error('CBW_API_UPSTREAM 必须是 HTTP(S) 服务地址。');
return createServer((request, response) => {
  const pathname = request.url?.split('?')[0] ?? '/';
  if (pathname === '/api' || pathname.startsWith('/api/') || pathname === '/ready') {
    const headers = { ...request.headers, host: upstream.host };
    for (const name of ['connection', 'keep-alive', 'proxy-authorization', 'proxy-authenticate', 'te', 'trailer', 'transfer-encoding', 'upgrade']) delete headers[name];
    const transport = upstream.protocol === 'https:' ? httpsRequest : httpRequest;
    const forwarded = transport(upstream, { method: request.method, path: request.url, headers }, (result) => {
      response.writeHead(result.statusCode ?? 502, { ...result.headers, 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      result.pipe(response);
      result.on('error', () => response.destroy());
    });
    forwarded.on('error', () => { if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify({ error: { code: 'API_UPSTREAM_UNAVAILABLE', message: '计算服务暂时不可用。' } })); });
    response.on('close', () => forwarded.destroy());
    request.on('aborted', () => forwarded.destroy());
    request.pipe(forwarded);
    return;
  }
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
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createWebServer().listen(port, host, () => process.stdout.write(`前端静态服务已监听 ${host}:${port}\n`));
}
