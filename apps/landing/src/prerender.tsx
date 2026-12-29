import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import App from './App';

/** HTML of the home page, written into dist/index.html by scripts/prerender.mjs. */
export function renderHome(): string {
  return renderToString(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
