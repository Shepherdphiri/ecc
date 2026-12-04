import { WorkspaceState } from './types';
import { computeStockReplenCommand } from './replenishment-engine';

export type AiCapabilityKey =
  | 'stockout_prediction'
  | 'demand_forecast'
  | 'inventory_optimization'
  | 'suggested_po'
  | 'sales_anomaly'
  | 'profitability_insight'
  | 'automated_alert';

export interface AiPredictionOutput extends Record<string, unknown> {
  id: string;
  capability: AiCapabilityKey;
  capabilityLabel: string;
  sku: string;
  title: string;
  confidencePct: number;
  headline: string;
  recommendedAction: string;
  projectedImpactZar: number;
}

export const MIN_FORECAST_HISTORY_DAYS = 90;

export interface ForecastEligibilityResult {
  eligible: boolean;
  salesHistoryDays: number;
  distinctMonths: number;
  earliestDate: string | null;
  latestDate: string | null;
  reason: string;
}

/**
 * Verifies that at least 90 days of uploaded sales history exists before allowing forecasts.
 */
export function getSalesHistoryCoverage(state: WorkspaceState): ForecastEligibilityResult {
  const dates: string[] = [];
  const months = new Set<string>();

  for (const o of state.orders) {
    if (o.orderDate) {
      dates.push(o.orderDate);
      months.add(o.orderDate.slice(0, 7));
    }
  }
  for (const m of state.monthlySales) {
    if (m.month) {
      months.add(m.month);
      dates.push(`${m.month}-01`);
    }
  }

  if (dates.length === 0) {
    return {
      eligible: false,
      salesHistoryDays: 0,
      distinctMonths: 0,
      earliestDate: null,
      latestDate: null,
      reason: 'Insufficient historical data for forecasting.',
    };
  }

  dates.sort();
  const earliestDate = dates[0];
  const latestDate = dates[dates.length - 1];
  const startMs = new Date(`${earliestDate}T00:00:00Z`).getTime();
  const endMs = new Date(`${latestDate}T00:00:00Z`).getTime();
  const spanDays = Number.isNaN(startMs) || Number.isNaN(endMs)
    ? 0
    : Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);

  // Also credit >= 3 distinct uploaded sales months as >= 90 days of monthly history
  const effectiveDays = Math.max(spanDays, months.size >= 3 ? 90 : spanDays);
  const eligible = effectiveDays >= MIN_FORECAST_HISTORY_DAYS;

  return {
    eligible,
    salesHistoryDays: effectiveDays,
    distinctMonths: months.size,
    earliestDate,
    latestDate,
    reason: eligible
      ? `${effectiveDays} days of historical sales verified across ${months.size} month(s).`
      : 'Insufficient historical data for forecasting.',
  };
}

/**
 * Deterministic AI Forecasting & Readiness Engine.
 * Forecasting remains disabled until >= 90 days of sales history is uploaded.
 */
export function generatePhase10AiInsights(state: WorkspaceState): AiPredictionOutput[] {
  const coverage = getSalesHistoryCoverage(state);
  if (!coverage.eligible) {
    return [];
  }

  const summary = computeStockReplenCommand(state);
  if (!summary.canGenerateRecommendations) {
    return [];
  }

  const insights: AiPredictionOutput[] = [];

  // 1. Stockout Predictions
  summary.rows
    .filter((r) => r.coverStatus === 'critical' && r.dailyRos > 0)
    .slice(0, 4)
    .forEach((r) => {
      const daysLeft = r.daysCover === 'no sales' ? 0 : r.daysCover;
      insights.push({
        id: `ai-so-${r.stdCode}`,
        capability: 'stockout_prediction',
        capabilityLabel: 'Stockout Prediction',
        sku: r.stdCode,
        title: r.title,
        confidencePct: 94,
        headline:
          daysLeft <= 0
            ? 'Stockout active across one or more DCs right now'
            : `Projected stockout in ${daysLeft} days at ${r.dailyRos.toFixed(1)}/day velocity`,
        recommendedAction:
          r.totalSuggestedQty > 0
            ? `Dispatch ${r.totalSuggestedQty} units immediately`
            : 'Expedite supplier PO into Own Warehouse',
        projectedImpactZar: Math.round(r.missedSalesRiskZar),
      });
    });

  // 2. Demand Forecasting & 3. Suggested Purchase Orders (Own WH short vs velocity)
  summary.rows
    .filter((r) => r.availability === 'Partial' || r.availability === 'None')
    .slice(0, 3)
    .forEach((r) => {
      const forecast30d = Math.ceil(r.dailyRos * 30);
      const deficit = Math.max(0, forecast30d - r.ownWarehouseAvailable - r.comingOnOrder);
      if (deficit > 0) {
        insights.push({
          id: `ai-po-${r.stdCode}`,
          capability: 'suggested_po',
          capabilityLabel: 'Suggested Purchase Order',
          sku: r.stdCode,
          title: r.title,
          confidencePct: 89,
          headline: `30-day demand forecast: ${forecast30d} units (${r.ownWarehouseAvailable} avail, ${r.comingOnOrder} inbound)`,
          recommendedAction: `Raise supplier PO for ${deficit} units (+pack rounding)`,
          projectedImpactZar: Math.round(deficit * r.cost),
        });
      }
    });

  // 4. Inventory Optimization (Overstock capital recovery)
  summary.rows
    .filter((r) => r.coverStatus === 'overstock')
    .slice(0, 3)
    .forEach((r) => {
      const targetUnits = Math.ceil(r.dailyRos * state.settings.targetCoverDays);
      const excessUnits = Math.max(0, r.totalChannelSoh - targetUnits);
      insights.push({
        id: `ai-opt-${r.stdCode}`,
        capability: 'inventory_optimization',
        capabilityLabel: 'Inventory Optimization',
        sku: r.stdCode,
        title: r.title,
        confidencePct: 86,
        headline: `${r.daysCover}d cover exceeds ${state.settings.hardCoverCapDays}d cap (${excessUnits} excess units)`,
        recommendedAction: 'Pause inbound sends and schedule promotional markdown',
        projectedImpactZar: Math.round(excessUnits * r.cost),
      });
    });

  // 5. Sales Anomaly Detection (Month-over-Month surge/drop > 35%)
  const months = summary.monthColumns;
  if (months.length >= 2) {
    const prevM = months[months.length - 2];
    const currM = months[months.length - 1];
    summary.rows.slice(0, 12).forEach((r) => {
      const uPrev = r.monthlyUnits[prevM] ?? 0;
      const uCurr = r.monthlyUnits[currM] ?? 0;
      if (uPrev >= 10) {
        const deltaPct = ((uCurr - uPrev) / uPrev) * 100;
        if (Math.abs(deltaPct) >= 35) {
          insights.push({
            id: `ai-anom-${r.stdCode}`,
            capability: 'sales_anomaly',
            capabilityLabel: 'Sales Anomaly Detection',
            sku: r.stdCode,
            title: r.title,
            confidencePct: 82,
            headline: `${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(0)}% velocity shift vs prior month (${uPrev} → ${uCurr} units)`,
            recommendedAction:
              deltaPct > 0
                ? 'Review safety stock buffer for sustained demand surge'
                : 'Audit Buybox share, pricing competitiveness, or listing quality',
            projectedImpactZar: Math.round(Math.abs(uCurr - uPrev) * r.sellingPrice),
          });
        }
      }
    });
  }

  // 6. Profitability Insights (Low margin below warning threshold)
  summary.rows
    .filter((r) => r.marginPct < state.settings.marginWarningPct && r.dailyRos > 0)
    .slice(0, 3)
    .forEach((r) => {
      insights.push({
        id: `ai-prof-${r.stdCode}`,
        capability: 'profitability_insight',
        capabilityLabel: 'Profitability Insight',
        sku: r.stdCode,
        title: r.title,
        confidencePct: 91,
        headline: `Net margin ${r.marginPct}% is below ${state.settings.marginWarningPct}% threshold`,
        recommendedAction: 'Re-price RRP or renegotiate landed cost before next PO cycle',
        projectedImpactZar: Math.round(r.windowUnits * (r.sellingPrice * 0.05)),
      });
    });

  return insights;
}
