/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function openOptimizer() { const user = userEvent.setup(); render(<App />); await user.click(screen.getByRole('button', { name: '打开模型' })); await user.click(screen.getByRole('button', { name: /优化求解/ })); return { user, dialog: screen.getByRole('dialog', { name: '优化求解器' }) }; }

it('Browser retains local optimization and makes zero task API calls', async () => { const { user, dialog } = await openOptimizer(); await user.click(within(dialog).getByRole('button', { name: '运行优化' })); await within(dialog).findByRole('heading', { name: '当前最佳可行候选' }); });
