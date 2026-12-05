import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/sora/wght.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { store } from './store';
import './styles/app.css';
import { applySkin, readSkin, syncChrome } from './ui/skins';

applySkin(readSkin(), false);
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', syncChrome);

createRoot(document.getElementById('root')!).render(<App />);
void store.init();

// Offline support and automatic updates. Skipped in development.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((registration) => {
        const check = () => void registration.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check();
        });
      })
      .catch(() => {
        /* The app still works online without offline support. */
      });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // A newer version took over. Offer a reload instead of interrupting.
      if (hadController) store.setUpdateReady();
    });
  });
}
