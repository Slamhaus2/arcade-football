import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  publicDir: '../public',
  build: { outDir: '../dist', emptyOutDir: true },
  // Let ngrok tunnels through Vite's host check. The leading dot matches any
  // subdomain, so a new random ngrok URL keeps working.
  server: { allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app'] },
});
