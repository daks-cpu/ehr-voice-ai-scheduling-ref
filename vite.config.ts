import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative asset paths so the built bundle works on GitHub Pages
  // (https://daks-cpu.github.io/ehr-voice-ai-scheduling-ref/) and Cloudflare Pages.
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 43123,
  },
  preview: {
    host: '127.0.0.1',
    port: 43123,
  },
});
