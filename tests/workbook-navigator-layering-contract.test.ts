import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('工作簿导航器层叠布局合同', () => {
  it('将导航器和工作表渲染器放入明确的层叠顺序', () => {
    expect(styles).toMatch(/\.workspace\s*\{[^}]*isolation:\s*isolate/);
    expect(styles).toMatch(/\.navigator\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1/);
    expect(styles).toMatch(/\.sheet-area\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*0/);
  });

  it('窄视口仍保留可覆盖工作表的导航器层级', () => {
    const mobileRules = styles.slice(styles.indexOf('@media (max-width: 720px), (max-height: 650px)'));
    expect(mobileRules).toMatch(/\.navigator\s*\{[^}]*position:\s*absolute;[^}]*z-index:\s*8/);
  });
});
