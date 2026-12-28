import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installAutomaticCsrfInterceptor} from './utils/studioApi';

installAutomaticCsrfInterceptor();

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // ignore if service workers are restricted in embedded frame
    });
  });
}
