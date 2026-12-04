import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle } from 'lucide-react';
import { ComputedProductReplenRow } from '../lib/replenishment-engine';
import { AppSettings, Location } from '../lib/types';
import { formatZar } from '../lib/business-rules';

interface StockReplenChartsProps {
  rows: ComputedProductReplenRow[];
  dcLocations: Location[];
  monthColumns: string[];
  settings: AppSettings;
  onSelectProduct: (row: ComputedProductReplenRow) => void;
}

export const StockReplenCharts: React.FC<StockReplenChartsProps> = ({
  rows,
  dcLocations,
  monthColumns,
  settings,
  onSelectProduct,
}) => {
  const [heatmapMode, setHeatmapMode] = useState<'category' | 'product'>('category');
  const [selectedProdCode, setSelectedProdCode] = useState<string>(
    rows[0]?.stdCode ?? ''
  );

  const selectedProduct = useMemo(
    () => rows.find((r) => r.stdCode === selectedProdCode) ?? rows[0] ?? null,
    [rows, selectedProdCode]
  );

  // 1. Heat-map data (Category x DC or Urgent Products x DC)
  const categoryHeatmap = useMemo(() => {
    const catMap = new Map<
      string,
      { name: string; byDc: Record<string, { sum: number; count: number }> }
    >();
    rows.forEach((r) => {
      const entry = catMap.get(r.categoryId) ?? { name: r.categoryName, byDc: {} };
      dcLocations.forEach((dc) => {
        const cell = r.perDc[dc.id];
        if (!cell || cell.daysCover === 'no sales') return;
        const dcStat = entry.byDc[dc.id] ?? { sum: 0, count: 0 };
        dcStat.sum += cell.daysCover;
        dcStat.count += 1;
        entry.byDc[dc.id] = dcStat;
      });
      catMap.set(r.categoryId, entry);
    });
    return Array.from(catMap.values()).map((c) => {
      const cells: Record<string, number | null> = {};
      dcLocations.forEach((dc) => {
        const stat = c.byDc[dc.id];
        cells[dc.id] = stat && stat.count > 0 ? Number((stat.sum / stat.count).toFixed(1)) : null;
      });
      return { label: c.name, row: undefined as ComputedProductReplenRow | undefined, cells };
    });
  }, [rows, dcLocations]);

  const productHeatmap = useMemo(() => {
    return rows.slice(0, 10).map((r) => {
      const cells: Record<string, number | null> = {};
      dcLocations.forEach((dc) => {
        const c = r.perDc[dc.id]?.daysCover;
        cells[dc.id] = typeof c === 'number' ? c : null;
      });
      return { label: `${r.stdCode} · ${r.title}`, row: r, cells };
    });
  }, [rows, dcLocations]);

  const getHeatCellStyle = (days: number | null) => {
    if (days === null) {
      return 'bg-slate-100 dark:bg-slate-800 text-slate-400';
    }
    if (days < settings.lowCoverAlertDays) {
      return 'bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-200 font-semibold';
    }
    if (days < settings.replenishTriggerDays) {
      return 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-semibold';
    }
    if (days > settings.hardCoverCapDays) {
      return 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-200 font-semibold';
    }
    return 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 font-semibold';
  };

  // 2. Top 10 lowest cover among best sellers
  const top10BestSellersLowCover = useMemo(() => {
    return [...rows]
      .filter((r) => r.dailyRos > 0 && r.daysCover !== 'no sales')
      .sort((a, b) => {
        // Weight toward top sellers (Class A / high ROS) with low cover
        const aScore = (a.abcClass === 'A' ? 0 : 100) + Number(a.daysCover);
        const bScore = (b.abcClass === 'A' ? 0 : 100) + Number(b.daysCover);
        return aScore - bScore;
      })
      .slice(0, 10)
      .map((r) => ({
        stdCode: r.stdCode,
        label: `${r.stdCode} (${r.dailyRos}/d)`,
        daysCover: typeof r.daysCover === 'number' ? r.daysCover : 0,
        coverStatus: r.coverStatus,
        row: r,
      }));
  }, [rows]);

  // 3. Stock vs sales trend for selected product (18 months)
  const stockVsSalesTrend = useMemo(() => {
    if (!selectedProduct) return [];
    const totalCombinedStock =
      selectedProduct.ownWarehouseAvailable +
      selectedProduct.totalChannelSoh +
      selectedProduct.totalChannelOnWay;
    return monthColumns.map((m) => ({
      month: m.slice(2),
      units: selectedProduct.monthlyUnits[m] ?? 0,
      combinedStock: totalCombinedStock,
      warehouseStock: selectedProduct.ownWarehouseAvailable,
    }));
  }, [selectedProduct, monthColumns]);

  // 4. Own Warehouse vs Channel Stock vs Coming (stacked bar by category)
  const categoryStockStack = useMemo(() => {
    const map = new Map<
      string,
      { category: string; warehouseSoh: number; channelSoh: number; coming: number }
    >();
    rows.forEach((r) => {
      const cur = map.get(r.categoryId) ?? {
        category: r.categoryName,
        warehouseSoh: 0,
        channelSoh: 0,
        coming: 0,
      };
      cur.warehouseSoh += Math.max(0, r.ownWarehouseAvailable);
      cur.channelSoh += Math.max(0, r.totalChannelSoh);
      cur.coming += Math.max(0, r.comingOnOrder + r.totalChannelOnWay);
      map.set(r.categoryId, cur);
    });
    return Array.from(map.values());
  }, [rows]);

  // 5. ABC (Pareto) breakdown + Class A low-stock flags
  const abcStats = useMemo(() => {
    const groups: Array<{
      abcClass: 'A' | 'B' | 'C';
      skus: number;
      revenue: number;
      criticalOrLow: number;
      healthyOrOver: number;
    }> = [
      { abcClass: 'A', skus: 0, revenue: 0, criticalOrLow: 0, healthyOrOver: 0 },
      { abcClass: 'B', skus: 0, revenue: 0, criticalOrLow: 0, healthyOrOver: 0 },
      { abcClass: 'C', skus: 0, revenue: 0, criticalOrLow: 0, healthyOrOver: 0 },
    ];
    rows.forEach((r) => {
      const g = groups.find((x) => x.abcClass === r.abcClass)!;
      g.skus++;
      g.revenue += r.allTimeRevenue;
      if (r.coverStatus === 'critical' || r.coverStatus === 'warning') {
        g.criticalOrLow++;
      } else {
        g.healthyOrOver++;
      }
    });
    return groups;
  }, [rows]);

  const classALowRows = useMemo(
    () => rows.filter((r) => r.abcLowStockFlag),
    [rows]
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Heat-Map of Days Cover */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Days Cover Heat-Map by DC
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Red &lt;{settings.lowCoverAlertDays}d · Amber &lt;{settings.replenishTriggerDays}d · Green healthy · Blue &gt;{settings.hardCoverCapDays}d
              </p>
            </div>
            <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setHeatmapMode('category')}
                className={`px-2.5 py-1 text-xs font-medium rounded ${
                  heatmapMode === 'category'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                By Category
              </button>
              <button
                type="button"
                onClick={() => setHeatmapMode('product')}
                className={`px-2.5 py-1 text-xs font-medium rounded ${
                  heatmapMode === 'product'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                Top 10 Urgent
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 text-left font-medium">
                    {heatmapMode === 'category' ? 'Category' : 'Product'}
                  </th>
                  {dcLocations.map((dc) => (
                    <th key={dc.id} className="py-2 px-2 text-center font-mono font-semibold">
                      {dc.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(heatmapMode === 'category' ? categoryHeatmap : productHeatmap).map((item) => (
                  <tr key={item.label}>
                    <td className="py-1.5 pr-3 font-medium text-slate-800 dark:text-slate-200 max-w-[190px] truncate">
                      {item.row ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (item.row) onSelectProduct(item.row);
                          }}
                          className="hover:text-blue-600 text-left truncate w-full"
                        >
                          {item.label}
                        </button>
                      ) : (
                        item.label
                      )}
                    </td>
                    {dcLocations.map((dc) => {
                      const val = item.cells[dc.id];
                      return (
                        <td key={dc.id} className="p-1">
                          <div
                            className={`rounded px-2 py-1.5 text-center font-mono tabular-nums ${getHeatCellStyle(
                              val
                            )}`}
                          >
                            {val === null ? '—' : `${val}d`}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Chart 2: Top 10 Lowest Cover Among Best Sellers */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Top 10 Lowest Cover Among Best Sellers
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              High-velocity Class A &amp; B lines closest to DC stockout
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={top10BestSellersLowCover}
                margin={{ top: 4, right: 20, left: 24, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis type="number" tick={{ fontSize: 11 }} stroke="#64748b" unit="d" />
                <YAxis
                  dataKey="label"
                  type="category"
                  width={130}
                  tick={{ fontSize: 11 }}
                  stroke="#64748b"
                />
                <Tooltip
                  formatter={(value) => [`${value} days cover`, 'Cover']}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="daysCover" radius={[0, 4, 4, 0]}>
                  {top10BestSellersLowCover.map((entry) => (
                    <Cell
                      key={entry.stdCode}
                      fill={
                        entry.coverStatus === 'critical'
                          ? '#dc2626'
                          : entry.coverStatus === 'warning'
                          ? '#d97706'
                          : '#16a34a'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Chart 3: Stock vs Sales Trend for Selected Product */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Stock vs Monthly Sales Trend
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                18-month demand velocity against current warehouse + channel stock
              </p>
            </div>
            <select
              aria-label="Select product for stock vs sales trend"
              value={selectedProduct?.stdCode ?? ''}
              onChange={(e) => setSelectedProdCode(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md max-w-[220px]"
            >
              {rows.map((r) => (
                <option key={r.stdCode} value={r.stdCode}>
                  {r.stdCode} — {r.title}
                </option>
              ))}
            </select>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={stockVsSalesTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="units" name="Monthly Units Sold" fill="#2563eb" radius={[3, 3, 0, 0]} />
                <Line
                  type="monotone"
                  dataKey="combinedStock"
                  name="Total Stock + On Way"
                  stroke="#16a34a"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="warehouseStock"
                  name="Own Warehouse Avail"
                  stroke="#d97706"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Chart 4: Own Warehouse vs Channel Stock vs Coming */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Own Warehouse vs Channel Stock vs Coming
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total inventory units across supply nodes by category
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryStockStack}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="category" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="warehouseSoh" name="Own Warehouse Avail" stackId="a" fill="#2563eb" />
                <Bar dataKey="channelSoh" name="Channel DC SOH" stackId="a" fill="#16a34a" />
                <Bar dataKey="coming" name="Coming / On Order" stackId="a" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Chart 5: ABC Pareto Inventory Health */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              ABC (Pareto) Stock Protection
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Class A (top 80% revenue) products must stay protected above trigger cover; low Class A SKUs are flagged first.
            </p>
          </div>
          {classALowRows.length > 0 && (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              {classALowRows.length} Class A hero SKU(s) low on stock
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-center">
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={abcStats}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="abcClass" tick={{ fontSize: 12 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="criticalOrLow" name="Critical / Low" stackId="s" fill="#dc2626" />
                <Bar dataKey="healthyOrOver" name="Healthy / Overstock" stackId="s" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="lg:col-span-2 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {abcStats.map((g) => (
              <div
                key={g.abcClass}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                    Class {g.abcClass}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {g.skus} SKUs · {formatZar(g.revenue, { compact: true })} cumulative sales
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span
                    className={
                      g.criticalOrLow > 0
                        ? 'text-red-600 dark:text-red-400 font-semibold'
                        : 'text-slate-400'
                    }
                  >
                    {g.criticalOrLow} low/critical
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">/</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {g.healthyOrOver} protected
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
