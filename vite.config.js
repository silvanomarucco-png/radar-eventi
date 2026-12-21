import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = import.meta.dirname;

/**
 * Parti comuni dell'HTML (footer legale) scritte una volta sola in partials/.
 * Nelle pagine: <!-- @include footer-legale -->. Il risultato è HTML statico,
 * quindi dati societari e link alle policy restano visibili anche senza JavaScript.
 */
function htmlPartials() {
  return {
    name: 'html-partials',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html.replace(/<!--\s*@include\s+([\w-]+)\s*-->/g, (_, name) =>
          readFileSync(resolve(root, 'partials', `${name}.html`), 'utf8')),
    },
  };
}

const pages = ['index', 'admin', 'classifica', 'fonti', 'contatti', 'privacy', 'cookie'];

export default defineConfig({
  plugins: [htmlPartials(), tailwindcss()],
  server: { watch: { ignored: ['!**/partials/**'] } },
  build: {
    rollupOptions: {
      input: Object.fromEntries(pages.map((p) => [p, resolve(root, `${p}.html`)])),
    },
  },
});
