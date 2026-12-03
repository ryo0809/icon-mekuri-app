import { useEffect, useState } from 'react';
import type { previewSourceIcon } from '../application/preview-source-icon';

type Preview = Awaited<ReturnType<typeof previewSourceIcon>>;
type Props = { openPreview: (file: File) => Promise<Preview> };

export function App({ openPreview }: Props) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) return;
    let active = true;
    let current: Preview | undefined;
    setPreview(undefined);
    setError('');
    openPreview(file).then((result) => {
      if (active) {
        current = result;
        setPreview(result);
      } else {
        result.release();
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : '画像を読み込めませんでした。');
    });
    return () => {
      active = false;
      current?.release();
    };
  }, [file, openPreview]);

  return (
    <main>
      <h1>アイコンめくり</h1>
      <section aria-labelledby="source-heading">
        <h2 id="source-heading">元アイコンのプレビュー</h2>
        <p>この端末にあるPNG・JPEG画像を選んで確認できます。</p>
        <label htmlFor="source">元画像</label>
        <input id="source" type="file" accept="image/png,image/jpeg" onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          if (selected) setFile(selected);
          event.currentTarget.value = '';
        }} />
        {preview && <img src={preview.url} alt="選択した元アイコン" />}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}
