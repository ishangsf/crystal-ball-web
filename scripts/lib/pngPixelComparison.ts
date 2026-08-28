import { inflateSync } from 'node:zlib';

export type PixelBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type RgbaImage = {
  width: number;
  height: number;
  data: Uint8Array;
};

export type PixelComparison = {
  status: 'matched' | 'different' | 'incomparable';
  width: number | null;
  height: number | null;
  pixelCount: number;
  differingPixels: number | null;
  exactPixelRatio: number | null;
  meanAbsoluteChannelError: number | null;
  rootMeanSquareChannelError: number | null;
  maximumChannelError: number | null;
  diagnostic: string;
};

const pngSignature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} 必须是非负安全整数。`);
}

function paethPredictor(left: number, above: number, upperLeft: number): number {
  const estimate = left + above - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  return leftDistance <= aboveDistance && leftDistance <= upperLeftDistance
    ? left
    : aboveDistance <= upperLeftDistance ? above : upperLeft;
}

/**
 * Decodes the deliberately narrow PNG contract used by the Oracle screenshot
 * evidence. Unsupported PNG variants fail closed instead of being converted
 * by an environment-dependent image library.
 */
export function decodePngRgba(bytes: Uint8Array): RgbaImage {
  if (bytes.length < 33 || !pngSignature.every((value, index) => bytes[index] === value)) {
    throw new Error('像素证据不是有效 PNG 文件。');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  const idatParts: Uint8Array[] = [];
  let sawHeader = false;
  let sawEnd = false;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const typeOffset = offset + 4;
    const dataOffset = offset + 8;
    const nextOffset = dataOffset + length + 4;
    if (nextOffset > bytes.length) throw new Error('PNG 数据块长度越界。');
    const type = String.fromCharCode(...bytes.subarray(typeOffset, typeOffset + 4));
    if (type === 'IHDR') {
      if (length !== 13 || sawHeader) throw new Error('PNG IHDR 合同无效。');
      width = view.getUint32(dataOffset);
      height = view.getUint32(dataOffset + 4);
      const bitDepth = bytes[dataOffset + 8]!;
      colorType = bytes[dataOffset + 9]!;
      const compressionMethod = bytes[dataOffset + 10]!;
      const filterMethod = bytes[dataOffset + 11]!;
      const interlaceMethod = bytes[dataOffset + 12]!;
      if (width < 1 || height < 1 || !Number.isSafeInteger(width * height * 4)) throw new Error('PNG 尺寸无效或超出安全范围。');
      if (bitDepth !== 8 || ![2, 6].includes(colorType) || compressionMethod !== 0 || filterMethod !== 0 || interlaceMethod !== 0) {
        throw new Error(`PNG 编码不受像素门禁支持：bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlaceMethod}。`);
      }
      sawHeader = true;
    } else if (type === 'IDAT') {
      if (!sawHeader || sawEnd) throw new Error('PNG IDAT 顺序无效。');
      idatParts.push(bytes.slice(dataOffset, dataOffset + length));
    } else if (type === 'IEND') {
      sawEnd = true;
      break;
    }
    offset = nextOffset;
  }
  if (!sawHeader || !sawEnd || idatParts.length === 0) throw new Error('PNG 缺少 IHDR、IDAT 或 IEND。');
  const compressedLength = idatParts.reduce((total, part) => total + part.length, 0);
  const compressed = new Uint8Array(compressedLength);
  let compressedOffset = 0;
  idatParts.forEach((part) => {
    compressed.set(part, compressedOffset);
    compressedOffset += part.length;
  });
  const channels = colorType === 6 ? 4 : 3;
  const rowBytes = width * channels;
  const expectedInflatedLength = height * (rowBytes + 1);
  const inflated = inflateSync(compressed);
  if (inflated.length !== expectedInflatedLength) throw new Error('PNG 解压长度与 IHDR 尺寸不一致。');
  const decoded = new Uint8Array(width * height * channels);
  for (let row = 0; row < height; row += 1) {
    const sourceOffset = row * (rowBytes + 1);
    const filter = inflated[sourceOffset]!;
    if (filter > 4) throw new Error(`PNG 使用不支持的扫描线过滤器：${filter}。`);
    const targetOffset = row * rowBytes;
    for (let columnByte = 0; columnByte < rowBytes; columnByte += 1) {
      const raw = inflated[sourceOffset + 1 + columnByte]!;
      const left = columnByte >= channels ? decoded[targetOffset + columnByte - channels]! : 0;
      const above = row > 0 ? decoded[targetOffset - rowBytes + columnByte]! : 0;
      const upperLeft = row > 0 && columnByte >= channels ? decoded[targetOffset - rowBytes + columnByte - channels]! : 0;
      const predictor = filter === 0 ? 0
        : filter === 1 ? left
          : filter === 2 ? above
            : filter === 3 ? Math.floor((left + above) / 2)
              : paethPredictor(left, above, upperLeft);
      decoded[targetOffset + columnByte] = (raw + predictor) & 0xff;
    }
  }
  if (channels === 4) return { width, height, data: decoded };
  const rgba = new Uint8Array(width * height * 4);
  for (let source = 0, target = 0; source < decoded.length; source += 3, target += 4) {
    rgba[target] = decoded[source]!;
    rgba[target + 1] = decoded[source + 1]!;
    rgba[target + 2] = decoded[source + 2]!;
    rgba[target + 3] = 255;
  }
  return { width, height, data: rgba };
}

export function cropRgbaImage(image: RgbaImage, bounds: PixelBounds): RgbaImage {
  assertSafeInteger(bounds.left, '裁剪 left');
  assertSafeInteger(bounds.top, '裁剪 top');
  assertSafeInteger(bounds.width, '裁剪 width');
  assertSafeInteger(bounds.height, '裁剪 height');
  if (bounds.width < 1 || bounds.height < 1 || bounds.left + bounds.width > image.width || bounds.top + bounds.height > image.height) {
    throw new Error('裁剪区域超出 PNG 像素边界。');
  }
  const output = new Uint8Array(bounds.width * bounds.height * 4);
  for (let row = 0; row < bounds.height; row += 1) {
    const sourceStart = ((bounds.top + row) * image.width + bounds.left) * 4;
    output.set(image.data.subarray(sourceStart, sourceStart + bounds.width * 4), row * bounds.width * 4);
  }
  return { width: bounds.width, height: bounds.height, data: output };
}

export function compareRgbaPixels(reference: RgbaImage, actual: RgbaImage): PixelComparison {
  if (reference.width !== actual.width || reference.height !== actual.height) {
    return {
      status: 'incomparable',
      width: null,
      height: null,
      pixelCount: 0,
      differingPixels: null,
      exactPixelRatio: null,
      meanAbsoluteChannelError: null,
      rootMeanSquareChannelError: null,
      maximumChannelError: null,
      diagnostic: `图像尺寸不一致：基准 ${reference.width}×${reference.height}，实测 ${actual.width}×${actual.height}。`,
    };
  }
  const pixelCount = reference.width * reference.height;
  let differingPixels = 0;
  let absoluteError = 0;
  let squaredError = 0;
  let maximumChannelError = 0;
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    let pixelDiffers = false;
    for (let channel = 0; channel < 4; channel += 1) {
      const index = pixel * 4 + channel;
      const difference = Math.abs(reference.data[index]! - actual.data[index]!);
      if (difference !== 0) pixelDiffers = true;
      absoluteError += difference;
      squaredError += difference * difference;
      maximumChannelError = Math.max(maximumChannelError, difference);
    }
    if (pixelDiffers) differingPixels += 1;
  }
  const channelCount = pixelCount * 4;
  const matched = differingPixels === 0;
  return {
    status: matched ? 'matched' : 'different',
    width: reference.width,
    height: reference.height,
    pixelCount,
    differingPixels,
    exactPixelRatio: pixelCount === 0 ? 1 : (pixelCount - differingPixels) / pixelCount,
    meanAbsoluteChannelError: channelCount === 0 ? 0 : absoluteError / channelCount,
    rootMeanSquareChannelError: channelCount === 0 ? 0 : Math.sqrt(squaredError / channelCount),
    maximumChannelError,
    diagnostic: matched ? 'RGBA 像素逐值一致。' : `${differingPixels} 个像素存在 RGBA 差异。`,
  };
}
