import 'leaflet/dist/leaflet.css';
import '@/styles/global.css';

import React from 'react';
import ReactDOM from 'react-dom/client';

import { initI18n } from '@/i18n';

import { App } from './App';

initI18n();

const container = document.getElementById('root');
if (!container) {
  throw new Error('PAQESTRA renderer root element is missing');
}

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
