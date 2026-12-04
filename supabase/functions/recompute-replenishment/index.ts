// Supabase Edge Function: Recompute Replenishment & Alerts for a Business Tenant
// Enforces that both inventory snapshots AND sales transactions exist before producing recommendations.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface RecomputeRequest {
  business_id: string;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const supabase = createClient(supabaseUrl, serviceKey);

  try {
    const body = (await req.json()) as RecomputeRequest;
    if (!body?.business_id) {
      return new Response(JSON.stringify({ error: 'business_id is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const [{ count: sohCount }, { count: salesCount }] = await Promise.all([
      supabase
        .from('inventory_snapshots')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', body.business_id),
      supabase
        .from('sales_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', body.business_id),
    ]);

    if (!sohCount || !salesCount) {
      await supabase
        .from('replenishment_recommendations')
        .delete()
        .eq('business_id', body.business_id);

      return new Response(
        JSON.stringify({
          ok: true,
          eligible: false,
          message: 'Insufficient data to generate replenishment recommendations.',
          business_id: body.business_id,
          recomputed_skus: 0,
          urgent_alerts_generated: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: updatedCount, error: fnErr } = await supabase.rpc(
      'fn_calculate_replenishment',
      { p_business_id: body.business_id }
    );

    if (fnErr) {
      return new Response(JSON.stringify({ error: fnErr.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const { data: urgentItems } = await supabase
      .from('replenishment_recommendations')
      .select('sku, current_stock, days_cover, suggested_order_quantity, urgency')
      .eq('business_id', body.business_id)
      .in('urgency', ['Critical', 'Urgent']);

    if (urgentItems && urgentItems.length > 0) {
      const alertRows = urgentItems.slice(0, 25).map((item) => ({
        business_id: body.business_id,
        sku: item.sku,
        severity: item.urgency === 'Critical' ? 'Critical' : 'Warning',
        category: 'replenishment',
        title: `${item.urgency} replenishment alert: ${item.sku}`,
        message: `Current stock ${item.current_stock} (${item.days_cover ?? 0}d cover). Suggested order: ${item.suggested_order_quantity} units.`,
      }));
      await supabase.from('alerts').insert(alertRows);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        eligible: true,
        business_id: body.business_id,
        recomputed_skus: updatedCount ?? 0,
        urgent_alerts_generated: urgentItems?.length ?? 0,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected failure' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
