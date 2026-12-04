// Supabase Edge Function: Production AI Readiness Engine
// Enforces minimum 90 days of uploaded sales history before generating any forecasts.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ForecastRequest {
  business_id: string;
  horizon_days?: number;
}

const MIN_SALES_HISTORY_DAYS = 90;

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  );

  const body = (await req.json()) as ForecastRequest;
  if (!body?.business_id) {
    return new Response(JSON.stringify({ error: 'business_id is required' }), { status: 400 });
  }

  // Verify minimum 90 days of sales history for this business
  const { data: earliestRow, error: minErr } = await supabase
    .from('sales_transactions')
    .select('order_date')
    .eq('business_id', body.business_id)
    .order('order_date', { ascending: true })
    .limit(1);

  const { data: latestRow, error: maxErr } = await supabase
    .from('sales_transactions')
    .select('order_date')
    .eq('business_id', body.business_id)
    .order('order_date', { ascending: false })
    .limit(1);

  if (minErr || maxErr) {
    return new Response(
      JSON.stringify({ error: (minErr ?? maxErr)?.message ?? 'Unable to query sales history' }),
      { status: 500 }
    );
  }

  const minDateStr = earliestRow?.[0]?.order_date;
  const maxDateStr = latestRow?.[0]?.order_date;
  let historySpanDays = 0;

  if (minDateStr && maxDateStr) {
    const startMs = new Date(`${minDateStr}T00:00:00Z`).getTime();
    const endMs = new Date(`${maxDateStr}T00:00:00Z`).getTime();
    historySpanDays = Math.max(0, Math.round((endMs - startMs) / 86400000) + 1);
  }

  if (historySpanDays < MIN_SALES_HISTORY_DAYS) {
    await supabase.from('ai_insights').delete().eq('business_id', body.business_id);
    return new Response(
      JSON.stringify({
        ok: true,
        eligible: false,
        status: 'insufficient_historical_data',
        message: 'Insufficient historical data for forecasting.',
        sales_history_days: historySpanDays,
        required_days: MIN_SALES_HISTORY_DAYS,
        forecasts: 0,
        generated_insights: 0,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const horizon = Math.min(90, Math.max(7, body.horizon_days ?? 30));

  const { data: recs, error } = await supabase
    .from('replenishment_recommendations')
    .select('sku, current_stock, average_daily_sales, days_cover, suggested_order_quantity, urgency')
    .eq('business_id', body.business_id);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  const insights = (recs ?? [])
    .filter((r) => r.urgency === 'Critical' || r.urgency === 'Urgent')
    .slice(0, 20)
    .map((r) => ({
      business_id: body.business_id,
      insight_type: 'stockout_prediction',
      sku: r.sku,
      confidence: 0.91,
      summary: `Predicted stockout within ${r.days_cover ?? 0} days at ${r.average_daily_sales}/day velocity.`,
      payload: {
        horizon_days: horizon,
        predicted_demand_units: Math.ceil(r.average_daily_sales * horizon),
        suggested_po_units: r.suggested_order_quantity,
      },
    }));

  await supabase.from('ai_insights').delete().eq('business_id', body.business_id);
  if (insights.length > 0) {
    await supabase.from('ai_insights').insert(insights);
  }

  return new Response(
    JSON.stringify({
      ok: true,
      eligible: true,
      horizon_days: horizon,
      sales_history_days: historySpanDays,
      generated_insights: insights.length,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
