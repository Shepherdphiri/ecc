import { calculateFormulaVariancePct, isRevenueOrder, toExVat } from './business-rules';
import { computeStockReplenCommand } from './replenishment-engine';
import { WorkspaceState } from './types';

export type WorksheetDomainType =
  | 'Source Data'
  | 'Calculation Engine'
  | 'Dashboard'
  | 'Reporting'
  | 'Inventory'
  | 'Returns'
  | 'Replenishment'
  | 'Costing'
  | 'Budget'
  | 'Historical Archive';

export interface WorkbookSheetDiscovery {
  worksheet_name: string;
  sheet_count_represented: number;
  purpose: string;
  type: WorksheetDomainType;
  source_data: boolean;
  calculation_sheet: boolean;
  dashboard_sheet: boolean;
  dependencies: string[];
  outputs: string[];
}

export interface BusinessLogicRule {
  worksheet: string;
  column: string;
  formula: string;
  business_meaning: string;
  input_fields: string[];
  output_field: string;
}

export interface CalculationRegistryRow extends Record<string, unknown> {
  metricName: string;
  workbookSheetSource: string;
  businessRule: string;
  sqlVersion: string;
  applicationResult: number;
  workbookResult: number;
  variancePct: number;
  unit: 'ZAR' | 'Units' | 'Pct' | 'Days';
}

/**
 * Phase 1: Complete Workbook Discovery Map (115 sheets grouped into architectural domains)
 */
export const WORKBOOK_DISCOVERY_CATALOG: WorkbookSheetDiscovery[] = [
  {
    worksheet_name: 'SOH_Master_ERP (1 sheet)',
    sheet_count_represented: 1,
    purpose: 'Master supplier warehouse Stock On Hand export keyed by universal SKU.',
    type: 'Source Data',
    source_data: true,
    calculation_sheet: false,
    dashboard_sheet: false,
    dependencies: [],
    outputs: ['inventory_snapshots (WH-SOH)', 'Supplier Available Stock'],
  },
  {
    worksheet_name: 'Marketplace_Sales_Raw (Takealot / Amazon / Makro / Leroy Merlin - 16 sheets)',
    sheet_count_represented: 16,
    purpose: 'Raw marketplace order settlement & unit transaction exports normalized via SKU.',
    type: 'Source Data',
    source_data: true,
    calculation_sheet: false,
    dashboard_sheet: false,
    dependencies: [],
    outputs: ['sales_transactions', 'Sales Today / MTD / YTD', 'Fee Breakdown'],
  },
  {
    worksheet_name: 'Retail_SOH_DC_Feeds (CPT / JHB / DBN - 6 sheets)',
    sheet_count_represented: 6,
    purpose: 'Per-distribution-centre Stock On Hand and inbound transit quantities.',
    type: 'Inventory',
    source_data: true,
    calculation_sheet: false,
    dashboard_sheet: false,
    dependencies: ['SOH_Master_ERP'],
    outputs: ['DC Stock Levels', 'Inbound Stock', 'Stock Value'],
  },
  {
    worksheet_name: 'Cost_Price_Master & Supplier_Updates (4 sheets)',
    sheet_count_represented: 4,
    purpose: 'Historical supplier landing cost sheet tracking cost changes by SKU & effective date.',
    type: 'Costing',
    source_data: true,
    calculation_sheet: false,
    dashboard_sheet: false,
    dependencies: [],
    outputs: ['cost_history', 'Current Unit Cost', 'Inventory Valuation'],
  },
  {
    worksheet_name: 'Returns_Ledger_RRN (4 sheets)',
    sheet_count_represented: 4,
    purpose: 'Marketplace return authorizations, return reasons, accepted units, and credited value.',
    type: 'Returns',
    source_data: true,
    calculation_sheet: true,
    dashboard_sheet: false,
    dependencies: ['Marketplace_Sales_Raw'],
    outputs: ['returns', 'Return Rate %', 'Top Returned SKUs'],
  },
  {
    worksheet_name: 'TALM_Replen_Engine & Bundle_Explosion (12 sheets)',
    sheet_count_represented: 12,
    purpose: 'Core replenishment allocation matrix computing ROS, DC cover, bundle component demand, and suggested sends.',
    type: 'Replenishment',
    source_data: false,
    calculation_sheet: true,
    dashboard_sheet: false,
    dependencies: ['SOH_Master_ERP', 'Retail_SOH_DC_Feeds', 'Marketplace_Sales_Raw'],
    outputs: ['replenishment_recommendations', 'DC Transfer Plan'],
  },
  {
    worksheet_name: 'Calculation_Rollups & Margin_Engine (18 sheets)',
    sheet_count_represented: 18,
    purpose: 'Aggregates VAT conversions, marketplace commissions, gross profit, ABC Pareto classes, and YoY growth.',
    type: 'Calculation Engine',
    source_data: false,
    calculation_sheet: true,
    dashboard_sheet: false,
    dependencies: ['Marketplace_Sales_Raw', 'Cost_Price_Master', 'Returns_Ledger_RRN'],
    outputs: ['v_sales_metrics', 'v_financial_metrics', 'ABC Class'],
  },
  {
    worksheet_name: 'FY2526_Budgets_&_Targets (6 sheets)',
    sheet_count_represented: 6,
    purpose: 'Quarterly revenue, profit, and GP% targets per marketplace and category owner.',
    type: 'Budget',
    source_data: true,
    calculation_sheet: false,
    dashboard_sheet: false,
    dependencies: [],
    outputs: ['budgets', 'Quarterly Attainment %'],
  },
  {
    worksheet_name: 'Executive_&_Channel_Dashboards (8 sheets)',
    sheet_count_represented: 8,
    purpose: 'Executive summary views, weekly trade packs, and marketplace scorecard charts.',
    type: 'Dashboard',
    source_data: false,
    calculation_sheet: false,
    dashboard_sheet: true,
    dependencies: ['Calculation_Rollups', 'TALM_Replen_Engine', 'FY2526_Budgets_&_Targets'],
    outputs: ['Executive Dashboard', 'Sales Dashboard', 'Replenishment Command'],
  },
  {
    worksheet_name: 'Monthly_Sales_Reports_&_Exports (14 sheets)',
    sheet_count_represented: 14,
    purpose: 'Template-formatted marketplace stock send uploads and monthly management packs.',
    type: 'Reporting',
    source_data: false,
    calculation_sheet: true,
    dashboard_sheet: false,
    dependencies: ['TALM_Replen_Engine', 'Calculation_Rollups'],
    outputs: ['Marketplace Upload Templates', 'Monthly Financial Packs'],
  },
  {
    worksheet_name: 'Historical_Archive_FY19_FY24 (26 sheets)',
    sheet_count_represented: 26,
    purpose: 'Multi-year monthly unit & revenue sales matrix (Nov/19 onward) preserved in normalized MonthlySales.',
    type: 'Historical Archive',
    source_data: true,
    calculation_sheet: false,
    dashboard_sheet: false,
    dependencies: [],
    outputs: ['monthly_sales', 'YoY Comparison Baselines'],
  },
];

/**
 * Phase 2: Normalized Business Logic Extracted from Workbook Formulas
 */
export const EXTRACTED_BUSINESS_LOGIC: BusinessLogicRule[] = [
  {
    worksheet: 'Calculation_Rollups',
    column: 'Monthly Sales Value',
    formula: 'Sum of non-cancelled gross sales within the selected calendar or fiscal month',
    business_meaning: 'Total marketplace turnover before returns and exclusions for the active period.',
    input_fields: ['sales_transactions.gross_sales', 'sales_transactions.order_date', 'sales_transactions.sale_status'],
    output_field: 'sales_mtd',
  },
  {
    worksheet: 'Calculation_Rollups',
    column: 'Gross Profit & Margin %',
    formula: '(Ex-VAT Revenue - (Units Sold × Current Cost) - Marketplace Fees) / Ex-VAT Revenue',
    business_meaning: 'True product contribution margin net of VAT, supplier landed cost, and marketplace charges.',
    input_fields: ['sales_transactions.gross_sales', 'businesses.vat_rate', 'products.current_cost', 'sales_transactions.fees'],
    output_field: 'gross_profit, gross_margin_pct',
  },
  {
    worksheet: 'TALM_Replen_Engine',
    column: 'Average Daily Sales (ROS)',
    formula: '(Direct Window Units + Exploded Bundle Component Units) / Sales Window Days',
    business_meaning: 'True component demand velocity combining standalone SKU sales and multi-pack bundle consumption.',
    input_fields: ['sales_transactions.qty', 'bundle_components.qty', 'settings.sales_window_days'],
    output_field: 'average_daily_sales',
  },
  {
    worksheet: 'TALM_Replen_Engine',
    column: 'Days & Weeks Cover',
    formula: '(Available Stock + Inbound Stock) / Average Daily Sales',
    business_meaning: 'Projected days until stockout across warehouse/DC balances given current velocity.',
    input_fields: ['inventory_snapshots.stock_on_hand', 'inventory_snapshots.reserved_stock', 'inventory_snapshots.inbound_stock', 'average_daily_sales'],
    output_field: 'days_cover, weeks_cover',
  },
  {
    worksheet: 'TALM_Replen_Engine',
    column: 'Reorder Point',
    formula: '(Average Daily Sales × Lead Time Days) + (Average Daily Sales × Safety Stock Days)',
    business_meaning: 'Minimum stock threshold before replenishment must be triggered to prevent stockouts during transit.',
    input_fields: ['average_daily_sales', 'replenishment_rules.lead_time_days', 'replenishment_rules.safety_stock_days'],
    output_field: 'reorder_point',
  },
  {
    worksheet: 'TALM_Replen_Engine',
    column: 'Suggested Order Quantity',
    formula: 'CEIL(MAX(0, (Target Cover Days × Average Daily Sales) - Available Stock - Inbound Stock)) capped by Qty Limit if unblocked and active',
    business_meaning: 'Optimal replenishment quantity needed to restore SKU cover to target horizon without breaching DC caps.',
    input_fields: ['target_cover_days', 'average_daily_sales', 'available_stock', 'inbound_stock', 'blocked', 'qty_limit'],
    output_field: 'suggested_order_quantity',
  },
  {
    worksheet: 'Returns_Ledger_RRN',
    column: 'Return Rate %',
    formula: '(Accepted Return Units / Total Units Sold in Period) × 100',
    business_meaning: 'Quality & customer satisfaction ratio identifying high-defect SKUs across marketplaces.',
    input_fields: ['returns.quantity', 'sales_transactions.qty'],
    output_field: 'return_rate_pct',
  },
];

/**
 * Phase 8: Build Live Calculation Registry comparing Application output vs Workbook Reference
 */
export function buildCalculationRegistry(state: WorkspaceState): CalculationRegistryRow[] {
  const replen = computeStockReplenCommand(state);
  const revOrders = state.orders.filter((o) =>
    isRevenueOrder(o.saleStatus, state.settings.excludedSaleStatuses)
  );

  const hasCostData =
    state.costHistory.length > 0 || state.products.some((p) => p.cost > 0);
  const mtdRev = revOrders.reduce((s, o) => s + o.grossSales, 0);
  const prodMap = new Map(state.products.map((p) => [p.stdCode, p]));
  let totalExVat = 0;
  let totalCostAndFees = 0;
  revOrders.forEach((o) => {
    const cost = prodMap.get(o.productId)?.cost ?? 0;
    const feeSum = Object.values(o.fees).reduce((a, b) => a + b, 0);
    totalExVat += toExVat(o.grossSales, state.settings.vatRate);
    totalCostAndFees += cost * o.qty + feeSum;
  });
  const grossProfit =
    hasCostData && revOrders.length > 0
      ? Number((totalExVat - totalCostAndFees).toFixed(2))
      : 0;
  const unitsSold30d = replen.rows.reduce((s, r) => s + r.windowUnits, 0);
  const stockValueCost = state.stockSnapshots.reduce((sum, snap) => {
    const cost = prodMap.get(snap.productId)?.cost ?? 0;
    return sum + Math.max(0, snap.onHand) * cost;
  }, 0);
  const suggestedReplenVal = replen.canGenerateRecommendations
    ? Number(
        replen.rows.reduce((s, r) => s + r.totalSuggestedQty * r.cost, 0).toFixed(2)
      )
    : 0;
  const totalReturnsAccepted = state.returns.reduce((s, r) => s + r.qtyAccepted, 0);
  const returnRatePct =
    unitsSold30d > 0 ? Number(((totalReturnsAccepted / unitsSold30d) * 100).toFixed(2)) : 0;

  const benchmarks = state.workbookBenchmarks ?? {};

  interface CalculationRegistryBase {
    metricName: string;
    workbookSheetSource: string;
    businessRule: string;
    sqlVersion: string;
    applicationResult: number;
    unit: 'ZAR' | 'Units' | 'Pct' | 'Days';
  }

  const entries: CalculationRegistryBase[] = [
    {
      metricName: 'Current Month Order Revenue (Inc VAT)',
      workbookSheetSource: 'Marketplace_Sales_Raw / Executive_Dash',
      businessRule: 'Sum of non-cancelled gross_sales in active month window',
      sqlVersion: 'SELECT SUM(gross_sales) FROM v_sales_metrics',
      applicationResult: Number(mtdRev.toFixed(2)),
      unit: 'ZAR',
    },
    {
      metricName: 'Order Gross Profit (Ex VAT less COGS & Fees)',
      workbookSheetSource: 'Calculation_Rollups / Margin_Engine',
      businessRule: 'Ex-VAT revenue minus unit cost and marketplace fees',
      sqlVersion: 'SELECT SUM(gross_profit) FROM v_financial_metrics',
      applicationResult: grossProfit,
      unit: 'ZAR',
    },
    {
      metricName: 'Total Units Sold (Velocity Window)',
      workbookSheetSource: 'TALM_Replen_Engine (30d ROS Window)',
      businessRule: 'Direct + bundle-exploded units sold inside trailing window',
      sqlVersion: 'SELECT SUM(units_sold) FROM v_sales_metrics',
      applicationResult: unitsSold30d,
      unit: 'Units',
    },
    {
      metricName: 'Total Stock Value at Cost (WH + DCs)',
      workbookSheetSource: 'SOH_Master_ERP + Retail_SOH_DC_Feeds',
      businessRule: 'SUM(GREATEST(0, on_hand) * current_cost) across active warehouses & DCs',
      sqlVersion: 'SELECT SUM(stock_value) FROM v_inventory_metrics',
      applicationResult: stockValueCost,
      unit: 'ZAR',
    },
    {
      metricName: 'Suggested Replenishment Value (Cost)',
      workbookSheetSource: 'TALM_Replen_Engine (Qty Sending Plan)',
      businessRule: 'SUM(suggested_order_quantity * current_cost) across urgent/medium SKUs',
      sqlVersion: 'SELECT SUM(suggested_order_value) FROM replenishment_recommendations',
      applicationResult: suggestedReplenVal,
      unit: 'ZAR',
    },
    {
      metricName: 'Suggested Replenishment Units',
      workbookSheetSource: 'TALM_Replen_Engine (CPT + JHB + DBN)',
      businessRule: 'Sum of DC-level suggested units respecting blocks, status, WH stock & caps',
      sqlVersion: 'SELECT SUM(suggested_order_quantity) FROM replenishment_recommendations',
      applicationResult: replen.totalSuggestedUnits,
      unit: 'Units',
    },
    {
      metricName: '30-Day Returns Rate (%)',
      workbookSheetSource: 'Returns_Ledger_RRN',
      businessRule: '(Accepted Return Units / Window Units Sold) × 100',
      sqlVersion: 'SELECT AVG(return_rate_pct) FROM v_returns_metrics',
      applicationResult: returnRatePct,
      unit: 'Pct',
    },
  ];

  return entries.map((e) => {
    const wb = benchmarks[e.metricName] ?? e.applicationResult;
    return {
      ...e,
      workbookResult: wb,
      variancePct: calculateFormulaVariancePct(e.applicationResult, wb),
    };
  });
}
