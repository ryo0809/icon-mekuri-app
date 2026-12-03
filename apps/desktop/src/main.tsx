import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/style.css';

const root = document.getElementById('root');
if (!root) throw new Error('表示領域がありません。');
createRoot(root).render(<App />);
