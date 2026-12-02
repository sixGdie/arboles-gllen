import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { UiProvider } from './components/Ui';
import { Actualizacion } from './components/Actualizacion';
// Barlow: inspirada en la cartelería vial, legible al sol. Va incluida en la app (funciona sin señal).
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiProvider>
      <App />
      <Actualizacion />
    </UiProvider>
  </StrictMode>
);
