// @vitest-environment jsdom

import './setup';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GridRendererBoundary from '../src/components/GridRendererBoundary';

function FailedRenderer(): never {
  throw new Error('renderer failed');
}

describe('Univer 工作表渲染器错误边界', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('渲染器失败时显示明确错误且不伪装为另一套网格', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<GridRendererBoundary resetKey="book:sheet"><FailedRenderer /></GridRendererBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('工作表加载失败');
    expect(screen.getByRole('alert')).toHaveAttribute('data-grid-renderer-error', 'univer');
    expect(screen.queryByText('自主网格可用')).toBeNull();
  });

  it('渲染正常时直接展示 Univer 工作表', () => {
    render(<GridRendererBoundary resetKey="book:sheet"><div>Univer 工作表</div></GridRendererBoundary>);
    expect(screen.queryByText('Univer 工作表')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
