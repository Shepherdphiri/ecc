-- Phase 5 & Phase 6: Database-Driven Calculation Views & Replenishment SQL Engine
-- Replaces workbook formulas with SQL Views and PostgreSQL Functions.

-- 1. Sales Metrics View (Sales Today, Sales MTD, Sales YTD, Units Sold, Velocity, Marketplace Contribution)
CREATE OR REPLACE VIEW v_sales_metrics AS
WITH latest_tx AS (
  SELECT
    st.business_id,
    st.sku,
    st.marketplace_id,
    m.name AS marketplace_name,
    st.order_date,
    st.qty,
    st.gross_sales,
    st.net_sales,
    st.sale_status,
    b.fiscal_year_start_month
  FROM sales_transactions st
  JOIN marketplaces m ON m.id = st.marketplace_id
  JOIN businesses b ON b.id = st.business_id
  WHERE LOWER(st.sale_status) NOT IN ('cancelled', 'returned', 'refunded')
),
biz_totals AS (
  SELECT business_id, SUM(gross_sales) AS total_business_revenue
  FROM latest_tx
  GROUP BY business_id
)
SELECT
  lt.business_id,
  lt.sku,
  lt.marketplace_id,
  lt.marketplace_name,
  COALESCE(SUM(CASE WHEN lt.order_date = CURRENT_DATE THEN lt.gross_sales ELSE 0 END), 0) AS sales_today,
  COALESCE(SUM(CASE WHEN DATE_TRUNC('month', lt.order_date) = DATE_TRUNC('month', CURRENT_DATE) THEN lt.gross_sales ELSE 0 END), 0) AS sales_mtd,
  COALESCE(SUM(CASE WHEN lt.order_date >= DATE_TRUNC('year', CURRENT_DATE) THEN lt.gross_sales ELSE 0 END), 0) AS sales_ytd,
  COALESCE(SUM(lt.qty), 0) AS units_sold,
  COALESCE(SUM(CASE WHEN lt.order_date >= CURRENT_DATE - INTERVAL '30 days' THEN lt.qty ELSE 0 END), 0)::NUMERIC / 30.0 AS sales_velocity_30d,
  CASE
    WHEN COALESCE(bt.total_business_revenue, 0) = 0 THEN 0
    ELSE ROUND((SUM(lt.gross_sales) / bt.total_business_revenue) * 100, 2)
  END AS marketplace_contribution_pct
FROM latest_tx lt
LEFT JOIN biz_totals bt ON bt.business_id = lt.business_id
GROUP BY lt.business_id, lt.sku, lt.marketplace_id, lt.marketplace_name, bt.total_business_revenue;

-- 2. Inventory Metrics View (Current Stock, Available Stock, Reserved Stock, Stock Value, Days Cover, Weeks Cover)
CREATE OR REPLACE VIEW v_inventory_metrics AS
WITH latest_snap AS (
  SELECT DISTINCT ON (business_id, sku, warehouse, location)
    business_id,
    sku,
    warehouse,
    location,
    stock_on_hand,
    reserved_stock,
    inbound_stock,
    snapshot_date
  FROM inventory_snapshots
  ORDER BY business_id, sku, warehouse, location, snapshot_date DESC
),
sku_stock AS (
  SELECT
    business_id,
    sku,
    SUM(stock_on_hand) AS current_stock,
    SUM(reserved_stock) AS reserved_stock,
    SUM(GREATEST(0, stock_on_hand - reserved_stock)) AS available_stock,
    SUM(inbound_stock) AS inbound_stock
  FROM latest_snap
  GROUP BY business_id, sku
),
sku_velocity AS (
  SELECT
    business_id,
    sku,
    COALESCE(SUM(qty), 0)::NUMERIC / 30.0 AS avg_daily_sales
  FROM sales_transactions
  WHERE order_date >= CURRENT_DATE - INTERVAL '30 days'
    AND LOWER(sale_status) NOT IN ('cancelled', 'returned', 'refunded')
  GROUP BY business_id, sku
)
SELECT
  p.business_id,
  p.sku,
  p.description,
  COALESCE(ss.current_stock, 0) AS current_stock,
  COALESCE(ss.available_stock, 0) AS available_stock,
  COALESCE(ss.reserved_stock, 0) AS reserved_stock,
  COALESCE(ss.inbound_stock, 0) AS inbound_stock,
  ROUND(GREATEST(0, COALESCE(ss.current_stock, 0)) * p.current_cost, 2) AS stock_value,
  ROUND(COALESCE(sv.avg_daily_sales, 0), 3) AS average_daily_sales,
  CASE
    WHEN COALESCE(sv.avg_daily_sales, 0) <= 0 THEN NULL
    ELSE ROUND((COALESCE(ss.available_stock, 0) + COALESCE(ss.inbound_stock, 0)) / sv.avg_daily_sales, 1)
  END AS days_cover,
  CASE
    WHEN COALESCE(sv.avg_daily_sales, 0) <= 0 THEN NULL
    ELSE ROUND(((COALESCE(ss.available_stock, 0) + COALESCE(ss.inbound_stock, 0)) / sv.avg_daily_sales) / 7.0, 1)
  END AS weeks_cover
FROM products p
LEFT JOIN sku_stock ss ON ss.business_id = p.business_id AND ss.sku = p.sku
LEFT JOIN sku_velocity sv ON sv.business_id = p.business_id AND sv.sku = p.sku;

-- 3. Financial Metrics View (Revenue, Cost, Gross Profit, Gross Margin, Contribution %)
CREATE OR REPLACE VIEW v_financial_metrics AS
WITH sku_rev AS (
  SELECT
    st.business_id,
    st.sku,
    SUM(st.gross_sales / (1 + b.vat_rate)) AS revenue_ex_vat,
    SUM(st.qty) AS total_units
  FROM sales_transactions st
  JOIN businesses b ON b.id = st.business_id
  WHERE LOWER(st.sale_status) NOT IN ('cancelled', 'returned', 'refunded')
  GROUP BY st.business_id, st.sku
),
biz_rev AS (
  SELECT business_id, SUM(revenue_ex_vat) AS total_biz_rev
  FROM sku_rev
  GROUP BY business_id
)
SELECT
  p.business_id,
  p.sku,
  p.description,
  ROUND(COALESCE(sr.revenue_ex_vat, 0), 2) AS revenue,
  ROUND(COALESCE(sr.total_units, 0) * p.current_cost, 2) AS cost,
  ROUND(COALESCE(sr.revenue_ex_vat, 0) - (COALESCE(sr.total_units, 0) * p.current_cost), 2) AS gross_profit,
  CASE
    WHEN COALESCE(sr.revenue_ex_vat, 0) = 0 THEN 0
    ELSE ROUND(((sr.revenue_ex_vat - (sr.total_units * p.current_cost)) / sr.revenue_ex_vat) * 100, 2)
  END AS gross_margin_pct,
  CASE
    WHEN COALESCE(br.total_biz_rev, 0) = 0 THEN 0
    ELSE ROUND((COALESCE(sr.revenue_ex_vat, 0) / br.total_biz_rev) * 100, 2)
  END AS contribution_pct
FROM products p
LEFT JOIN sku_rev sr ON sr.business_id = p.business_id AND sr.sku = p.sku
LEFT JOIN biz_rev br ON br.business_id = p.business_id;

-- 4. Returns Metrics View (Return Rate, Return Value, Top Returned SKUs, Return Trends)
CREATE OR REPLACE VIEW v_returns_metrics AS
WITH ret_agg AS (
  SELECT
    r.business_id,
    r.sku,
    r.marketplace_id,
    SUM(r.quantity) AS returned_units,
    SUM(r.value) AS return_value
  FROM returns r
  GROUP BY r.business_id, r.sku, r.marketplace_id
),
sold_agg AS (
  SELECT
    st.business_id,
    st.sku,
    st.marketplace_id,
    SUM(st.qty) AS sold_units
  FROM sales_transactions st
  GROUP BY st.business_id, st.sku, st.marketplace_id
)
SELECT
  ra.business_id,
  ra.sku,
  p.description,
  m.name AS marketplace_name,
  ra.returned_units,
  ROUND(ra.return_value, 2) AS return_value,
  COALESCE(sa.sold_units, 0) AS sold_units,
  CASE
    WHEN COALESCE(sa.sold_units, 0) = 0 THEN 0
    ELSE ROUND((ra.returned_units::NUMERIC / sa.sold_units) * 100, 2)
  END AS return_rate_pct
FROM ret_agg ra
JOIN products p ON p.business_id = ra.business_id AND p.sku = ra.sku
JOIN marketplaces m ON m.id = ra.marketplace_id
LEFT JOIN sold_agg sa
  ON sa.business_id = ra.business_id
 AND sa.sku = ra.sku
 AND sa.marketplace_id = ra.marketplace_id;

-- 5. Phase 6 Replenishment Calculation Function (Transparent Explainability)
CREATE OR REPLACE FUNCTION fn_calculate_replenishment(p_business_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_rows_updated INTEGER := 0;
BEGIN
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
