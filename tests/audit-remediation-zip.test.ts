import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { unzipWorkbookBounded } from '../src/io/boundedZip';

function changeDeclaredSize(archive: Uint8Array, size: number): Uint8Array {
  const copy = archive.slice();
  const view = new DataView(copy.buffer);
  for (let i = 0; i < copy.length - 46; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, size, true); return copy; }
  throw new Error('fixture missing central directory');
}

describe('审查 F06 有预算的工作簿解压', () => {
  it('普通文件和空目录保持原始字节', () => {
    const entries = { 'xl/': new Uint8Array(), 'xl/workbook.xml': strToU8('<workbook/>') };
    const result = unzipWorkbookBounded(zipSync(entries));
    expect(Object.keys(result)).toEqual(Object.keys(entries));
    expect(result['xl/workbook.xml']).toEqual(entries['xl/workbook.xml']);
  });
  it('在解压前拒绝超预算目录声明，无需构造大文件', () => {
    const archive = changeDeclaredSize(zipSync({ 'large.xml': strToU8('small') }), 70 * 1024 * 1024);
    expect(() => unzipWorkbookBounded(archive)).toThrow('安全限制');
  });
  it('实际输出超过伪造的小目录声明时中止', () => {
    const archive = changeDeclaredSize(zipSync({ 'large.xml': new Uint8Array(1024 * 1024) }), 1);
    expect(() => unzipWorkbookBounded(archive)).toThrow('实际解压大小');
  });
  it('拒绝过多条目、不安全路径和损坏输入', () => {
    expect(() => unzipWorkbookBounded(zipSync(Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`f${i}`, new Uint8Array()]))))).toThrow('过多');
    expect(() => unzipWorkbookBounded(zipSync({ '../escape': strToU8('x') }))).toThrow('路径');
    expect(() => unzipWorkbookBounded(strToU8('not a zip'))).toThrow();
  });
});
