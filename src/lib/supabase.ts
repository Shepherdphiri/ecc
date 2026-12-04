import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type {
  AlertRecord,
  AuditLogRecord,
  BusinessTenant,
  Channel,
  CostHistoryRecord,
  ImportRun,
  Product,
  ReturnRecord,
  SalesOrder,
  StockSnapshot,
  WorkspaceState,
} from './types';
import { createEmptyWorkspaceState } from './workspace-defaults';

const supabaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_URL as string | undefined)
    : undefined;
const supabaseAnonKey =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)
    : undefined;

const isPlaceholderEnv = (val?: string): boolean =>
  !val ||
  val.includes('your-project.supabase.co') ||
  val.includes('your-supabase-anon-key');

export const isSupabaseConfigured: boolean =
  Boolean(supabaseUrl && supabaseAnonKey) &&
  !isPlaceholderEnv(supabaseUrl) &&
  !isPlaceholderEnv(supabaseAnonKey);

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey);
  }
  return cachedClient;
}

export async function fetchWorkspaceFromSupabase(
  businessId?: string
): Promise<WorkspaceState | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data: bizRows, error: bizErr } = await client
    .from('businesses')
    .select('id, code, name, currency, timezone, vat_rate, fiscal_year_start_month, active')
    .order('created_at', { ascending: true });

  if (bizErr || !bizRows || bizRows.length === 0) {
    return createEmptyWorkspaceState();
  }

  const businesses: BusinessTenant[] = bizRows.map((b) => ({
    id: String(b.id),
    code: String(b.code),
    name: String(b.name),
    currency: String(b.currency ?? 'ZAR'),
    timezone: String(b.timezone ?? 'Africa/Johannesburg'),
    vatRate: Number(b.vat_rate ?? 0.15),
    fiscalYearStartMonth: Number(b.fiscal_year_start_month ?? 8),
    active: Boolean(b.active ?? true),
  }));

  const targetBiz =
    businesses.find((b) => b.id === businessId) ?? businesses[0];

  const [
    marketplacesRes,
    productsRes,
    snapshotsRes,
    salesRes,
    costsRes,
    returnsRes,
    uploadsRes,
    alertsRes,
    auditsRes,
  ] = await Promise.all([
    client.from('marketplaces').select('*').eq('business_id', targetBiz.id),
    client.from('products').select('*').eq('business_id', targetBiz.id),
    client.from('inventory_snapshots').select('*').eq('business_id', targetBiz.id),
    client.from('sales_transactions').select('*').eq('business_id', targetBiz.id),
    client.from('cost_history').select('*').eq('business_id', targetBiz.id),
    client.from('returns').select('*').eq('business_id', targetBiz.id),
    client
      .from('uploads')
      .select('*')
      .eq('business_id', targetBiz.id)
      .order('created_at', { ascending: false }),
    client
      .from('alerts')
      .select('*')
      .eq('business_id', targetBiz.id)
      .order('created_at', { ascending: false }),
    client
      .from('audit_logs')
      .select('*')
      .eq('business_id', targetBiz.id)
      .order('created_at', { ascending: false }),
  ]);

  const base = createEmptyWorkspaceState();
  base.activeBusinessId = targetBiz.id;
  base.businesses = businesses;
  base.settings.currency = targetBiz.currency;
  base.settings.timezone = targetBiz.timezone;
  base.settings.vatRate = targetBiz.vatRate;
  base.settings.fiscalYearStartMonth = targetBiz.fiscalYearStartMonth ?? 8;

  base.channels = (marketplacesRes.data ?? []).map((m): Channel => ({
    id: String(m.id),
    code: String(m.code),
    name: String(m.name),
    type: (m.channel_type as Channel['type']) ?? 'marketplace',
    idFieldName: 'SKU',
    commissionPct: Number(m.commission_pct ?? 0),
    feeModel: {
      fulfilmentFeePerUnit: Number(m.fulfilment_fee_per_unit ?? 0),
      paymentGatewayPct: 0,
      storageFeeMonthly: 0,
      notes: '',
    },
    activeStatuses: Array.isArray(m.active_statuses) ? m.active_statuses : ['Active'],
    exportColumns: ['SKU', 'Title', 'Qty'],
    active: Boolean(m.active ?? true),
  }));

  base.products = (productsRes.data ?? []).map((p): Product => ({
    stdCode: String(p.sku),
    title: String(p.description ?? p.sku),
    brandId: String(p.brand_name ?? 'unassigned'),
    categoryId: String(p.category_name ?? 'uncategorized'),
    status: String(p.status ?? 'Active'),
    cost: Number(p.current_cost ?? 0),
    rrpIncVat: Number(p.rrp_inc_vat ?? 0),
    packSize: Number(p.pack_size ?? 1),
    barcode: p.barcode ? String(p.barcode) : null,
    attributes: (p.attributes as Product['attributes']) ?? {},
    isBundle: Boolean(p.is_bundle ?? false),
  }));

  base.stockSnapshots = (snapshotsRes.data ?? []).map((s): StockSnapshot => ({
    id: String(s.id),
    productId: String(s.sku),
    locationId: String(s.location),
    onHand: Number(s.stock_on_hand ?? 0),
    committed: Number(s.reserved_stock ?? 0),
    onOrder: 0,
    inbound: Number(s.inbound_stock ?? 0),
    snapshotDate: String(s.snapshot_date ?? ''),
  }));

  base.orders = (salesRes.data ?? []).map((o): SalesOrder => ({
    id: String(o.id),
    orderId: String(o.order_id),
    orderDate: String(o.order_date),
    channelId: String(o.marketplace_id),
    productId: String(o.sku),
    qty: Number(o.qty ?? 0),
    grossSales: Number(o.gross_sales ?? 0),
    promoName: o.promo_name ? String(o.promo_name) : null,
    fees: (o.fees as Record<string, number>) ?? {},
    netSales: Number(o.net_sales ?? 0),
    saleStatus: String(o.sale_status ?? 'Delivered'),
    fulfilmentLocationId: null,
    customerLocationId: null,
  }));

  base.costHistory = (costsRes.data ?? []).map((c): CostHistoryRecord => ({
    id: String(c.id),
    businessId: String(c.business_id),
    sku: String(c.sku),
    cost: Number(c.cost ?? 0),
    effectiveDate: String(c.effective_date),
  }));

  base.returns = (returnsRes.data ?? []).map((r): ReturnRecord => ({
    rrn: String(r.rrn),
    orderId: String(r.rrn),
    requestDate: String(r.return_date),
    productId: String(r.sku),
    channelId: String(r.marketplace_id),
    reason: String(r.reason),
    status: String(r.status ?? 'Accepted'),
    qtyRequested: Number(r.quantity ?? 0),
    qtyAccepted: Number(r.quantity ?? 0),
  }));

  base.importRuns = (uploadsRes.data ?? []).map((u): ImportRun => ({
    id: String(u.id),
    templateId: null,
    type: String(u.source_type).toLowerCase(),
    filename: String(u.filename),
    rowsRead: Number(u.rows_read ?? 0),
    rowsOk: Number(u.rows_imported ?? 0),
    rowsRejected: Number(u.rows_rejected ?? 0),
    errors: [],
    dryRun: false,
    createdAt: String(u.created_at),
  }));

  base.alerts = (alertsRes.data ?? []).map((a): AlertRecord => ({
    id: String(a.id),
    businessId: String(a.business_id),
    sku: a.sku ? String(a.sku) : undefined,
    severity: (a.severity as AlertRecord['severity']) ?? 'Info',
    category: String(a.category ?? 'system'),
    title: String(a.title),
    message: String(a.message),
    acknowledged: Boolean(a.acknowledged),
    createdAt: String(a.created_at),
  }));

  base.auditLogs = (auditsRes.data ?? []).map((l): AuditLogRecord => ({
    id: String(l.id),
    businessId: String(l.business_id),
    actorRole: (l.actor_role as AuditLogRecord['actorRole']) ?? 'Business Owner',
    action: String(l.action),
    entityType: String(l.entity_type),
    entityId: String(l.entity_id),
    details: JSON.stringify(l.details ?? {}),
    createdAt: String(l.created_at),
  }));

  base.onboardingCompleted =
    businesses.length > 0 &&
    (base.products.length > 0 ||
      base.orders.length > 0 ||
      base.stockSnapshots.length > 0);

  return base;
}

export async function syncBusinessProfileToSupabase(
  biz: BusinessTenant
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.from('businesses').upsert(
    {
      id: biz.id,
      code: biz.code,
      name: biz.name,
      currency: biz.currency,
      timezone: biz.timezone,
      vat_rate: biz.vatRate,
      fiscal_year_start_month: biz.fiscalYearStartMonth ?? 8,
      active: biz.active,
    },
    { onConflict: 'code' }
  );
}

export async function clearBusinessDataInSupabase(
  businessId: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !businessId) return;
  await Promise.all([
    client.from('ai_insights').delete().eq('business_id', businessId),
    client.from('replenishment_recommendations').delete().eq('business_id', businessId),
    client.from('alerts').delete().eq('business_id', businessId),
    client.from('returns').delete().eq('business_id', businessId),
    client.from('cost_history').delete().eq('business_id', businessId),
    client.from('inventory_snapshots').delete().eq('business_id', businessId),
    client.from('sales_transactions').delete().eq('business_id', businessId),
    client.from('uploads').delete().eq('business_id', businessId),
    client.from('products').delete().eq('business_id', businessId),
  ]);
}
