import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../assets/app.css';
import App from './App';

const container = document.getElementById('root');
if (!container) {
  throw new Error('OmniShield onboarding root element is missing.');
}

createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
