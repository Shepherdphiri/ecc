import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Sparkles, Upload } from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  adjustForVatDisplay,
  calculateYoYPercent,
  formatZar,
  getFiscalPeriodInfo,
  isRevenueOrder,
  toExVat,
} from '../lib/business-rules';
import { computeStockReplenCommand } from '../lib/replenishment-engine';
import { DataTable, DataTableColumnDef } from './DataTable';
import type { UploadModuleType } from './DataImportsView';

interface ExecutiveOverviewProps {
  onOpenUpload?: (mod: UploadModuleType) => void;
  onOpenSetup?: () => void;
}

interface ChannelAttainmentRow extends Record<string, unknown> {
  channelId: string;
  channelName: string;
  channelType: string;
  fytdRevenue: number;
  lyFytdRevenue: number;
  yoyPct: number | null;
  quarterActual: number;
  quarterBudget: number;
  attainmentPct: number;
  gpPct: number | null;
}

function addMonths(year: number, monthIndex0: number, delta: number): string {
  const d = new Date(Date.UTC(year, monthIndex0 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const ExecutiveOverview: React.FC<ExecutiveOverviewProps> = ({
  onOpenUpload,
  onOpenSetup,
}) => {
  const { state, loading, vatMode, filters } = useWorkspace();
  const { settings } = state;

  const hasAnyBusinessData = useMemo(
    () =>
      state.products.length > 0 ||
      state.orders.length > 0 ||
      state.monthlySales.length > 0 ||
      state.stockSnapshots.length > 0 ||
      state.returns.length > 0,
    [
      state.products.length,
      state.orders.length,
      state.monthlySales.length,
      state.stockSnapshots.length,
      state.returns.length,
    ]
  );

  const hasSalesData = state.orders.length > 0 || state.monthlySales.length > 0;
  const hasCostData = useMemo(
    () => state.costHistory.length > 0 || state.products.some((p) => p.cost > 0),
    [state.costHistory.length, state.products]
  );

  // Reference date dynamically derived from latest uploaded transaction, else current clock
  const referenceDate = useMemo(() => {
    const latestOrderDate = state.orders.reduce(
      (max, o) => (o.orderDate > max ? o.orderDate : max),
      ''
    );
    if (latestOrderDate) {
      return new Date(`${latestOrderDate}T12:00:00+02:00`);
    }
    const latestMonth = state.monthlySales.reduce(
      (max, m) => (m.month > max ? m.month : max),
      ''
    );
    if (latestMonth) {
      return new Date(`${latestMonth}-15T12:00:00+02:00`);
    }
    return new Date();
  }, [state.orders, state.monthlySales]);

  const fiscal = useMemo(
    () => getFiscalPeriodInfo(referenceDate, settings.fiscalYearStartMonth),
    [referenceDate, settings.fiscalYearStartMonth]
  );

  const productMap = useMemo(() => {
    const map = new Map<string, (typeof state.products)[number]>();
    state.products.forEach((p) => map.set(p.stdCode, p));
    return map;
  }, [state.products]);

  const matchesProductFilters = useMemo(() => {
    return (productId: string) => {
      const prod = productMap.get(productId);
      if (filters.brandId !== 'ALL' && prod?.brandId !== filters.brandId) return false;
      if (filters.categoryId !== 'ALL') {
        const directMatch = prod?.categoryId === filters.categoryId;
        const childCats = state.categories
          .filter((c) => c.parentId === filters.categoryId)
          .map((c) => c.id);
        const childMatch = prod ? childCats.includes(prod.categoryId) : false;
        if (!directMatch && !childMatch) return false;
      }
      return true;
    };
  }, [productMap, filters.brandId, filters.categoryId, state.categories]);

  const filteredOrders = useMemo(() => {
    return state.orders.filter((o) => {
      if (filters.channelId !== 'ALL' && o.channelId !== filters.channelId) return false;
      if (filters.locationId !== 'ALL' && o.fulfilmentLocationId !== filters.locationId) return false;
      if (!matchesProductFilters(o.productId)) return false;
      return true;
    });
  }, [state.orders, filters.channelId, filters.locationId, matchesProductFilters]);

  const filteredMonthly = useMemo(() => {
    return state.monthlySales.filter((m) => {
      if (filters.channelId !== 'ALL' && m.channelId !== filters.channelId) return false;
      if (!matchesProductFilters(m.productId)) return false;
      return true;
    });
  }, [state.monthlySales, filters.channelId, matchesProductFilters]);

  const filteredBudgets = useMemo(() => {
    return state.budgets.filter((b) => {
      if (filters.channelId !== 'ALL' && b.channelId !== filters.channelId) return false;
      return b.fiscalYear === fiscal.fiscalYear;
    });
  }, [state.budgets, filters.channelId, fiscal.fiscalYear]);

  const disp = (incVatAmount: number) =>
    adjustForVatDisplay(incVatAmount, vatMode, settings.vatRate);

  const kpis = useMemo(() => {
    const revOrders = filteredOrders.filter((o) =>
      isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)
    );
    const cancelledOrders = filteredOrders.filter(
      (o) => !isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)
    );

    const mtdOrders = revOrders.filter(
      (o) => o.orderDate >= fiscal.mtdStart && o.orderDate <= fiscal.mtdEnd
    );
    const mtdOrderRev = mtdOrders.reduce((s, o) => s + o.grossSales, 0);
    const mtdOrderUnits = mtdOrders.reduce((s, o) => s + o.qty, 0);

    const lyMonthRev = filteredMonthly
      .filter((m) => m.month === fiscal.lastYearMonthKey)
      .reduce((s, m) => s + m.revenue, 0);

    const refYear = Number(fiscal.currentMonthKey.slice(0, 4));
    const refMonth = Number(fiscal.currentMonthKey.slice(5, 7));
    const daysInMonth = new Date(Date.UTC(refYear, refMonth, 0)).getUTCDate();
    const dayOfMonth = Math.max(1, referenceDate.getUTCDate());
    const lyMtdProRata = (lyMonthRev / daysInMonth) * dayOfMonth;

    const qtdMonthPrefix = fiscal.qStart.slice(0, 7);
    const qtdPriorMonthsRev = filteredMonthly
      .filter((m) => m.month >= qtdMonthPrefix && m.month < fiscal.currentMonthKey)
      .reduce((s, m) => s + m.revenue, 0);
    const qtdPriorMonthsUnits = filteredMonthly
      .filter((m) => m.month >= qtdMonthPrefix && m.month < fiscal.currentMonthKey)
      .reduce((s, m) => s + m.units, 0);
    const qtdRev = qtdPriorMonthsRev + mtdOrderRev;

    const fyStartMonthKey = fiscal.fyStart.slice(0, 7);
    const fytdMonthly = filteredMonthly.filter(
      (m) => m.month >= fyStartMonthKey && m.month < fiscal.currentMonthKey
    );
    const fytdRev = fytdMonthly.reduce((s, m) => s + m.revenue, 0) + mtdOrderRev;
    const fytdUnits = fytdMonthly.reduce((s, m) => s + m.units, 0) + mtdOrderUnits;

    const lyFyStartMonthKey = `${Number(fyStartMonthKey.slice(0, 4)) - 1}-${fyStartMonthKey.slice(5)}`;
    const lyFytdMonthly = filteredMonthly.filter(
      (m) => m.month >= lyFyStartMonthKey && m.month < fiscal.lastYearMonthKey
    );
    const lyFytdRev = lyFytdMonthly.reduce((s, m) => s + m.revenue, 0) + lyMtdProRata;

    const qtrBudget = filteredBudgets
      .filter((b) => b.quarter === fiscal.quarter)
      .reduce((s, b) => s + b.targetRevenue, 0);
    const fytdBudget = filteredBudgets.reduce((s, b) => s + b.targetRevenue, 0);
    const monthBudget = qtrBudget / 3;

    const activeOrdersCount =
      filters.datePreset === 'MTD' ? mtdOrders.length : revOrders.length;
    const activeUnits =
      filters.datePreset === 'MTD'
        ? mtdOrderUnits
        : filters.datePreset === 'QTD'
        ? qtdPriorMonthsUnits + mtdOrderUnits
        : fytdUnits;
    const activeRev =
      filters.datePreset === 'MTD'
        ? mtdOrderRev
        : filters.datePreset === 'QTD'
        ? qtdRev
        : fytdRev;

    const aov = mtdOrders.length > 0 ? mtdOrderRev / mtdOrders.length : 0;

    let totalExVatRev = 0;
    let totalCostAndFees = 0;
    revOrders.forEach((o) => {
      const prod = productMap.get(o.productId);
      const exVatRev = o.grossSales / (1 + settings.vatRate);
      const cogs = (prod?.cost ?? 0) * o.qty;
      const feeSum = Object.values(o.fees).reduce((s, v) => s + v, 0);
      totalExVatRev += exVatRev;
      totalCostAndFees += cogs + feeSum;
    });
    const marginPct =
      hasCostData && totalExVatRev > 0
        ? Number((((totalExVatRev - totalCostAndFees) / totalExVatRev) * 100).toFixed(1))
        : null;
    const grossProfitZar =
      hasCostData && totalExVatRev > 0
        ? Number((totalExVatRev - totalCostAndFees).toFixed(2))
        : null;

    const returnsQty = state.returns
      .filter((r) => filters.channelId === 'ALL' || r.channelId === filters.channelId)
      .filter((r) => matchesProductFilters(r.productId))
      .reduce((s, r) => s + r.qtyAccepted, 0);
    const returnsRatePct =
      activeUnits > 0 ? Number(((returnsQty / activeUnits) * 100).toFixed(2)) : 0;

    const stockValueAtCost = state.stockSnapshots
      .filter((s) => filters.locationId === 'ALL' || s.locationId === filters.locationId)
      .filter((s) => matchesProductFilters(s.productId))
      .reduce((sum, snap) => {
        const prod = productMap.get(snap.productId);
        return sum + Math.max(0, snap.onHand) * (prod?.cost ?? 0);
      }, 0);

    const replenSummary = computeStockReplenCommand(
      state,
      filters.channelId === 'ALL' ? undefined : filters.channelId
    );
    const filteredReplenRows = replenSummary.rows.filter((r) => matchesProductFilters(r.stdCode));
    const stockRiskCount = filteredReplenRows.filter(
      (r) => r.urgency === 'Critical' || r.urgency === 'Urgent'
    ).length;
    const stockRiskZar = filteredReplenRows.reduce((s, r) => s + r.missedSalesRiskZar, 0);
    const suggestedReplenUnits = filteredReplenRows.reduce((s, r) => s + r.totalSuggestedQty, 0);
    const suggestedReplenValue = filteredReplenRows.reduce(
      (s, r) => s + r.suggestedOrderValue,
      0
    );

    return {
      mtdRev: mtdOrderRev,
      lyMtdProRata,
      monthBudget,
      qtdRev,
      qtrBudget,
      fytdRev,
      lyFytdRev,
      fytdBudget,
      activeOrdersCount,
      activeUnits,
      activeRev,
      aov,
      marginPct,
      grossProfitZar,
      returnsQty,
      returnsRatePct,
      cancelledCount: cancelledOrders.length,
      stockValueAtCost,
      stockRiskCount,
      stockRiskZar,
      suggestedReplenUnits,
      suggestedReplenValue,
      exVatRevSample: toExVat(mtdOrderRev, settings.vatRate),
      daysInMonth,
      dayOfMonth,
    };
  }, [
    filteredOrders,
    filteredMonthly,
    filteredBudgets,
    fiscal,
    referenceDate,
    settings,
    filters,
    productMap,
    matchesProductFilters,
    hasCostData,
    state,
  ]);

  // Chart 1: Monthly Revenue vs Same Month Last Year (dynamically derived from uploaded months)
  const monthlyComparisonChart = useMemo(() => {
    const months = Array.from(new Set(filteredMonthly.map((m) => m.month))).sort();
    const displayMonths =
      months.length > 0
        ? months.slice(-6)
        : [
            addMonths(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), -3),
            addMonths(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), -2),
            addMonths(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), -1),
            fiscal.currentMonthKey,
          ];

    return displayMonths.map((monthKey) => {
      const yr = Number(monthKey.slice(0, 4));
      const lyKey = `${yr - 1}-${monthKey.slice(5, 7)}`;
      const curRev = filteredMonthly
        .filter((m) => m.month === monthKey)
        .reduce((s, m) => s + m.revenue, 0);
      const lyRev = filteredMonthly
        .filter((m) => m.month === lyKey)
        .reduce((s, m) => s + m.revenue, 0);
      return {
        month: monthKey,
        currentFy: Math.round(disp(curRev)),
        priorFy: Math.round(disp(lyRev)),
      };
    });
  }, [filteredMonthly, referenceDate, fiscal.currentMonthKey, vatMode, settings.vatRate]);

  // Chart 2: Current-Month Run-Rate vs Target (based solely on real orders + budget)
  const runRateChart = useMemo(() => {
    const targetTotal = disp(kpis.monthBudget);
    const revOrders = filteredOrders.filter(
      (o) =>
        isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses) &&
        o.orderDate.startsWith(fiscal.currentMonthKey)
    );

    const dailyMap = new Map<number, number>();
    revOrders.forEach((o) => {
      const day = Number(o.orderDate.slice(8, 10));
      dailyMap.set(day, (dailyMap.get(day) ?? 0) + disp(o.grossSales));
    });

    let cumulativeActual = 0;
    const points: Array<{ day: string; actual: number | null; projected: number; target: number }> = [];
    const avgDailyActual = disp(kpis.mtdRev) / Math.max(1, kpis.dayOfMonth);
    const maxDay = Math.min(kpis.daysInMonth, Math.max(kpis.dayOfMonth + 7, 15));

    for (let d = 1; d <= maxDay; d++) {
      const targetAtDay = targetTotal > 0 ? Math.round((targetTotal / kpis.daysInMonth) * d) : 0;
      if (d <= kpis.dayOfMonth) {
        cumulativeActual += dailyMap.get(d) ?? 0;
        points.push({
          day: `Day ${d}`,
          actual: Math.round(cumulativeActual),
          projected: Math.round(cumulativeActual),
          target: targetAtDay,
        });
      } else {
        const proj = Math.round(cumulativeActual + avgDailyActual * (d - kpis.dayOfMonth));
        points.push({
          day: `Day ${d}`,
          actual: null,
          projected: proj,
          target: targetAtDay,
        });
      }
    }
    return points;
  }, [filteredOrders, fiscal.currentMonthKey, kpis, vatMode, settings]);

  // Channel Budget Attainment & YoY Performance
  const channelRows: ChannelAttainmentRow[] = useMemo(() => {
    const visibleChannels = state.channels.filter(
      (c) => filters.channelId === 'ALL' || c.id === filters.channelId
    );

    return visibleChannels.map((ch) => {
      const chMonthly = filteredMonthly.filter((m) => m.channelId === ch.id);
      const chOrders = filteredOrders.filter(
        (o) =>
          o.channelId === ch.id &&
          isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)
      );

      const mtdOrderRev = chOrders
        .filter((o) => o.orderDate >= fiscal.mtdStart && o.orderDate <= fiscal.mtdEnd)
        .reduce((s, o) => s + o.grossSales, 0);

      const fyStartMonth = fiscal.fyStart.slice(0, 7);
      const lyFyStartMonth = `${Number(fyStartMonth.slice(0, 4)) - 1}-${fyStartMonth.slice(5)}`;

      const fytdRev =
        chMonthly
          .filter((m) => m.month >= fyStartMonth && m.month < fiscal.currentMonthKey)
          .reduce((s, m) => s + m.revenue, 0) + mtdOrderRev;

      const lyFytdRev = chMonthly
        .filter((m) => m.month >= lyFyStartMonth && m.month < fiscal.lastYearMonthKey)
        .reduce((s, m) => s + m.revenue, 0);

      const qStartMonth = fiscal.qStart.slice(0, 7);
      const quarterActual =
        chMonthly
          .filter((m) => m.month >= qStartMonth && m.month < fiscal.currentMonthKey)
          .reduce((s, m) => s + m.revenue, 0) + mtdOrderRev;

      const budget = state.budgets.find(
        (b) =>
          b.channelId === ch.id &&
          b.fiscalYear === fiscal.fiscalYear &&
          b.quarter === fiscal.quarter
      );
      const quarterBudget = budget?.targetRevenue ?? 0;

      const attainmentPct =
        quarterBudget > 0 ? Number(((quarterActual / quarterBudget) * 100).toFixed(1)) : 0;

      return {
        channelId: ch.id,
        channelName: ch.name,
        channelType: ch.type,
        fytdRevenue: Math.round(disp(fytdRev)),
        lyFytdRevenue: Math.round(disp(lyFytdRev)),
        yoyPct: calculateYoYPercent(fytdRev, lyFytdRev),
        quarterActual: Math.round(disp(quarterActual)),
        quarterBudget: Math.round(disp(quarterBudget)),
        attainmentPct,
        gpPct: budget?.gpPct ?? null,
      };
    });
  }, [
    state.channels,
    state.budgets,
    filteredMonthly,
    filteredOrders,
    filters.channelId,
    fiscal,
    settings,
    vatMode,
  ]);

  const channelColumns: DataTableColumnDef<ChannelAttainmentRow>[] = [
    {
      accessorKey: 'channelName',
      header: 'Sales Channel',
      cell: (info) => (
        <span className="font-medium text-slate-900 dark:text-white">
          {String(info.getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'channelType',
      header: 'Type',
      cell: (info) => (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {String(info.getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'fytdRevenue',
      header: `FYTD Revenue (${vatMode})`,
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums">
          {formatZar(Number(info.getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'yoyPct',
      header: 'YoY Delta',
      cell: (info) => {
        const v = info.getValue() as number | null;
        if (v === null) return <span className="text-xs text-slate-400">—</span>;
        return (
          <span
            className={`font-mono text-xs tabular-nums ${
              v >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {v >= 0 ? `+${v}%` : `${v}%`}
          </span>
        );
      },
    },
    {
      accessorKey: 'quarterActual',
      header: `${fiscal.quarter} Actual`,
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums">
          {formatZar(Number(info.getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'quarterBudget',
      header: `${fiscal.quarter} Budget`,
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums text-slate-500">
          {formatZar(Number(info.getValue()))}
        </span>
      ),
    },
    {
      accessorKey: 'attainmentPct',
      header: 'Attainment',
      cell: (info) => {
        const pct = Number(info.getValue());
        const statusLabel = pct >= 90 ? 'On Track' : pct >= 60 ? 'Pacing' : 'Behind';
        const colorClass =
          pct >= 90
            ? 'text-emerald-600 dark:text-emerald-400'
            : pct >= 60
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-red-600 dark:text-red-400';
        return (
          <span className={`font-mono text-xs tabular-nums ${colorClass}`}>
            {pct.toFixed(1)}% · {statusLabel}
          </span>
        );
      },
    },
    {
      accessorKey: 'gpPct',
      header: 'Target GP %',
      cell: (info) => {
        const v = info.getValue() as number | null;
        return (
          <span className="font-mono text-xs tabular-nums">
            {v === null ? 'N/A' : `${v.toFixed(1)}%`}
          </span>
        );
      },
    },
  ];

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          ))}
        </div>
        <div className="h-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg" />
      </div>
    );
  }

  const mtdYoY = calculateYoYPercent(kpis.mtdRev, kpis.lyMtdProRata);
  const fytdYoY = calculateYoYPercent(kpis.fytdRev, kpis.lyFytdRev);
  const qtrAttainment =
    kpis.qtrBudget > 0 ? ((kpis.qtdRev / kpis.qtrBudget) * 100).toFixed(1) : '0.0';
  const fytdAttainment =
    kpis.fytdBudget > 0 ? ((kpis.fytdRev / kpis.fytdBudget) * 100).toFixed(1) : '0.0';
  const marginHealthy =
    kpis.marginPct !== null && kpis.marginPct >= settings.marginWarningPct;

  return (
    <div className="space-y-6">
      {/* Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Executive Overview
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            FY{fiscal.fiscalYear} {fiscal.quarter} · Amounts shown {vatMode === 'INC' ? `Inc VAT (${Math.round(settings.vatRate * 100)}%)` : 'Ex VAT'} · {settings.timezone}
          </p>
        </div>

        {(state.businesses.length === 0 || !state.onboardingCompleted) && onOpenSetup && (
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Launch Setup Wizard
          </button>
        )}
      </div>

      {/* Zero-Mock Baseline KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* KPI 1: Revenue */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Revenue (FY{fiscal.fiscalYear})</span>
            <span className="font-mono tabular-nums">
              MTD {formatZar(disp(kpis.mtdRev), { decimals: 0 })}
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(disp(kpis.fytdRev), { decimals: 0 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span>
              {fytdYoY !== null ? `${fytdYoY >= 0 ? '+' : ''}${fytdYoY}% YoY` : '—'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{fytdAttainment}% vs budget</span>
          </div>
        </div>

        {/* KPI 2: Units Sold */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Units Sold ({filters.datePreset})</span>
            <span className="font-mono tabular-nums">
              {kpis.cancelledCount} excluded
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {kpis.activeUnits.toLocaleString('en-ZA')}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span className="tabular-nums">{kpis.activeOrdersCount} live orders</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              AOV {formatZar(disp(kpis.aov))}
            </span>
          </div>
        </div>

        {/* KPI 3: Inventory Value */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Inventory Value</span>
            <span className="font-mono tabular-nums">QTD {qtrAttainment}%</span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(kpis.stockValueAtCost, { decimals: 0 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span className="tabular-nums">{kpis.stockRiskCount} SKUs at risk</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {mtdYoY !== null ? `${mtdYoY >= 0 ? '+' : ''}${mtdYoY}% MTD` : 'Landed cost'}
            </span>
          </div>
        </div>

        {/* KPI 4: Gross Profit */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Gross Profit</span>
            <span className="font-mono tabular-nums">
              Warn &lt; {settings.marginWarningPct}%
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {kpis.grossProfitZar === null ? 'N/A' : formatZar(kpis.grossProfitZar)}
          </div>
          <div className="text-xs flex items-center gap-2">
            {kpis.marginPct === null ? (
              <span className="text-slate-500 dark:text-slate-400">
                Requires sales &amp; cost data
              </span>
            ) : (
              <>
                <span
                  className={
                    marginHealthy
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium tabular-nums'
                      : 'text-red-600 dark:text-red-400 font-medium tabular-nums'
                  }
                >
                  {kpis.marginPct.toFixed(1)}% net margin
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-500 dark:text-slate-400">Net of fees</span>
              </>
            )}
          </div>
        </div>

        {/* KPI 5: Returns */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Returns</span>
            <span className="font-mono tabular-nums">
              {kpis.returnsRatePct.toFixed(2)}% rate
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {kpis.returnsQty.toLocaleString('en-ZA')}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Accepted returned units
          </div>
        </div>

        {/* KPI 6: Replenishment Value */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Replenishment Value</span>
            <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400 font-medium">
              {kpis.suggestedReplenUnits.toLocaleString('en-ZA')} units
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(kpis.suggestedReplenValue, { decimals: 0 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Target {settings.targetCoverDays}d cover at landing cost
          </div>
        </div>
      </div>

      {/* Empty State Experience — No Charts or Placeholder Metrics */}
      {!hasAnyBusinessData ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              No business data available yet.
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload your operational spreadsheets below to populate revenue, inventory valuation, returns analytics, and automated replenishment recommendations.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onOpenUpload?.('soh')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload SOH
            </button>
            <button
              type="button"
              onClick={() => onOpenUpload?.('sales')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Sales
            </button>
            <button
              type="button"
              onClick={() => onOpenUpload?.('cost')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Costs
            </button>
            <button
              type="button"
              onClick={() => onOpenUpload?.('returns')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Returns
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Primary Charts Grid — Only rendered when live sales data exists */}
          {hasSalesData && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Monthly Revenue vs Same Month Last Year
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Fiscal Year {fiscal.fiscalYear} vs Prior Year ({vatMode})
                  </p>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyComparisonChart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} stroke="#64748b" />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        stroke="#64748b"
                        tickFormatter={(v: number) => formatZar(v, { compact: true, decimals: 0 })}
                      />
                      <Tooltip
                        formatter={(value) => formatZar(Number(value ?? 0))}
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          border: '1px solid #1e293b',
                          borderRadius: '6px',
                          color: '#f8fafc',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="currentFy" name={`FY${fiscal.fiscalYear}`} fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="priorFy" name={`FY${fiscal.fiscalYear - 1}`} fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Current-Month Run-Rate vs Target Pace
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Cumulative {fiscal.currentMonthKey} MTD revenue trajectory
                  </p>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={runRateChart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#64748b" />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        stroke="#64748b"
                        tickFormatter={(v: number) => formatZar(v, { compact: true, decimals: 0 })}
                      />
                      <Tooltip
                        formatter={(value) => formatZar(Number(value ?? 0))}
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          border: '1px solid #1e293b',
                          borderRadius: '6px',
                          color: '#f8fafc',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      {kpis.monthBudget > 0 && (
                        <Area
                          type="monotone"
                          dataKey="target"
                          name="Target Pace"
                          stroke="#94a3b8"
                          fill="#94a3b8"
                          fillOpacity={0.1}
                          strokeDasharray="4 4"
                        />
                      )}
                      <Area
                        type="monotone"
                        dataKey="projected"
                        name="Projected Run-Rate"
                        stroke="#0284c7"
                        fill="#0284c7"
                        fillOpacity={0.12}
                      />
                      <Area
                        type="monotone"
                        dataKey="actual"
                        name="Actual MTD"
                        stroke="#16a34a"
                        fill="#16a34a"
                        fillOpacity={0.2}
                        connectNulls={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>
          )}

          {/* Budget Attainment per Channel Table */}
          {channelRows.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Channel Performance & Quarterly Budget Attainment
                </h3>
              </div>
              <DataTable
                data={channelRows}
                columns={channelColumns}
                exportFileName={`executive_channel_attainment_fy${fiscal.fiscalYear}`}
                searchPlaceholder="Filter channels..."
                maxHeight={320}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
};
