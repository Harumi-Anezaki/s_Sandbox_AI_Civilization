import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const port = loadEnv(mode, process.cwd(), '').PORT || '8780';
  return {
    server: {
      host: '127.0.0.1',
      port: 5180,
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${port}` },
    },
    build: { outDir: 'dist', emptyOutDir: true },
  };
});
