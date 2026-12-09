import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createServerApp } from './src/server/app';
import { getPrismaClient } from './src/db/prisma';
import { PrismaErpRepository } from './src/repositories/prismaErpRepository';

const PORT = 3000;

async function startServer() {
  const app = createServerApp();

  const isProd = process.env.NODE_ENV === 'production';
  if (
    !isProd &&
    process.env.ALLOW_PGLITE_DEV === undefined &&
    process.env.DATABASE_URL?.includes(':5433')
  ) {
    process.env.ALLOW_PGLITE_DEV = 'true';
  }
  if (!isProd) {
    // Serve a zero-WebSocket /@vite/client shim in dev mode so HMR-disabled environments
    // (e.g. Cloud Run / AI Studio iframe proxy) never trigger "[vite] Error: WebSocket closed without opened."
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    const id = el.getAttribute('data-vite-dev-id');
    if (id) linkSheetsMap.set(id, el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (typeof document === 'undefined' || linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (typeof document === 'undefined') return;
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    prune() {},
    dispose() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
class ErrorOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FARMER TRUST ERP server listening on http://0.0.0.0:${PORT}`);
  });

  // #25 Background Scheduled Database Backup Loop (every 15 minutes)
  const runAutoBackupSweep = async () => {
    try {
      const prisma = await getPrismaClient();
      const enabledSettings = await prisma.systemSetting.findMany({
        where: { autoBackupEnabled: true },
        select: { companyId: true },
      });
      if (enabledSettings.length === 0) return;
      const repo = new PrismaErpRepository(prisma);
      for (const s of enabledSettings) {
        await repo.runAutoBackupIfDue(s.companyId).catch((err) => {
          console.error(`[AutoBackup] failed for ${s.companyId}:`, err);
        });
      }
    } catch (err) {
      console.error('[AutoBackup] sweep error:', err);
    }
  };
  const backupTimer = setInterval(() => {
    void runAutoBackupSweep();
  }, 15 * 60 * 1000);
  if (typeof backupTimer.unref === 'function') {
    backupTimer.unref();
  }
}

void startServer();
