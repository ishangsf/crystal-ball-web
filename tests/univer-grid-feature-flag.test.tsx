// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/components/UniverWorkbookGrid', () => ({
  default: ({ sheetName }: { sheetName: string }) => <div data-testid="univer-grid-stub" data-sheet={sheetName}>Univer OSS</div>,
}));

import App from '../src/App';

describe('Univer OSS 唯一工作表渲染器', () => {
  afterEach(cleanup);

  beforeEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('默认入口直接加载 Univer，不保留自主网格', async () => {
    render(<App />);
    await waitFor(() => expect(screen.queryByTestId('univer-grid-stub')).not.toBeNull());
    expect(document.querySelector('[data-grid-renderer="univer-oss"]')).not.toBeNull();
    expect(document.querySelector('[data-grid-renderer="autonomous"]')).toBeNull();
    expect(document.querySelector('[data-grid-renderer-fallback]')).toBeNull();
  });

  it('遗留渲染器查询参数不再改变唯一渲染器', async () => {
    window.history.replaceState({}, '', '/?gridRenderer=autonomous');
    render(<App />);
    await waitFor(() => expect(screen.queryByTestId('univer-grid-stub')).not.toBeNull());
    expect(document.querySelector('[data-grid-renderer="univer-oss"]')).not.toBeNull();
    expect(document.querySelector('[data-grid-renderer="autonomous"]')).toBeNull();
  });
});
