import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { StateProvider } from './state';
import { ToastProvider } from './components/ui';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <StateProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </StateProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
