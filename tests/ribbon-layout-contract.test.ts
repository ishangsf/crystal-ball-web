import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const stylesSource = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

describe('水晶球功能区密度合同', () => {
  it('按命令数量为五个分组分配独立网格，避免按钮互相覆盖', () => {
    for (const group of ['definition', 'run', 'analysis', 'crystal-tools', 'crystal-help']) {
      expect(appSource).toContain(`ribbon-group--${group}`);
    }
    expect(stylesSource).toMatch(/ribbon-group--definition[^}]*flex-basis:\s*266px/);
    expect(stylesSource).toMatch(/ribbon-group--run[^}]*flex-basis:\s*306px/);
    expect(stylesSource).toMatch(/ribbon-group--analysis[^}]*flex-basis:\s*218px/);
    expect(stylesSource).toMatch(/ribbon-group--crystal-tools[^}]*flex-basis:\s*318px/);
    expect(stylesSource).toMatch(/ribbon-group--definition \.ribbon-group__commands[^}]*grid-template-columns:\s*repeat\(4/);
    expect(stylesSource).toMatch(/ribbon-group--run \.ribbon-group__commands[^}]*grid-template-columns:\s*repeat\(5/);
    expect(stylesSource).toMatch(/ribbon-group--analysis \.ribbon-group__commands[^}]*grid-template-columns:\s*repeat\(3/);
    expect(stylesSource).toMatch(/ribbon-group--crystal-tools \.ribbon-group__commands[^}]*grid-template-columns:\s*repeat\(4/);
  });

  it('所有选项卡按内容分配按钮宽度，标题和说明保持单行，滚动条不挤占分组名称', () => {
    expect(stylesSource).toMatch(/\.ribbon-group\s*\{[^}]*flex:\s*none/);
    expect(stylesSource).toMatch(/\.ribbon-command\s*\{[^}]*flex:\s*none/);
    for (const part of ['label', 'sub']) {
      const rule = stylesSource.match(new RegExp(`\\.ribbon-command__${part}\\s*\\{([^}]*)\\}`))?.[1];
      expect(rule).toContain('white-space: nowrap');
      expect(rule).not.toContain('overflow: hidden');
    }
    expect(stylesSource).toMatch(/\.ribbon-groups[^}]*overflow-x:\s*auto/);
    expect(stylesSource).not.toMatch(/\.ribbon-groups\s*\{[^}]*[;{]\s*height:\s*\d+px/);
  });

  it('保留按钮与命令组的可访问名称', () => {
    expect(appSource).toContain('accessibleLabel="时间序列预测，预测工作流"');
    expect(appSource).toMatch(/role="group" aria-label="定义命令"/);
    expect(appSource).toMatch(/role="group" aria-label="运行命令"/);
  });
});
