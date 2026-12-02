import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FirebaseProvider } from './firebase/FirebaseProvider.tsx';
import { initServiceWorker } from './services/offlineCacheService.ts';
import {
  applyThemeToDocument,
  detectSystemHighContrast,
  getSafeLocalStorage,
  readBootThemePreference,
} from './domain/themePreferences.ts';
import './index.css';

applyThemeToDocument(
  readBootThemePreference(getSafeLocalStorage(), detectSystemHighContrast())
);
initServiceWorker();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <FirebaseProvider>
      <App />
    </FirebaseProvider>
  </ErrorBoundary>
);
