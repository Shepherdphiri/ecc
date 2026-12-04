import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createDemoWorkspaceState } from './src/lib/demo-seed.ts';
import type { WorkspaceState } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

let workspaceStore: WorkspaceState = createDemoWorkspaceState();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timezone: workspaceStore.settings.timezone });
  });

  app.get('/api/workspace', (_req, res) => {
    res.json(workspaceStore);
  });

  app.put('/api/workspace', (req, res) => {
    const incoming = req.body as Partial<WorkspaceState>;
    if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.brands)) {
      return res.status(400).json({ error: 'Invalid workspace payload' });
    }
    workspaceStore = incoming as WorkspaceState;
    return res.json({ ok: true });
  });

  app.post('/api/workspace/reset', (_req, res) => {
    workspaceStore = createDemoWorkspaceState();
    res.json(workspaceStore);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ecom Command Centre listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
