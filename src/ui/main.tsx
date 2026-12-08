import '../io/betaChannel'; // first: under /beta/ it gives the beta its own saved settings and projects
import { createRoot } from 'react-dom/client';
import './tokens.css';
import './base.css';
import './boot.css';
import './settings/themes.css';
import './settings/settings.css';
import { registerOfflineWorker } from '../io/pwa';
import { installViewportAttributes } from './responsive/viewport';
import { Root } from './Root';
import { installAppearance } from './settings/apply';
import { ErrorBoundary } from './components/ErrorBoundary';

// Phone / tablet / desktop and touch as attributes on <html>, before the first render (the boot and error screens use them too).
installViewportAttributes();
// The saved look (theme, accent colour, interface size) before the first paint.
installAppearance();

// No StrictMode: booting creates the GPU device and must happen exactly once.
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Root />
  </ErrorBoundary>,
);

// Offline copy after the first visit (production web build only; not in the desktop app, not on the phone page).
registerOfflineWorker();
