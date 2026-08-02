import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AuthProvider } from './contexts/AuthContext';
import { installFetchInterceptor } from './lib/api';
import { activatePwaUpdate, registerPwa } from './lib/pwa';
import { toast } from 'sonner';

installFetchInterceptor();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>
);

void registerPwa({
  onUpdateAvailable: (registration) => {
    toast.info('Uma nova versão da OFICINA está disponível.', {
      duration: Infinity,
      action: {
        label: 'Atualizar',
        onClick: () => activatePwaUpdate(registration),
      },
    });
  },
  onOfflineReady: () => {
    toast.success('OFICINA pronta para abrir mesmo sem conexão.');
  },
});
