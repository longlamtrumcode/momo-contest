import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // `npm run api` serves /api/analyze on :8787; used by `vite` and `vite preview`.
  server: { host: '0.0.0.0', proxy: { '/api': 'http://localhost:8787' } },
});
