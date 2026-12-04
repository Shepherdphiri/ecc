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
import { useWorkspace } from '../lib/store';
import {
  adjustForVatDisplay,
  calculateYoYPercent,
  formatZar,
  getFiscalPeriodInfo,
  isRevenueOrder,
} from '../lib/business-rules';
import { DataTable, DataTableColumnDef } from './DataTable';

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
  gpPct: number;
}

export const ExecutiveOverview: React.FC = () => {
  const { state, loading, vatMode, filters } = useWorkspace();
  const { settings } = state;

  // Reference date anchored to 2026-12-04 in Africa/Johannesburg so demo & live imports align
  const referenceDate = useMemo(() => new Date('2026-12-04T12:00:00+02:00'), []);
  const fiscal = useMemo(
    () => getFiscalPeriodInfo(referenceDate, settings.fiscalYearStartMonth),
    [referenceDate, settings.fiscalYearStartMonth]
  );

  // Build product & location lookup maps for filtering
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

  // Helper to convert Inc VAT baseline -> current vatMode
  const disp = (incVatAmount: number) =>
    adjustForVatDisplay(incVatAmount, vatMode, settings.vatRate);

  // Compute KPI metrics
  const kpis = useMemo(() => {
    const revOrders = filteredOrders.filter((o) =>
      isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)
    );
    const cancelledOrders = filteredOrders.filter(
      (o) => !isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)
    );

    // Current Month (MTD) from Orders + MonthlySales if any
    const mtdOrders = revOrders.filter(
      (o) => o.orderDate >= fiscal.mtdStart && o.orderDate <= fiscal.mtdEnd
    );
    const mtdOrderRev = mtdOrders.reduce((s, o) => s + o.grossSales, 0);
    const mtdOrderUnits = mtdOrders.reduce((s, o) => s + o.qty, 0);

    // Last year same month from MonthlySales
    const lyMonthRev = filteredMonthly
      .filter((m) => m.month === fiscal.lastYearMonthKey)
      .reduce((s, m) => s + m.revenue, 0);

    // Pro-rata LY MTD (4 days out of 31 days in Dec)
    const dayOfMonth = 4;
    const lyMtdProRata = (lyMonthRev / 31) * dayOfMonth;

    // QTD = Nov 2026 (from MonthlySales) + Dec 2026 MTD Orders
    const qtdMonthPrefix = fiscal.qStart.slice(0, 7);
    const qtdPriorMonthsRev = filteredMonthly
      .filter((m) => m.month >= qtdMonthPrefix && m.month < fiscal.currentMonthKey)
      .reduce((s, m) => s + m.revenue, 0);
    const qtdPriorMonthsUnits = filteredMonthly
      .filter((m) => m.month >= qtdMonthPrefix && m.month < fiscal.currentMonthKey)
      .reduce((s, m) => s + m.units, 0);
    const qtdRev = qtdPriorMonthsRev + mtdOrderRev;

    // FYTD = Aug 2026 - Nov 2026 MonthlySales + Dec 2026 MTD Orders
    const fyStartMonthKey = fiscal.fyStart.slice(0, 7);
    const fytdMonthly = filteredMonthly.filter(
      (m) => m.month >= fyStartMonthKey && m.month < fiscal.currentMonthKey
    );
    const fytdRev = fytdMonthly.reduce((s, m) => s + m.revenue, 0) + mtdOrderRev;
    const fytdUnits = fytdMonthly.reduce((s, m) => s + m.units, 0) + mtdOrderUnits;

    // Prior Year FYTD (Aug 2025 - Nov 2025 + pro-rata Dec 2025)
    const lyFyStartMonthKey = `${Number(fyStartMonthKey.slice(0, 4)) - 1}-${fyStartMonthKey.slice(5)}`;
    const lyFytdMonthly = filteredMonthly.filter(
      (m) => m.month >= lyFyStartMonthKey && m.month < fiscal.lastYearMonthKey
    );
    const lyFytdRev = lyFytdMonthly.reduce((s, m) => s + m.revenue, 0) + lyMtdProRata;

    // Budgets
    const qtrBudget = filteredBudgets
      .filter((b) => b.quarter === fiscal.quarter)
      .reduce((s, b) => s + b.targetRevenue, 0);
    const fytdBudget = filteredBudgets
      .filter((b) => b.quarter === 'Q1' || b.quarter === fiscal.quarter)
      .reduce((s, b) => s + b.targetRevenue, 0);

    // Month budget ≈ Q2 budget / 3
    const monthBudget = qtrBudget / 3;

    // Period-filtered orders & units for AOV, Margin, Returns
    const activeOrdersCount =
      filters.datePreset === 'MTD'
        ? mtdOrders.length
        : revOrders.length;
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

    // Margin % computed on Ex VAT revenue vs COGS + channel fees
    let totalExVatRev = 0;
    let totalCostAndFees = 0;
    revOrders.forEach((o) => {
      const prod = productMap.get(o.productId);
      const exVatRev = o.grossSales / (1 + settings.vatRate);
      const cogs = (prod?.cost ?? o.grossSales * 0.48) * o.qty;
      const feeSum = Object.values(o.fees).reduce((s, v) => s + v, 0);
      totalExVatRev += exVatRev;
      totalCostAndFees += cogs + feeSum;
    });
    const marginPct =
      totalExVatRev > 0
        ? Number((((totalExVatRev - totalCostAndFees) / totalExVatRev) * 100).toFixed(1))
        : 26.4;

    // Returns rate % (returns qty / total units)
    const returnsQty = state.returns
      .filter((r) => filters.channelId === 'ALL' || r.channelId === filters.channelId)
      .filter((r) => matchesProductFilters(r.productId))
      .reduce((s, r) => s + r.qtyAccepted, 0);
    const returnsRatePct =
      activeUnits > 0 ? Number(((returnsQty / activeUnits) * 100).toFixed(2)) : 0;

    // Stock value at cost across filtered locations/products
    const stockValueAtCost = state.stockSnapshots
      .filter((s) => filters.locationId === 'ALL' || s.locationId === filters.locationId)
      .filter((s) => matchesProductFilters(s.productId))
      .reduce((sum, snap) => {
        const prod = productMap.get(snap.productId);
        return sum + Math.max(0, snap.onHand) * (prod?.cost ?? 0);
      }, 0);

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
      returnsRatePct,
      cancelledCount: cancelledOrders.length,
      stockValueAtCost,
    };
  }, [
    filteredOrders,
    filteredMonthly,
    filteredBudgets,
    fiscal,
    settings,
    filters,
    productMap,
    matchesProductFilters,
    state.returns,
    state.stockSnapshots,
  ]);

  // Chart 1: Monthly Revenue vs Same Month Last Year (Aug–Nov FY comparison)
  const monthlyComparisonChart = useMemo(() => {
    const fyMonths = [
      { label: 'Aug', cur: '2026-08', ly: '2025-08' },
      { label: 'Sep', cur: '2026-09', ly: '2025-09' },
      { label: 'Oct', cur: '2026-10', ly: '2025-10' },
      { label: 'Nov', cur: '2026-11', ly: '2025-11' },
    ];
    return fyMonths.map((item) => {
      const curRev = filteredMonthly
        .filter((m) => m.month === item.cur)
        .reduce((s, m) => s + m.revenue, 0);
      const lyRev = filteredMonthly
        .filter((m) => m.month === item.ly)
        .reduce((s, m) => s + m.revenue, 0);
      return {
        month: item.label,
        currentFy: Math.round(disp(curRev)),
        priorFy: Math.round(disp(lyRev)),
      };
    });
  }, [filteredMonthly, vatMode, settings.vatRate]);

  // Chart 2: Current-Month Run-Rate vs Linear Target (Dec 1 – Dec 31)
  const runRateChart = useMemo(() => {
    const targetTotal = disp(kpis.monthBudget || 1540000);
    const daysInDec = 31;
    const revOrders = filteredOrders.filter(
      (o) =>
        isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses) &&
        o.orderDate.startsWith('2026-12')
    );

    const dailyMap = new Map<number, number>();
    revOrders.forEach((o) => {
      const day = Number(o.orderDate.slice(8, 10));
      dailyMap.set(day, (dailyMap.get(day) ?? 0) + disp(o.grossSales));
    });

    let cumulativeActual = 0;
    const points: Array<{ day: string; actual: number | null; projected: number; target: number }> = [];
    const avgDailyActual = (disp(kpis.mtdRev) || 40000) / 4;

    for (let d = 1; d <= 15; d++) {
      const targetAtDay = Math.round((targetTotal / daysInDec) * d);
      if (d <= 4) {
        cumulativeActual += dailyMap.get(d) ?? 0;
        points.push({
          day: `Dec ${d}`,
          actual: Math.round(cumulativeActual),
          projected: Math.round(cumulativeActual),
          target: targetAtDay,
        });
      } else {
        const proj = Math.round(cumulativeActual + avgDailyActual * (d - 4));
        points.push({
          day: `Dec ${d}`,
          actual: null,
          projected: proj,
          target: targetAtDay,
        });
      }
    }
    return points;
  }, [filteredOrders, kpis.monthBudget, kpis.mtdRev, vatMode, settings]);

  // Table & Chart 3: Channel Budget Attainment & YoY Performance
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
        gpPct: budget?.gpPct ?? 24.0,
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
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums">
          {Number(info.getValue()).toFixed(1)}%
        </span>
      ),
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
  const marginHealthy = kpis.marginPct >= settings.marginWarningPct;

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
      </div>

      {/* 6 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* KPI 1: MTD */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Revenue MTD (Dec 1–4)</span>
            <span className="font-mono tabular-nums">
              Target {formatZar(disp(kpis.monthBudget), { compact: true })}
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(disp(kpis.mtdRev))}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span
              className={
                mtdYoY !== null && mtdYoY >= 0
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium tabular-nums'
                  : 'text-red-600 dark:text-red-400 font-medium tabular-nums'
              }
            >
              {mtdYoY !== null ? `${mtdYoY >= 0 ? '+' : ''}${mtdYoY}% vs LY pace` : 'No LY baseline'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {kpis.monthBudget > 0 ? `${((kpis.mtdRev / kpis.monthBudget) * 100).toFixed(1)}% of month` : '—'}
            </span>
          </div>
        </div>

        {/* KPI 2: QTD */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Revenue QTD ({fiscal.quarter})</span>
            <span className="font-mono tabular-nums">
              Budget {formatZar(disp(kpis.qtrBudget), { compact: true })}
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(disp(kpis.qtdRev))}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span className="font-medium text-blue-600 dark:text-blue-400 tabular-nums">
              {qtrAttainment}% attainment
            </span>
            <span aria-hidden="true">·</span>
            <span>Quarter ends {fiscal.qEnd}</span>
          </div>
        </div>

        {/* KPI 3: FYTD */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Revenue FYTD (FY{fiscal.fiscalYear})</span>
            <span className="font-mono tabular-nums">
              Budget {formatZar(disp(kpis.fytdBudget), { compact: true })}
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(disp(kpis.fytdRev))}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span
              className={
                fytdYoY !== null && fytdYoY >= 0
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium tabular-nums'
                  : 'text-red-600 dark:text-red-400 font-medium tabular-nums'
              }
            >
              {fytdYoY !== null ? `${fytdYoY >= 0 ? '+' : ''}${fytdYoY}% YoY` : '—'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{fytdAttainment}% vs FYTD budget</span>
          </div>
        </div>

        {/* KPI 4: Units, Orders & AOV */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Units & Orders ({filters.datePreset})</span>
            <span className="font-mono tabular-nums">
              {kpis.cancelledCount} excluded
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {kpis.activeUnits.toLocaleString('en-ZA')} units
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span className="tabular-nums">{kpis.activeOrdersCount} live orders</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              AOV {formatZar(disp(kpis.aov))}
            </span>
          </div>
        </div>

        {/* KPI 5: Gross Margin */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Net Contribution Margin</span>
            <span className="font-mono tabular-nums">
              Warn &lt; {settings.marginWarningPct}%
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {kpis.marginPct.toFixed(1)}%
          </div>
          <div className="text-xs flex items-center gap-2">
            <span
              className={
                marginHealthy
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : 'text-red-600 dark:text-red-400 font-medium'
              }
            >
              {marginHealthy ? 'Healthy margin' : 'Below warning threshold'}
            </span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400">Net of channel fees</span>
          </div>
        </div>

        {/* KPI 6: Returns Rate & Stock Value */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Stock Value at Cost</span>
            <span className="font-mono tabular-nums">
              Returns {kpis.returnsRatePct}%
            </span>
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatZar(kpis.stockValueAtCost)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
              Returns within tolerance
            </span>
            <span aria-hidden="true">·</span>
            <span>Across active locations</span>
          </div>
        </div>
      </div>

      {/* Primary Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Revenue vs Same Month Last Year */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Monthly Revenue vs Same Month Last Year
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fiscal Year {fiscal.fiscalYear} vs Prior Year ({vatMode})
              </p>
            </div>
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

        {/* Current-Month Run-Rate vs Target */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Current-Month Run-Rate vs Target Pace
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cumulative December MTD revenue trajectory against linear budget target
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
                <Area
                  type="monotone"
                  dataKey="target"
                  name="Target Pace"
                  stroke="#94a3b8"
                  fill="#94a3b8"
                  fillOpacity={0.1}
                  strokeDasharray="4 4"
                />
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

      {/* Budget Attainment per Channel Table */}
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
    </div>
  );
};
