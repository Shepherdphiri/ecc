import React, { useMemo, useState } from 'react';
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
import { Upload } from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  adjustForVatDisplay,
  formatZar,
  getFiscalPeriodInfo,
  isRevenueOrder,
  toExVat,
} from '../lib/business-rules';
import { DataTable, DataTableColumnDef } from './DataTable';
import type { UploadModuleType } from './DataImportsView';

interface SalesDashboardProps {
  onOpenUpload?: (mod: UploadModuleType) => void;
}

interface SkuFinancialRow extends Record<string, unknown> {
  sku: string;
  title: string;
  brandName: string;
  categoryName: string;
  unitsSold: number;
  revenue: number;
  cost: number;
  fees: number;
  grossProfit: number | null;
  grossMarginPct: number | null;
  contributionPct: number;
}

export const SalesDashboard: React.FC<SalesDashboardProps> = ({ onOpenUpload }) => {
  const { state, loading, vatMode, filters } = useWorkspace();
  const { settings } = state;
  const [skuSearch, setSkuSearch] = useState('');

  const hasSalesData = state.orders.length > 0 || state.monthlySales.length > 0;
  const hasCostData = useMemo(
    () => state.costHistory.length > 0 || state.products.some((p) => p.cost > 0),
    [state.costHistory.length, state.products]
  );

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

  const productMap = useMemo(
    () => new Map(state.products.map((p) => [p.stdCode, p])),
    [state.products]
  );
  const brandMap = useMemo(
    () => new Map(state.brands.map((b) => [b.id, b.name])),
    [state.brands]
  );
  const categoryMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c.name])),
    [state.categories]
  );

  const matchesFilters = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return (productId: string) => {
      const prod = productMap.get(productId);
      if (filters.brandId !== 'ALL' && prod?.brandId !== filters.brandId) return false;
      if (filters.categoryId !== 'ALL') {
        const direct = prod?.categoryId === filters.categoryId;
        const childCats = state.categories
          .filter((c) => c.parentId === filters.categoryId)
          .map((c) => c.id);
        if (!direct && (!prod || !childCats.includes(prod.categoryId))) return false;
      }
      if (q) {
        const hay = `${productId} ${prod?.title ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };
  }, [productMap, filters.brandId, filters.categoryId, state.categories, skuSearch]);

  const filteredOrders = useMemo(() => {
    return state.orders.filter((o) => {
      if (!isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)) return false;
      if (filters.channelId !== 'ALL' && o.channelId !== filters.channelId) return false;
      if (filters.locationId !== 'ALL' && o.fulfilmentLocationId !== filters.locationId) return false;
      if (!matchesFilters(o.productId)) return false;
      return true;
    });
  }, [
    state.orders,
    settings.excludedSaleStatuses,
    filters.channelId,
    filters.locationId,
    matchesFilters,
  ]);

  const filteredMonthly = useMemo(() => {
    return state.monthlySales.filter((m) => {
      if (filters.channelId !== 'ALL' && m.channelId !== filters.channelId) return false;
      if (!matchesFilters(m.productId)) return false;
      return true;
    });
  }, [state.monthlySales, filters.channelId, matchesFilters]);

  const disp = (incVat: number) =>
    adjustForVatDisplay(incVat, vatMode, settings.vatRate);

  const metrics = useMemo(() => {
    const latestDay = filteredOrders.reduce(
      (max, o) => (o.orderDate > max ? o.orderDate : max),
      ''
    );
    const salesToday = latestDay
      ? filteredOrders
          .filter((o) => o.orderDate === latestDay)
          .reduce((s, o) => s + o.grossSales, 0)
      : 0;

    const mtdOrders = filteredOrders.filter(
      (o) => o.orderDate >= fiscal.mtdStart && o.orderDate <= fiscal.mtdEnd
    );
    const salesMtd = mtdOrders.reduce((s, o) => s + o.grossSales, 0);
    const mtdUnits = mtdOrders.reduce((s, o) => s + o.qty, 0);

    const fyStartMonth = fiscal.fyStart.slice(0, 7);
    const ytdMonthly = filteredMonthly.filter(
      (m) => m.month >= fyStartMonth && m.month < fiscal.currentMonthKey
    );
    const salesYtd = ytdMonthly.reduce((s, m) => s + m.revenue, 0) + salesMtd;
    const unitsYtd = ytdMonthly.reduce((s, m) => s + m.units, 0) + mtdUnits;

    let totalExVatRev = 0;
    let totalCostAndFees = 0;
    let orderUnits = 0;

    filteredOrders.forEach((o) => {
      const prod = productMap.get(o.productId);
      const exVat = toExVat(o.grossSales, settings.vatRate);
      const cogs = (prod?.cost ?? 0) * o.qty;
      const fees = Object.values(o.fees).reduce((s, f) => s + f, 0);
      totalExVatRev += exVat;
      totalCostAndFees += cogs + fees;
      orderUnits += o.qty;
    });

    const grossProfitOrders =
      hasCostData && totalExVatRev > 0 ? totalExVatRev - totalCostAndFees : null;
    const grossMarginPct =
      hasCostData && totalExVatRev > 0 && grossProfitOrders !== null
        ? (grossProfitOrders / totalExVatRev) * 100
        : null;

    const latestMonth = filteredMonthly.reduce(
      (max, m) => (m.month > max ? m.month : max),
      ''
    );
    const recentUnits = latestMonth
      ? filteredMonthly
          .filter((m) => m.month === latestMonth)
          .reduce((s, m) => s + m.units, 0)
      : 0;
    const velocityUnits = Math.max(recentUnits, orderUnits);
    const salesVelocity = velocityUnits / Math.max(1, settings.salesWindowDays);

    return {
      latestDay: latestDay || '—',
      salesToday,
      salesMtd,
      salesYtd,
      unitsYtd,
      grossProfitOrders,
      grossMarginPct,
      salesVelocity,
    };
  }, [filteredOrders, filteredMonthly, fiscal, productMap, settings, hasCostData]);

  // Monthly Trend Chart
  const trendData = useMemo(() => {
    const monthTotals = new Map<string, { revenue: number; units: number }>();
    filteredMonthly.forEach((m) => {
      const cur = monthTotals.get(m.month) ?? { revenue: 0, units: 0 };
      monthTotals.set(m.month, {
        revenue: cur.revenue + m.revenue,
        units: cur.units + m.units,
      });
    });
    filteredOrders.forEach((o) => {
      const month = o.orderDate.slice(0, 7);
      const cur = monthTotals.get(month) ?? { revenue: 0, units: 0 };
      monthTotals.set(month, {
        revenue: cur.revenue + o.grossSales,
        units: cur.units + o.qty,
      });
    });
    return Array.from(monthTotals.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([month, val]) => ({
        month: month.slice(2),
        revenue: Math.round(disp(val.revenue)),
        units: val.units,
      }));
  }, [filteredMonthly, filteredOrders, vatMode, settings.vatRate]);

  // Channel Split Chart
  const channelSplit = useMemo(() => {
    const revMap = new Map<string, number>();
    filteredMonthly
      .filter((m) => m.month >= fiscal.fyStart.slice(0, 7))
      .forEach((m) => {
        revMap.set(m.channelId, (revMap.get(m.channelId) ?? 0) + m.revenue);
      });
    filteredOrders.forEach((o) => {
      revMap.set(o.channelId, (revMap.get(o.channelId) ?? 0) + o.grossSales);
    });
    const total = Array.from(revMap.values()).reduce((s, v) => s + v, 0);
    return state.channels
      .filter((ch) => filters.channelId === 'ALL' || ch.id === filters.channelId)
      .map((ch) => {
        const raw = revMap.get(ch.id) ?? 0;
        return {
          channel: ch.name,
          revenue: Math.round(disp(raw)),
          contributionPct: total > 0 ? Number(((raw / total) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [
    state.channels,
    filteredMonthly,
    filteredOrders,
    filters.channelId,
    fiscal.fyStart,
    vatMode,
    settings.vatRate,
  ]);

  // SKU Financial Breakdown Table
  const skuRows = useMemo<SkuFinancialRow[]>(() => {
    const acc = new Map<
      string,
      { units: number; revInc: number; cost: number; fees: number }
    >();

    const fyStartMonth = fiscal.fyStart.slice(0, 7);
    filteredMonthly
      .filter((m) => m.month >= fyStartMonth && m.month < fiscal.currentMonthKey)
      .forEach((m) => {
        const prod = productMap.get(m.productId);
        const cur = acc.get(m.productId) ?? { units: 0, revInc: 0, cost: 0, fees: 0 };
        cur.units += m.units;
        cur.revInc += m.revenue;
        cur.cost += (prod?.cost ?? 0) * m.units;
        acc.set(m.productId, cur);
      });

    filteredOrders.forEach((o) => {
      const prod = productMap.get(o.productId);
      const cur = acc.get(o.productId) ?? { units: 0, revInc: 0, cost: 0, fees: 0 };
      const orderFees = Object.values(o.fees).reduce((s, v) => s + v, 0);
      cur.units += o.qty;
      cur.revInc += o.grossSales;
      cur.cost += (prod?.cost ?? 0) * o.qty;
      cur.fees += orderFees;
      acc.set(o.productId, cur);
    });

    const totalRevInc = Array.from(acc.values()).reduce((s, v) => s + v.revInc, 0);

    return Array.from(acc.entries())
      .map(([sku, val]) => {
        const prod = productMap.get(sku);
        const exVatRev = toExVat(val.revInc, settings.vatRate);
        const gp = hasCostData ? exVatRev - val.cost - val.fees : null;
        const marginPct =
          hasCostData && exVatRev > 0 && gp !== null ? (gp / exVatRev) * 100 : null;
        const contrib = totalRevInc > 0 ? (val.revInc / totalRevInc) * 100 : 0;

        return {
          sku,
          title: prod?.title ?? sku,
          brandName: prod ? brandMap.get(prod.brandId) ?? 'Unassigned' : 'Unassigned',
          categoryName: prod ? categoryMap.get(prod.categoryId) ?? 'Uncategorized' : 'Uncategorized',
          unitsSold: val.units,
          revenue: Number(disp(val.revInc).toFixed(2)),
          cost: Number(val.cost.toFixed(2)),
          fees: Number(val.fees.toFixed(2)),
          grossProfit: gp !== null ? Number(gp.toFixed(2)) : null,
          grossMarginPct: marginPct !== null ? Number(marginPct.toFixed(1)) : null,
          contributionPct: Number(contrib.toFixed(1)),
        };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [
    filteredMonthly,
    filteredOrders,
    fiscal,
    productMap,
    brandMap,
    categoryMap,
    vatMode,
    settings.vatRate,
    hasCostData,
  ]);

  const topSellers = useMemo(() => skuRows.slice(0, 5), [skuRows]);
  const bottomSellers = useMemo(
    () => [...skuRows].sort((a, b) => a.revenue - b.revenue).slice(0, 5),
    [skuRows]
  );

  const skuColumns = useMemo<DataTableColumnDef<SkuFinancialRow>[]>(
    () => [
      {
        accessorKey: 'sku',
        header: 'SKU',
        cell: (info) => (
          <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'title',
        header: 'Product',
        cell: (info) => (
          <span className="text-xs font-medium text-slate-900 dark:text-white max-w-[220px] truncate block">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'brandName',
        header: 'Brand',
        cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'unitsSold',
        header: 'Units Sold',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">
            {Number(info.getValue()).toLocaleString('en-ZA')}
          </span>
        ),
      },
      {
        accessorKey: 'revenue',
        header: `Revenue (${vatMode})`,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums font-medium">
            {formatZar(Number(info.getValue()))}
          </span>
        ),
      },
      {
        accessorKey: 'cost',
        header: 'COGS',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {hasCostData ? formatZar(Number(info.getValue())) : 'N/A'}
          </span>
        ),
      },
      {
        accessorKey: 'fees',
        header: 'Channel Fees',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatZar(Number(info.getValue()))}
          </span>
        ),
      },
      {
        accessorKey: 'grossProfit',
        header: 'Gross Profit',
        cell: (info) => {
          const val = info.getValue() as number | null;
          if (val === null) return <span className="font-mono text-xs text-slate-400">N/A</span>;
          return (
            <span
              className={`font-mono text-xs tabular-nums font-semibold ${
                val >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatZar(val)}
            </span>
          );
        },
      },
      {
        accessorKey: 'grossMarginPct',
        header: 'GP %',
        cell: (info) => {
          const pct = info.getValue() as number | null;
          if (pct === null) return <span className="font-mono text-xs text-slate-400">N/A</span>;
          return (
            <span
              className={`font-mono text-xs tabular-nums ${
                pct < settings.marginWarningPct
                  ? 'text-red-600 dark:text-red-400 font-semibold'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {pct.toFixed(1)}%
            </span>
          );
        },
      },
      {
        accessorKey: 'contributionPct',
        header: 'Contrib %',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
            {Number(info.getValue()).toFixed(1)}%
          </span>
        ),
      },
    ],
    [vatMode, settings.marginWarningPct, hasCostData]
  );

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="h-72 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Quick SKU filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Sales &amp; Margin Performance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Universal SKU sales aggregation across marketplaces · {vatMode === 'INC' ? 'Inc VAT' : 'Ex VAT'} · FY{fiscal.fiscalYear}
          </p>
        </div>

        <input
          type="text"
          value={skuSearch}
          onChange={(e) => setSkuSearch(e.target.value)}
          placeholder="Filter by SKU or title..."
          className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md w-56"
        />
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Sales Latest Day ({metrics.latestDay})
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatZar(disp(metrics.salesToday), { decimals: 0 })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Sales MTD</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatZar(disp(metrics.salesMtd), { decimals: 0 })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Revenue (FYTD)</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatZar(disp(metrics.salesYtd), { decimals: 0 })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Units Sold</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.unitsYtd.toLocaleString('en-ZA')}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Gross Profit
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {metrics.grossProfitOrders === null
              ? 'N/A'
              : formatZar(metrics.grossProfitOrders)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            {metrics.grossMarginPct === null
              ? 'Requires cost data'
              : `${metrics.grossMarginPct.toFixed(1)}% net GP`}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Sales Velocity</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.salesVelocity.toFixed(1)}/d
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {settings.salesWindowDays}d trailing window
          </div>
        </div>
      </div>

      {!hasSalesData ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            No sales transactions found.
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            No sales data available. Upload marketplace sales spreadsheets to populate revenue trends, channel split, and SKU margin performance.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onOpenUpload?.('sales')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Sales
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Charts: Trends + Marketplace Split */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Sales Revenue &amp; Unit Velocity Trend
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Trailing 12 months ({vatMode})
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} stroke="#64748b" />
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
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Revenue"
                      stroke="#2563eb"
                      fill="#2563eb"
                      fillOpacity={0.18}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Marketplace Split &amp; Contribution
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  FYTD turnover across configured channels ({vatMode})
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={channelSplit} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="channel" tick={{ fontSize: 11 }} stroke="#64748b" />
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
                    <Bar dataKey="revenue" name="FYTD Revenue" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Top Sellers vs Bottom Sellers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Top Performing SKUs
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {topSellers.map((s) => (
                  <div key={s.sku} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {s.sku}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="text-slate-900 dark:text-white truncate">{s.title}</span>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatZar(s.revenue)}
                      </span>
                      <span className="ml-2 text-slate-500">({s.contributionPct}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Slowest Moving SKUs
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {bottomSellers.map((s) => (
                  <div key={s.sku} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {s.sku}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="text-slate-900 dark:text-white truncate">{s.title}</span>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatZar(s.revenue)}
                      </span>
                      <span className="ml-2 text-slate-500">{s.unitsSold} units</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* SKU Financial & Margin Table */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              SKU Financial Ledger (Revenue · Cost · Gross Profit · Margin % · Contribution %)
            </h3>
            <DataTable
              data={skuRows}
              columns={skuColumns}
              exportFileName="sku_sales_financials"
              searchPlaceholder="Filter SKUs, brands, or titles..."
              maxHeight={420}
            />
          </section>
        </>
      )}
    </div>
  );
};
