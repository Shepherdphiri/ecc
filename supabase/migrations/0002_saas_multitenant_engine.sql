-- Phase 3 & Phase 9: Multi-Tenant Normalized PostgreSQL / Supabase Architecture
-- SKU is the universal product key across Sales, Inventory, Replenishment, Returns, Costing, and Reporting.
-- Enforces strict business isolation with Row-Level Security (RLS) across all 5 SaaS roles.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tenants (Businesses)
CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'ZAR',
  timezone TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  vat_rate NUMERIC(5,4) NOT NULL DEFAULT 0.15,
  fiscal_year_start_month INTEGER NOT NULL DEFAULT 8 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Users & 5-Tier RBAC
CREATE TYPE saas_role AS ENUM (
  'Platform Owner',
  'Business Owner',
  'Manager',
  'User',
  'Read Only'
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  business_id UUID REFERENCES businesses(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role saas_role NOT NULL DEFAULT 'Read Only',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Marketplaces (Takealot, Amazon, Makro Marketplace, Leroy Merlin, Own Store)
CREATE TABLE IF NOT EXISTS marketplaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  channel_type TEXT NOT NULL DEFAULT 'marketplace',
  commission_pct NUMERIC(6,2) NOT NULL DEFAULT 12.00,
  fulfilment_fee_per_unit NUMERIC(10,2) NOT NULL DEFAULT 0,
  uses_universal_sku BOOLEAN NOT NULL DEFAULT TRUE,
  active_statuses TEXT[] NOT NULL DEFAULT ARRAY['Active', 'Buyable'],
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, code)
);

-- 4. Master Products (Universal SKU Key)
CREATE TABLE IF NOT EXISTS products (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  description TEXT NOT NULL,
  brand_name TEXT NOT NULL DEFAULT 'Unassigned',
  category_name TEXT NOT NULL DEFAULT 'Uncategorized',
  status TEXT NOT NULL DEFAULT 'Active',
  current_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  rrp_inc_vat NUMERIC(12,2) NOT NULL DEFAULT 0,
  pack_size INTEGER NOT NULL DEFAULT 1,
  barcode TEXT,
  is_bundle BOOLEAN NOT NULL DEFAULT FALSE,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, sku)
);

-- 5. Cost History (Effective-dated cost tracking per SKU)
CREATE TABLE IF NOT EXISTS cost_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  sku TEXT NOT NULL,
  cost NUMERIC(12,2) NOT NULL CHECK (cost >= 0),
  effective_date DATE NOT NULL,
  source_upload_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, sku) REFERENCES products(business_id, sku) ON DELETE CASCADE,
  UNIQUE (business_id, sku, effective_date)
);

-- 6. Inventory Snapshots (Master SOH & Location/DC snapshots keyed by SKU)
CREATE TABLE IF NOT EXISTS inventory_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  sku TEXT NOT NULL,
  warehouse TEXT NOT NULL,
  location TEXT NOT NULL,
  location_type TEXT NOT NULL DEFAULT 'channel-DC',
  stock_on_hand INTEGER NOT NULL DEFAULT 0,
  reserved_stock INTEGER NOT NULL DEFAULT 0,
  inbound_stock INTEGER NOT NULL DEFAULT 0,
  snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, sku) REFERENCES products(business_id, sku) ON DELETE CASCADE,
  UNIQUE (business_id, sku, warehouse, location, snapshot_date)
);

-- 7. Sales Transactions (All marketplaces normalized using universal SKU)
CREATE TABLE IF NOT EXISTS sales_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  order_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  marketplace_id UUID NOT NULL REFERENCES marketplaces(id) ON DELETE RESTRICT,
  sku TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty <> 0),
  gross_sales NUMERIC(12,2) NOT NULL,
  fees JSONB NOT NULL DEFAULT '{}'::jsonb,
  net_sales NUMERIC(12,2) NOT NULL,
  sale_status TEXT NOT NULL DEFAULT 'Delivered',
  promo_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, sku) REFERENCES products(business_id, sku) ON DELETE RESTRICT,
  UNIQUE (business_id, order_id, sku, marketplace_id)
);

-- 8. Returns
CREATE TABLE IF NOT EXISTS returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  rrn TEXT NOT NULL,
  sku TEXT NOT NULL,
  marketplace_id UUID NOT NULL REFERENCES marketplaces(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  value NUMERIC(12,2) NOT NULL DEFAULT 0,
  return_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Accepted',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, sku) REFERENCES products(business_id, sku) ON DELETE RESTRICT,
  UNIQUE (business_id, rrn)
);

-- 9. Replenishment Rules (Per business / SKU / warehouse)
CREATE TABLE IF NOT EXISTS replenishment_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  sku TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT 'ALL',
  sales_window_days INTEGER NOT NULL DEFAULT 30,
  lead_time_days INTEGER NOT NULL DEFAULT 7,
  safety_stock_days INTEGER NOT NULL DEFAULT 5,
  target_cover_days INTEGER NOT NULL DEFAULT 30,
  reorder_trigger_days INTEGER NOT NULL DEFAULT 30,
  hard_cover_cap_days INTEGER NOT NULL DEFAULT 35,
  qty_limit INTEGER,
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  block_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, sku) REFERENCES products(business_id, sku) ON DELETE CASCADE,
  UNIQUE (business_id, sku, location)
);

-- 10. Replenishment Recommendations (Database-computed outputs + explanation)
CREATE TABLE IF NOT EXISTS replenishment_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL,
  sku TEXT NOT NULL,
  current_stock INTEGER NOT NULL,
  average_daily_sales NUMERIC(10,3) NOT NULL,
  days_cover NUMERIC(10,2),
  weeks_cover NUMERIC(10,2),
  lead_time_demand NUMERIC(10,2) NOT NULL,
  safety_stock NUMERIC(10,2) NOT NULL,
  reorder_point NUMERIC(10,2) NOT NULL,
  suggested_order_quantity INTEGER NOT NULL,
  suggested_order_value NUMERIC(14,2) NOT NULL,
  urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'Urgent', 'Medium', 'Healthy')),
  explanation JSONB NOT NULL DEFAULT '{}'::jsonb,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, sku) REFERENCES products(business_id, sku) ON DELETE CASCADE,
  UNIQUE (business_id, sku)
);

-- 11. Budgets
CREATE TABLE IF NOT EXISTS budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES marketplaces(id) ON DELETE CASCADE,
  owner_or_unit TEXT NOT NULL,
  fiscal_year INTEGER NOT NULL,
  quarter TEXT NOT NULL CHECK (quarter IN ('Q1', 'Q2', 'Q3', 'Q4')),
  target_revenue NUMERIC(14,2) NOT NULL,
  target_profit NUMERIC(14,2) NOT NULL,
  gp_pct NUMERIC(6,2) NOT NULL,
  UNIQUE (business_id, marketplace_id, owner_or_unit, fiscal_year, quarter)
);

-- 12. Uploads
CREATE TABLE IF NOT EXISTS uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES users(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('SOH', 'SALES', 'COST', 'RETURNS')),
  marketplace_code TEXT,
  filename TEXT NOT NULL,
  rows_read INTEGER NOT NULL DEFAULT 0,
  rows_imported INTEGER NOT NULL DEFAULT 0,
  rows_rejected INTEGER NOT NULL DEFAULT 0,
  error_report JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Alerts
CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  sku TEXT,
  severity TEXT NOT NULL CHECK (severity IN ('Critical', 'Warning', 'Info')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  actor_role saas_role NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Phase 8 Calculation Registry (0% Variance Reconciliation)
CREATE TABLE IF NOT EXISTS calculation_registry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  metric_name TEXT NOT NULL,
  workbook_sheet_source TEXT NOT NULL,
  business_rule TEXT NOT NULL,
  sql_version TEXT NOT NULL,
  application_result NUMERIC(18,4) NOT NULL DEFAULT 0,
  workbook_result NUMERIC(18,4) NOT NULL DEFAULT 0,
  variance_pct NUMERIC(8,4) GENERATED ALWAYS AS (
    CASE WHEN workbook_result = 0 THEN 0
         ELSE ROUND(ABS((application_result - workbook_result) / workbook_result) * 100, 4)
    END
  ) STORED,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, metric_name)
);

-- 16. Phase 10 AI Insights Readiness Table
CREATE TABLE IF NOT EXISTS ai_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  insight_type TEXT NOT NULL CHECK (insight_type IN (
    'stockout_prediction',
    'demand_forecast',
    'inventory_optimization',
    'suggested_po',
    'sales_anomaly',
    'profitability_insight',
    'automated_alert'
  )),
  sku TEXT,
  confidence NUMERIC(5,2) NOT NULL DEFAULT 0.85,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for high-volume 200k+ row query performance
CREATE INDEX IF NOT EXISTS idx_sales_tx_biz_date_sku ON sales_transactions (business_id, order_date DESC, sku);
CREATE INDEX IF NOT EXISTS idx_inventory_biz_sku ON inventory_snapshots (business_id, sku);
CREATE INDEX IF NOT EXISTS idx_returns_biz_sku_date ON returns (business_id, sku, return_date DESC);
CREATE INDEX IF NOT EXISTS idx_cost_history_biz_sku_date ON cost_history (business_id, sku, effective_date DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_biz_ack ON alerts (business_id, acknowledged, created_at DESC);

-- Phase 9 Row-Level Security (RLS) Helpers & Isolation Policies
CREATE OR REPLACE FUNCTION current_app_user_role()
RETURNS saas_role
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT COALESCE((SELECT role FROM users WHERE id = auth.uid()), 'Read Only'::saas_role);
$$;

CREATE OR REPLACE FUNCTION current_app_business_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT business_id FROM users WHERE id = auth.uid();
$$;

-- Enable RLS across all tenant-scoped tables
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE cost_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE replenishment_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE replenishment_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE calculation_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_insights ENABLE ROW LEVEL SECURITY;

-- Policy helper: Platform Owner sees all; other roles strictly isolated to their business_id
CREATE POLICY businesses_tenant_isolation ON businesses
  FOR SELECT USING (
    current_app_user_role() = 'Platform Owner' OR id = current_app_business_id()
  );

CREATE POLICY businesses_platform_owner_manage ON businesses
  FOR ALL USING (current_app_user_role() = 'Platform Owner')
  WITH CHECK (current_app_user_role() = 'Platform Owner');

-- Macro-style explicit tenant policies for core tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'marketplaces', 'products', 'cost_history', 'inventory_snapshots',
    'sales_transactions', 'returns', 'replenishment_rules',
    'replenishment_recommendations', 'budgets', 'uploads', 'alerts',
    'audit_logs', 'calculation_registry', 'ai_insights'
  ]
  LOOP
    EXECUTE format(
      'CREATE POLICY %I_read_policy ON %I FOR SELECT USING (current_app_user_role() = ''Platform Owner'' OR business_id = current_app_business_id());',
      tbl || '_read', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I_write_policy ON %I FOR ALL USING (current_app_user_role() IN (''Platform Owner'', ''Business Owner'', ''Manager'', ''User'') AND (current_app_user_role() = ''Platform Owner'' OR business_id = current_app_business_id())) WITH CHECK (current_app_user_role() IN (''Platform Owner'', ''Business Owner'', ''Manager'', ''User'') AND (current_app_user_role() = ''Platform Owner'' OR business_id = current_app_business_id()));',
      tbl || '_write', tbl
    );
  END LOOP;
END $$;
