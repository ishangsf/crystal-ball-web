import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

function ruleBody(source: string, selector: string) {
  const match = source.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 's'));
  expect(match, `missing CSS rule for ${selector}`).not.toBeNull();
  return match?.[1] ?? '';
}

function ruleBodiesForSelector(source: string, selector: string) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = source.matchAll(
    new RegExp(`${escapedSelector}(?=\\s*(?:,|\\{))[^{}]*\\{([^{}]*)\\}`, 'g'),
  );
  return [...matches].map((match) => match[1] ?? '');
}

function ruleBodyWithDeclaration(source: string, selector: string, declaration: RegExp) {
  const body = [...ruleBodiesForSelector(source, selector)]
    .reverse()
    .find((candidate) => declaration.test(candidate));
  expect(body, `missing CSS declaration for ${selector}`).toBeDefined();
  return body ?? '';
}

function cssOutsideMediaQueries(source: string) {
  let result = '';
  let cursor = 0;
  while (cursor < source.length) {
    const mediaStart = source.indexOf('@media', cursor);
    if (mediaStart < 0) return result + source.slice(cursor);
    result += source.slice(cursor, mediaStart);
    const blockStart = source.indexOf('{', mediaStart);
    expect(blockStart, 'malformed @media rule').toBeGreaterThan(mediaStart);
    let depth = 1;
    let index = blockStart + 1;
    while (index < source.length && depth > 0) {
      if (source[index] === '{') depth += 1;
      if (source[index] === '}') depth -= 1;
      index += 1;
    }
    expect(depth, 'unterminated @media rule').toBe(0);
    cursor = index;
  }
  return result;
}

function expectFontSize(selector: string, minimum: number, maximum = Number.POSITIVE_INFINITY) {
  const body = ruleBodyWithDeclaration(styles, selector, /font-size\s*:/);
  const match = body.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px\b/);
  expect(match, `missing pixel font-size for ${selector}`).not.toBeNull();

  const size = Number(match?.[1]);
  expect(size, `${selector} font-size`).toBeGreaterThanOrEqual(minimum);
  expect(size, `${selector} font-size`).toBeLessThanOrEqual(maximum);
}

describe('欢迎页模型卡片响应式布局合同', () => {
  it('1107px 视口命中双列断点且卡片容器不会产生横向溢出', () => {
    const nonMediaRules = cssOutsideMediaQueries(styles);
    const breakpoint = styles.indexOf('@media (min-width: 721px) and (max-width: 1180px)');
    expect(breakpoint).toBeGreaterThanOrEqual(0);
    expect(1107).toBeGreaterThanOrEqual(721);
    expect(1107).toBeLessThanOrEqual(1180);

    const nextBreakpoint = styles.indexOf('\n@media ', breakpoint + 1);
    const responsiveRules = styles.slice(breakpoint, nextBreakpoint);
    expect(ruleBody(responsiveRules, '.modal--welcome .welcome-layout')).toMatch(
      /grid-template-columns:\s*206px\s+minmax\(0,\s*1fr\)/,
    );
    expect(ruleBody(responsiveRules, '.modal--welcome .workbook-cards')).toMatch(
      /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    );

    expect(ruleBody(styles, '.modal--welcome .modal__body')).toMatch(/overflow-x:\s*hidden/);
    expect(ruleBody(styles, '.modal--welcome .workbook-cards')).toMatch(/overflow-x:\s*hidden/);
    expect(styles).toMatch(
      /\.modal--welcome \.modal__body,[\s\S]*?\.modal--welcome \.workbook-card\s*\{\s*min-width:\s*0;/,
    );

    expect(ruleBodyWithDeclaration(nonMediaRules, '.modal--welcome .workbook-cards', /grid-auto-rows\s*:\s*184px/)).toMatch(
      /grid-auto-rows:\s*184px/,
    );
    expect(ruleBodyWithDeclaration(nonMediaRules, '.modal--welcome .workbook-card', /height\s*:\s*184px/)).toMatch(
      /height:\s*184px/,
    );

    const mobileStart = styles.indexOf('@media (max-width: 720px), (max-height: 650px)', breakpoint);
    expect(mobileStart).toBeGreaterThan(breakpoint);
    const mobileRules = styles.slice(mobileStart, styles.indexOf('\n@media ', mobileStart + 1));
    expect(ruleBody(mobileRules, '.modal--welcome .workbook-cards')).toMatch(/grid-auto-rows:\s*auto/);
    expect(ruleBody(mobileRules, '.modal--welcome .workbook-card')).toMatch(/height:\s*auto/);
  });

  it('welcome modal typography keeps body and supporting copy readable', () => {
    expectFontSize('.modal--welcome', 13, 13);
    expectFontSize('.modal--welcome .modal__header h2', 18, 18);
    expectFontSize('.modal--welcome .modal__header p', 12, 12);
    expectFontSize('.modal--welcome .eyebrow', 11, 11);

    for (const selector of [
      '.modal--welcome .import-model-button',
      '.modal--welcome .category-list button',
      '.modal--welcome .welcome-quick-actions strong',
      '.modal--welcome .workbook-card__heading strong',
      '.modal--welcome .welcome-preview .button',
    ]) {
      expectFontSize(selector, 12, 13);
    }

    for (const selector of [
      '.modal--welcome .welcome-sidebar p',
      '.modal--welcome .welcome-heading > span',
      '.modal--welcome .welcome-intro__brand small',
      '.modal--welcome .welcome-intro__steps',
      '.modal--welcome .welcome-radio-group label',
      '.modal--welcome .welcome-resources button',
      '.modal--welcome .welcome-quick-actions small',
      '.modal--welcome .workbook-card > small',
      '.modal--welcome .workbook-card > span:not(.workbook-card__icon)',
      '.modal--welcome .workbook-card p',
      '.modal--welcome .workbook-card__heading em',
      '.modal--welcome .workbook-card__source',
      '.modal--welcome .welcome-preview p',
      '.modal--welcome .welcome-preview small',
      '.modal--welcome .welcome-legal',
    ]) {
      expectFontSize(selector, 11);
    }

    // The body inherits the modal's 13px base size and must not reintroduce
    // the former 8–10px defaults through a narrower scoped override.
    expect(ruleBody(styles, '.modal--welcome .modal__body')).not.toMatch(
      /font-size\s*:\s*(?:8|9|10)px\b/,
    );
  });
});
