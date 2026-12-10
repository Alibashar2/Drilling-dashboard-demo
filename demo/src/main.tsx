// Demo Edition entry point: the original providers and styles, the demo shell.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import '../../upstream/src/index.css';
import { AuthProvider, PrefsProvider } from '../../upstream/src/lib/context';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PrefsProvider>
      <AuthProvider>
        <HashRouter>
          <App />
        </HashRouter>
      </AuthProvider>
    </PrefsProvider>
  </StrictMode>,
);
