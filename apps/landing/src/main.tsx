import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './home.css';

const root = document.getElementById('root')!;
const app = (
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// The built page already holds its HTML (scripts/prerender.mjs); `vite dev`
// serves an empty root.
if (root.firstElementChild) ReactDOM.hydrateRoot(root, app);
else ReactDOM.createRoot(root).render(app);
