import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.js';
import { ConfirmProvider, ToastProvider } from './components/ui/index.js';
import { I18nProvider } from './i18n/index.js';
import './styles/index.css';
import './styles/ui.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <ToastProvider>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </ToastProvider>
    </I18nProvider>
  </React.StrictMode>
);
