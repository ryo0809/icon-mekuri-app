export function sourceIconFormat(header: Uint8Array) {
  const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (pngSignature.every((byte, index) => byte === header[index])) return 'image/png';
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg';
  throw new Error('PNGまたはJPEGの画像を選んでください。');
}

export type SourceIconFormat = ReturnType<typeof sourceIconFormat>;
