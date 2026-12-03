import { createRoot } from 'react-dom/client';
import { browserPreview } from './adapters/browser-preview';
import { previewSourceIcon } from './application/preview-source-icon';
import { App } from './ui/App';
import './ui/style.css';

const root = document.getElementById('root');
if (!root) throw new Error('表示領域がありません。');
createRoot(root).render(<App openPreview={(file) => previewSourceIcon(browserPreview(file))} />);
