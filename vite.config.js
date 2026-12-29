import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const studentOnly = process.env.VITE_STUDENT_ONLY === 'true';

export default defineConfig({
  build: {
    rollupOptions: {
      input: studentOnly
        ? { main: resolve(__dirname, 'index.html') }
        : {
            main: resolve(__dirname, 'index.html'),
            admin: resolve(__dirname, 'admin.html'),
          },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
      },
    },
  },
});
