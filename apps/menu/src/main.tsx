import './fonts/fonts.css';
import './styles/base.css';
import './styles/themes.css';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';

// Pencereler geçmişe adım ekler; geri tuşunda sayfa yerinden oynamasın.
history.scrollRestoration = 'manual';
createRoot(document.getElementById('root') as HTMLElement).render(<App />);
