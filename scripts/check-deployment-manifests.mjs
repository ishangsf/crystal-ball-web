/* global URL, console */

import { readFileSync, statSync } from 'node:fs';

const root = new URL('../deploy/', import.meta.url);
const text = (name) => readFileSync(new URL(name, root), 'utf8');
const required = ['Containerfile', 'Web.Containerfile', 'compose.yaml', 'static-server.mjs', 'systemd/cbw-api.service', 'systemd/cbw-web.service', 'kubernetes/namespace.yaml', 'kubernetes/api.yaml', 'kubernetes/web.yaml'];
const missing = required.filter((name) => { try { return statSync(new URL(name, root)).isFile() === false; } catch { return true; } });
if (missing.length) throw new Error(`部署文件缺失：${missing.join('、')}`);
const compose = text('compose.yaml');
const api = text('kubernetes/api.yaml');
const web = text('kubernetes/web.yaml');
const systemd = `${text('systemd/cbw-api.service')}\n${text('systemd/cbw-web.service')}`;
const unsafe = [...compose.matchAll(/\b(?:trusted-headers|password=|secret=)\b/gi)].map((match) => match[0]);
if (unsafe.length) throw new Error(`部署模板包含不允许的联调或明文凭据：${unsafe.join('、')}`);
for (const [name, value] of [['compose', compose], ['kubernetes-api', api], ['kubernetes-web', web], ['systemd', systemd]]) {
  if (!value.includes('0.0.0.0') && name !== 'kubernetes-web') throw new Error(`${name} 未声明开放监听地址。`);
}
if (!compose.includes('CBW_AUTH_MODE: jwt') || !compose.includes('CBW_DATABASE_URL: ${CBW_DATABASE_URL:?')) throw new Error('Compose 未强制 JWT 与持久化数据库配置。');
if (!api.includes('runAsNonRoot: true') || !web.includes('runAsNonRoot: true') || !systemd.includes('NoNewPrivileges=true')) throw new Error('部署安全上下文不完整。');
console.log(`部署清单校验通过：${required.length} 个文件；生产模板强制 JWT、数据库、非 root 和权限降级。`);
