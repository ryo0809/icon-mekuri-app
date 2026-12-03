import { sourceIconFormat, type SourceIconFormat } from '../domain/source-icon';

export interface PreviewSource {
  header(): Promise<Uint8Array>;
  open(format: SourceIconFormat): Promise<{ url: string; release(): void }>;
}

export async function previewSourceIcon(source: PreviewSource) {
  const format = sourceIconFormat(await source.header());
  return source.open(format);
}
