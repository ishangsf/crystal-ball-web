import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../artifacts/',import.meta.url));

// Only relocate paths inside the local evidence tree. SHA checks still use
// unmodified file bytes. Never relocate source workbooks or external URLs.
export function readArtifactJson(path: string) {
  return JSON.parse(readFileSync(path,'utf8'), (key, value) => {
    if (typeof value !== 'string' || !/path$/i.test(key)) return value;
    const match = /^(?:[A-Za-z]:)?\/.*?\/artifacts\/(.+)$/.exec(value.replace(/\\/g,'/'));
    if (!match) return value;
    const target = resolve(root,match[1]);
    if (!target.startsWith(resolve(root)+sep)) throw new Error('工件引用超出证据目录。');
    return target;
  });
}
