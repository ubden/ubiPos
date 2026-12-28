import './styles.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { initI18n } from './lib/i18n.ts';
import { initPwa } from './lib/pwa.ts';
import { followVersion } from './lib/renew.ts';
import { queryClient } from './lib/query.ts';
import { applyTheme } from './lib/theme.ts';

applyTheme();
initPwa();
followVersion();
await initI18n();
createRoot(document.getElementById('root') as HTMLElement).render(<StrictMode><QueryClientProvider client={queryClient}><App /></QueryClientProvider></StrictMode>);
