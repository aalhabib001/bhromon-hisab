import { defineConfig } from 'vite';
import en from './src/i18n/en.json';

const texts: Record<string, string> = en;
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export default defineConfig({
  plugins: [
    {
      // Search engines and link previews read the page before its scripts run, so the English texts are built in.
      name: 'static-texts',
      transformIndexHtml: (html) => html.replace(/(data-i18n="([^"]+)"[^>]*>)(?=<\/)/g, (_, tag: string, key: string) => tag + escapeHtml(texts[key])),
    },
  ],
});
