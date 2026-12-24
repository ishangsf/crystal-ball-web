import { afterEach, beforeEach, expect, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('计算期间禁止网络请求')));
});

afterEach(() => {
  const calls = vi.mocked(fetch).mock.calls;
  cleanup();
  vi.unstubAllGlobals();
  expect(calls).toHaveLength(0);
});
