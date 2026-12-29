import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        tv: path.resolve(__dirname, 'tv.html'),
        phone: path.resolve(__dirname, 'phone.html')
      }
    }
  }
});
