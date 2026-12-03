import type { PreviewSource } from '../application/preview-source-icon';

export function browserPreview(file: File): PreviewSource {
  return {
    async header() {
      return new Uint8Array(await file.slice(0, 8).arrayBuffer());
    },
    async open(format) {
      const url = URL.createObjectURL(file.slice(0, file.size, format));
      const release = () => URL.revokeObjectURL(url);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return { url, release };
      } catch {
        release();
        throw new Error('画像を読み込めませんでした。別の画像を選んでください。');
      }
    },
  };
}
