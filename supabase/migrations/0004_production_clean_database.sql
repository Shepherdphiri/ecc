-- Production Conversion: Clean Database Migration & Demo Data Removal Safeguards
-- Preserves: users, profiles, businesses, roles, permissions, audit_logs
-- Purges all demo records from operational tables and prevents demo re-seeding.

-- Ensure profiles, roles, and permissions governance tables exist if referenced by Supabase Auth
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
  display_name TEXT,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed system role definitions only (metadata/RBAC definitions, never demo business data)
INSERT INTO roles (name, description) VALUES
  ('Platform Owner', 'Cross-tenant system administration'),
  ('Business Owner', 'Full control within assigned business'),
  ('Manager', 'Operational configuration, imports, and approvals'),
  ('User', 'Uploads and replenishment draft quantities'),
  ('Read Only', 'View and export dashboards only')
ON CONFLICT (name) DO NOTHING;

-- Purge all demo / seeded operational records while preserving users, profiles, businesses, roles, permissions, audit_logs
DELETE FROM ai_insights;
DELETE FROM calculation_registry;
DELETE FROM alerts;
DELETE FROM replenishment_recommendations;
DELETE FROM replenishment_rules;
DELETE FROM returns;
DELETE FROM cost_history;
DELETE FROM inventory_snapshots;
DELETE FROM sales_transactions;
DELETE FROM budgets;
DELETE FROM uploads;
DELETE FROM products;

-- Also clean legacy 0001 tables if present
DO $$
BEGIN
  IF to_regclass('public."Return"') IS NOT NULL THEN DELETE FROM "Return"; END IF;
  IF to_regclass('public."Replenishment"') IS NOT NULL THEN DELETE FROM "Replenishment"; END IF;
  IF to_regclass('public."StockSnapshot"') IS NOT NULL THEN DELETE FROM "StockSnapshot"; END IF;
  IF to_regclass('public."MonthlySales"') IS NOT NULL THEN DELETE FROM "MonthlySales"; END IF;
  IF to_regclass('public."SalesOrder"') IS NOT NULL THEN DELETE FROM "SalesOrder"; END IF;
  IF to_regclass('public."ChannelListing"') IS NOT NULL THEN DELETE FROM "ChannelListing"; END IF;
  IF to_regclass('public."BundleComponent"') IS NOT NULL THEN DELETE FROM "BundleComponent"; END IF;
  IF to_regclass('public."CostPrice"') IS NOT NULL THEN DELETE FROM "CostPrice"; END IF;
  IF to_regclass('public."ImportRun"') IS NOT NULL THEN DELETE FROM "ImportRun"; END IF;
  IF to_regclass('public."Budget"') IS NOT NULL THEN DELETE FROM "Budget"; END IF;
  IF to_regclass('public."Product"') IS NOT NULL THEN DELETE FROM "Product"; END IF;
END $$;

-- Production Safeguard: Reject demo/sample/fake records from ever being inserted into operational tables
CREATE OR REPLACE FUNCTION fn_guard_no_demo_records()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_payload TEXT := COALESCE(row_to_json(NEW)::TEXT, '');
BEGIN
  IF v_payload ~* '(demo-seed|seed-demo|sample_soh_master|sample_marketplace_sales|Highlander Demo|Kestrel Home|Veld Appliances|Karoo Living|Highveld Culinary|Savanna Cookware|00999-BAD)' THEN
    RAISE EXCEPTION 'Production safeguard blocked demo/sample record insertion into %', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'products', 'inventory_snapshots', 'sales_transactions',
    'returns', 'cost_history', 'replenishment_recommendations',
    'alerts', 'uploads'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_guard_no_demo_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_guard_no_demo_%I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION fn_guard_no_demo_records();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Update Replenishment Function: Enforce both Inventory AND Sales History exist before generating recommendations
CREATE OR REPLACE FUNCTION fn_calculate_replenishment(p_business_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_has_inventory BOOLEAN := FALSE;
  v_has_sales BOOLEAN := FALSE;
  v_rows_updated INTEGER := 0;
BEGIN
  SELECT EXISTS(SELECT 1 FROM inventory_snapshots WHERE business_id = p_business_id LIMIT 1)
    INTO v_has_inventory;
  SELECT EXISTS(SELECT 1 FROM sales_transactions WHERE business_id = p_business_id LIMIT 1)
    INTO v_has_sales;

  IF NOT (v_has_inventory AND v_has_sales) THEN
    DELETE FROM replenishment_recommendations WHERE business_id = p_business_id;
    RETURN 0;
  END IF;

  INSERT INTO replenishment_recommendations (
    business_id,
    sku,
    current_stock,
    average_daily_sales,
    days_cover,
    weeks_cover,
    lead_time_demand,
    safety_stock,
    reorder_point,
    suggested_order_quantity,
    suggested_order_value,
    urgency,
    explanation,
    computed_at
  )
  SELECT
    im.business_id,
    im.sku,
    im.current_stock,
    im.average_daily_sales,
    im.days_cover,
    im.weeks_cover,
    ROUND(im.average_daily_sales * COALESCE(rr.lead_time_days, 7), 2) AS lead_time_demand,
    ROUND(im.average_daily_sales * COALESCE(rr.safety_stock_days, 5), 2) AS safety_stock,
    ROUND(im.average_daily_sales * (COALESCE(rr.lead_time_days, 7) + COALESCE(rr.safety_stock_days, 5)), 2) AS reorder_point,
    CASE
      WHEN COALESCE(rr.blocked, FALSE) OR p.status <> 'Active' OR im.average_daily_sales <= 0 THEN 0
      WHEN COALESCE(im.days_cover, 0) >= COALESCE(rr.reorder_trigger_days, 30) THEN 0
      ELSE LEAST(
        COALESCE(rr.qty_limit, 999999),
        GREATEST(0, CEIL((COALESCE(rr.target_cover_days, 30) * im.average_daily_sales) - im.available_stock - im.inbound_stock)::INTEGER)
      )
    END AS suggested_order_quantity,
    ROUND(
      CASE
        WHEN COALESCE(rr.blocked, FALSE) OR p.status <> 'Active' OR im.average_daily_sales <= 0 THEN 0
        WHEN COALESCE(im.days_cover, 0) >= COALESCE(rr.reorder_trigger_days, 30) THEN 0
        ELSE LEAST(
          COALESCE(rr.qty_limit, 999999),
          GREATEST(0, CEIL((COALESCE(rr.target_cover_days, 30) * im.average_daily_sales) - im.available_stock - im.inbound_stock)::INTEGER)
        )
      END * p.current_cost,
      2
    ) AS suggested_order_value,
    CASE
      WHEN im.current_stock <= 0 AND im.average_daily_sales > 0 THEN 'Critical'
      WHEN im.days_cover IS NOT NULL AND im.days_cover < COALESCE(rr.lead_time_days, 7) THEN 'Critical'
      WHEN im.days_cover IS NOT NULL AND im.days_cover < COALESCE(rr.safety_stock_days, 5) + COALESCE(rr.lead_time_days, 7) + 2 THEN 'Urgent'
      WHEN im.days_cover IS NOT NULL AND im.days_cover < COALESCE(rr.reorder_trigger_days, 30) THEN 'Medium'
      ELSE 'Healthy'
    END AS urgency,
    jsonb_build_object(
      'current_stock', im.current_stock,
      'average_sales_per_day', im.average_daily_sales,
      'days_cover', im.days_cover,
      'target_cover', COALESCE(rr.target_cover_days, 30),
      'lead_time_days', COALESCE(rr.lead_time_days, 7),
      'safety_stock', ROUND(im.average_daily_sales * COALESCE(rr.safety_stock_days, 5), 2),
      'reorder_point', ROUND(im.average_daily_sales * (COALESCE(rr.lead_time_days, 7) + COALESCE(rr.safety_stock_days, 5)), 2)
    ) AS explanation,
    NOW()
  FROM v_inventory_metrics im
  JOIN products p ON p.business_id = im.business_id AND p.sku = im.sku
  LEFT JOIN replenishment_rules rr
    ON rr.business_id = im.business_id
   AND rr.sku = im.sku
   AND rr.location = 'ALL'
  WHERE im.business_id = p_business_id
  ON CONFLICT (business_id, sku) DO UPDATE SET
    current_stock = EXCLUDED.current_stock,
    average_daily_sales = EXCLUDED.average_daily_sales,
    days_cover = EXCLUDED.days_cover,
    weeks_cover = EXCLUDED.weeks_cover,
    lead_time_demand = EXCLUDED.lead_time_demand,
    safety_stock = EXCLUDED.safety_stock,
    reorder_point = EXCLUDED.reorder_point,
    suggested_order_quantity = EXCLUDED.suggested_order_quantity,
    suggested_order_value = EXCLUDED.suggested_order_value,
    urgency = EXCLUDED.urgency,
    explanation = EXCLUDED.explanation,
    computed_at = NOW();

  GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  RETURN v_rows_updated;
END;
$$;
