import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { UiProvider } from './components/Ui';
import { Actualizacion } from './components/Actualizacion';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiProvider>
      <App />
      <Actualizacion />
    </UiProvider>
  </StrictMode>
);
