import { Unzip, UnzipInflate, unzipSync } from 'fflate';

const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_ENTRIES = 5_000;

/** Validate the central directory before inflating, then enforce actual output budgets. */
export function unzipWorkbookBounded(archive: Uint8Array): Record<string, Uint8Array> {
  if (archive.byteLength > MAX_ARCHIVE_BYTES) throw new Error('工作簿超过 50 MB 安全限制。');
  const declared = new Map<string, number>();
  let declaredTotal = 0;
  unzipSync(archive, { filter(file) {
    if (declared.has(file.name) || /(^|\/)\.\.(\/|$)|\\|^\//.test(file.name)) throw new Error('工作簿包含重复或不安全的内部路径。');
    if (declared.size >= MAX_ENTRIES) throw new Error('工作簿包含过多内部文件。');
    declaredTotal += file.originalSize;
    if (!Number.isSafeInteger(file.originalSize) || file.originalSize < 0 || file.originalSize > MAX_ENTRY_BYTES || declaredTotal > MAX_TOTAL_BYTES) throw new Error('工作簿解压大小超过安全限制（单文件 64 MB / 总量 200 MB）。');
    declared.set(file.name, file.originalSize);
    return false;
  } });
  const entries: Record<string, Uint8Array> = Object.create(null);
  const seen = new Set<string>();
  let total = 0;
  const stream = new Unzip((file) => {
    if (!declared.has(file.name) || seen.has(file.name)) throw new Error('工作簿内部目录与数据不一致。');
    seen.add(file.name);
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      size += chunk.byteLength;
      total += chunk.byteLength;
      if (size > declared.get(file.name)! || size > MAX_ENTRY_BYTES || total > MAX_TOTAL_BYTES) {
        file.terminate();
        throw new Error('工作簿实际解压大小超过安全限制或目录声明。');
      }
      chunks.push(chunk);
      if (final) {
        if (size !== declared.get(file.name)) throw new Error('工作簿内部文件长度不一致。');
        const output = new Uint8Array(size);
        let offset = 0;
        for (const part of chunks) { output.set(part, offset); offset += part.length; }
        entries[file.name] = output;
      }
    };
    file.start();
  });
  stream.register(UnzipInflate);
  // Small input chunks bound the temporary inflate output before ondata can abort.
  for (let offset = 0; offset < archive.length; offset += 4096) stream.push(archive.subarray(offset, offset + 4096), offset + 4096 >= archive.length);
  if (Object.keys(entries).length !== declared.size) throw new Error('工作簿内部文件不完整。');
  return entries;
}
