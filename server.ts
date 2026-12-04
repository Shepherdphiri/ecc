import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { createEmptyWorkspaceState } from './src/lib/workspace-defaults.ts';
import type { WorkspaceState } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const isSupabaseEnabled =
  Boolean(supabaseUrl && supabaseServiceKey) &&
  !supabaseUrl.includes('your-project.supabase.co') &&
  !supabaseServiceKey.includes('your-supabase');

const supabaseAdmin = isSupabaseEnabled
  ? createClient(supabaseUrl, supabaseServiceKey)
  : null;

// Production state starts strictly empty — zero demo, mock, or seeded records
let workspaceStore: WorkspaceState = createEmptyWorkspaceState();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'production',
      supabaseConnected: isSupabaseEnabled,
      timezone: workspaceStore.settings.timezone,
    });
  });

  app.get('/api/workspace', async (_req, res) => {
    if (supabaseAdmin && workspaceStore.activeBusinessId) {
      const { data: biz } = await supabaseAdmin
        .from('businesses')
        .select('id, code, name, currency, timezone, vat_rate, fiscal_year_start_month, active')
        .eq('id', workspaceStore.activeBusinessId)
        .maybeSingle();
      if (biz) {
        workspaceStore.settings.currency = String(biz.currency ?? workspaceStore.settings.currency);
        workspaceStore.settings.timezone = String(biz.timezone ?? workspaceStore.settings.timezone);
        workspaceStore.settings.vatRate = Number(biz.vat_rate ?? workspaceStore.settings.vatRate);
      }
    }
    res.json(workspaceStore);
  });

  app.put('/api/workspace', (req, res) => {
    const incoming = req.body as Partial<WorkspaceState>;
    if (
      !incoming ||
      typeof incoming !== 'object' ||
      !Array.isArray(incoming.brands) ||
      !Array.isArray(incoming.products)
    ) {
      return res.status(400).json({ error: 'Invalid workspace payload' });
    }
    workspaceStore = incoming as WorkspaceState;
    return res.json({ ok: true });
  });

  app.post('/api/workspace/reset', async (_req, res) => {
    const activeBizId = workspaceStore.activeBusinessId;
    if (supabaseAdmin && activeBizId) {
      await Promise.all([
        supabaseAdmin.from('ai_insights').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('replenishment_recommendations').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('alerts').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('returns').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('cost_history').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('inventory_snapshots').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('sales_transactions').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('uploads').delete().eq('business_id', activeBizId),
        supabaseAdmin.from('products').delete().eq('business_id', activeBizId),
      ]);
    }
    workspaceStore = createEmptyWorkspaceState();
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
