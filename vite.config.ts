import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function inlineCssPlugin(): Plugin {
  return {
    name: 'inline-css',
    enforce: 'post',
    apply: 'build',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset' || typeof htmlAsset.source !== 'string') return;
      let html = htmlAsset.source;
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'asset' && fileName.endsWith('.css') && typeof chunk.source === 'string') {
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkRe = new RegExp(`<link[^>]+href="\\/?${escaped}"[^>]*>`, 'i');
          if (linkRe.test(html)) {
            html = html.replace(linkRe, `<style>${chunk.source}</style>`);
            delete bundle[fileName];
          }
        }
      }
      htmlAsset.source = html;
    },
  };
}

const httpsCert = process.env.HTTPS_CERT;
const httpsKey = process.env.HTTPS_KEY;
const httpsConfig =
  httpsCert && httpsKey && fs.existsSync(httpsCert) && fs.existsSync(httpsKey)
    ? {
        cert: fs.readFileSync(httpsCert),
        key: fs.readFileSync(httpsKey),
      }
    : undefined;

const allowedHosts = process.env.VITE_ALLOWED_HOSTS
  ? process.env.VITE_ALLOWED_HOSTS.split(',')
      .map((host) => host.trim())
      .filter(Boolean)
  : undefined;

export default defineConfig({
  plugins: [react(), inlineCssPlugin()],
  server: {
    port: 5173,
    host: true,
    ...(allowedHosts?.length ? { allowedHosts } : {}),
    https: httpsConfig,
  },
  preview: {
    port: 4188,
    host: true,
    ...(allowedHosts?.length ? { allowedHosts } : {}),
    https: httpsConfig,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
