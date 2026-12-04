import React, { useMemo } from 'react';
import {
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
import { adjustForVatDisplay, formatZar, isRevenueOrder } from '../lib/business-rules';
import { Upload } from 'lucide-react';
import { DataTable, DataTableColumnDef } from './DataTable';
import type { UploadModuleType } from './DataImportsView';

interface ReturnsDashboardProps {
  onOpenUpload?: (mod: UploadModuleType) => void;
}

interface ProductReturnAgg extends Record<string, unknown> {
  sku: string;
  title: string;
  brandName: string;
  qtyReturned: number;
  returnValue: number;
  unitsSold: number;
  returnRatePct: number;
  topReason: string;
}

interface ReturnLogRow extends Record<string, unknown> {
  rrn: string;
  orderId: string;
  requestDate: string;
  sku: string;
  title: string;
  channelName: string;
  reason: string;
  qtyRequested: number;
  qtyAccepted: number;
  returnValue: number;
  status: string;
}

export const ReturnsDashboard: React.FC<ReturnsDashboardProps> = ({ onOpenUpload }) => {
  const { state, loading, vatMode, filters } = useWorkspace();
  const { settings } = state;

  const productMap = useMemo(
    () => new Map(state.products.map((p) => [p.stdCode, p])),
    [state.products]
  );
  const brandMap = useMemo(
    () => new Map(state.brands.map((b) => [b.id, b.name])),
    [state.brands]
  );
  const channelMap = useMemo(
    () => new Map(state.channels.map((c) => [c.id, c.name])),
    [state.channels]
  );

  const disp = (incVat: number) =>
    adjustForVatDisplay(incVat, vatMode, settings.vatRate);

  const filteredReturns = useMemo(() => {
    const childCats =
      filters.categoryId === 'ALL'
        ? []
        : state.categories
            .filter((c) => c.parentId === filters.categoryId)
            .map((c) => c.id);

    return state.returns.filter((r) => {
      if (filters.channelId !== 'ALL' && r.channelId !== filters.channelId) return false;
      const prod = productMap.get(r.productId);
      if (filters.brandId !== 'ALL' && prod?.brandId !== filters.brandId) return false;
      if (
        filters.categoryId !== 'ALL' &&
        prod?.categoryId !== filters.categoryId &&
        (!prod || !childCats.includes(prod.categoryId))
      ) {
        return false;
      }
      return true;
    });
  }, [state.returns, state.categories, filters, productMap]);

  const skuUnitsSoldMap = useMemo(() => {
    const map = new Map<string, number>();
    state.monthlySales.forEach((m) => {
      if (filters.channelId !== 'ALL' && m.channelId !== filters.channelId) return;
      map.set(m.productId, (map.get(m.productId) ?? 0) + m.units);
    });
    state.orders.forEach((o) => {
      if (!isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)) return;
      if (filters.channelId !== 'ALL' && o.channelId !== filters.channelId) return;
      map.set(o.productId, (map.get(o.productId) ?? 0) + o.qty);
    });
    return map;
  }, [state.monthlySales, state.orders, filters.channelId, settings.excludedSaleStatuses]);

  const kpis = useMemo(() => {
    const acceptedQty = filteredReturns.reduce((s, r) => s + r.qtyAccepted, 0);
    const requestedQty = filteredReturns.reduce((s, r) => s + r.qtyRequested, 0);
    const returnValueInc = filteredReturns.reduce((s, r) => {
      const price = productMap.get(r.productId)?.rrpIncVat ?? 0;
      return s + r.qtyAccepted * price;
    }, 0);

    let totalUnitsSold = 0;
    skuUnitsSoldMap.forEach((u) => {
      totalUnitsSold += u;
    });

    const returnRatePct =
      totalUnitsSold > 0 ? Number(((acceptedQty / totalUnitsSold) * 100).toFixed(2)) : 0;

    const reasonCounts = new Map<string, number>();
    filteredReturns.forEach((r) => {
      reasonCounts.set(r.reason, (reasonCounts.get(r.reason) ?? 0) + r.qtyAccepted);
    });
    const topReason =
      Array.from(reasonCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';

    return {
      acceptedQty,
      requestedQty,
      returnValueInc,
      returnRatePct,
      topReason,
    };
  }, [filteredReturns, productMap, skuUnitsSoldMap]);

  // Reasons chart
  const reasonChart = useMemo(() => {
    const map = new Map<string, number>();
    filteredReturns.forEach((r) => {
      map.set(r.reason, (map.get(r.reason) ?? 0) + r.qtyAccepted);
    });
    return Array.from(map.entries())
      .map(([reason, units]) => ({ reason, units }))
      .sort((a, b) => b.units - a.units);
  }, [filteredReturns]);

  // Trends chart (by YYYY-MM)
  const trendChart = useMemo(() => {
    const map = new Map<string, { units: number; value: number }>();
    filteredReturns.forEach((r) => {
      const month = r.requestDate.slice(0, 7);
      const price = productMap.get(r.productId)?.rrpIncVat ?? 0;
      const cur = map.get(month) ?? { units: 0, value: 0 };
      map.set(month, {
        units: cur.units + r.qtyAccepted,
        value: cur.value + Math.round(disp(r.qtyAccepted * price)),
      });
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({ month, units: v.units, value: v.value }));
  }, [filteredReturns, productMap, vatMode, settings.vatRate]);

  // Marketplace Return Comparison
  const marketplaceComparison = useMemo(() => {
    const retByChannel = new Map<string, { units: number; val: number }>();
    const soldByChannel = new Map<string, number>();

    filteredReturns.forEach((r) => {
      const price = productMap.get(r.productId)?.rrpIncVat ?? 0;
      const cur = retByChannel.get(r.channelId) ?? { units: 0, val: 0 };
      retByChannel.set(r.channelId, {
        units: cur.units + r.qtyAccepted,
        val: cur.val + r.qtyAccepted * price,
      });
    });

    state.orders.forEach((o) => {
      if (!isRevenueOrder(o.saleStatus, settings.excludedSaleStatuses)) return;
      soldByChannel.set(o.channelId, (soldByChannel.get(o.channelId) ?? 0) + o.qty);
    });

    return state.channels
      .filter((c) => filters.channelId === 'ALL' || c.id === filters.channelId)
      .map((ch) => {
        const ret = retByChannel.get(ch.id) ?? { units: 0, val: 0 };
        const sold = Math.max(1, soldByChannel.get(ch.id) ?? 0);
        return {
          channel: ch.name,
          returnedUnits: ret.units,
          returnValue: Math.round(disp(ret.val)),
          returnRatePct: Number(((ret.units / sold) * 100).toFixed(2)),
        };
      });
  }, [
    state.channels,
    state.orders,
    filteredReturns,
    productMap,
    filters.channelId,
    settings.excludedSaleStatuses,
    vatMode,
    settings.vatRate,
  ]);

  const mostReturnedProducts = useMemo<ProductReturnAgg[]>(() => {
    const map = new Map<
      string,
      { qty: number; val: number; reasons: Map<string, number> }
    >();
    filteredReturns.forEach((r) => {
      const price = productMap.get(r.productId)?.rrpIncVat ?? 0;
      const cur = map.get(r.productId) ?? { qty: 0, val: 0, reasons: new Map() };
      cur.qty += r.qtyAccepted;
      cur.val += r.qtyAccepted * price;
      cur.reasons.set(r.reason, (cur.reasons.get(r.reason) ?? 0) + r.qtyAccepted);
      map.set(r.productId, cur);
    });

    return Array.from(map.entries())
      .map(([sku, val]) => {
        const prod = productMap.get(sku);
        const sold = skuUnitsSoldMap.get(sku) ?? 0;
        const topReason =
          Array.from(val.reasons.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Other';
        return {
          sku,
          title: prod?.title ?? sku,
          brandName: prod ? brandMap.get(prod.brandId) ?? 'Unassigned' : 'Unassigned',
          qtyReturned: val.qty,
          returnValue: Number(disp(val.val).toFixed(2)),
          unitsSold: sold,
          returnRatePct: sold > 0 ? Number(((val.qty / sold) * 100).toFixed(2)) : 0,
          topReason,
        };
      })
      .sort((a, b) => b.qtyReturned - a.qtyReturned);
  }, [filteredReturns, productMap, brandMap, skuUnitsSoldMap, vatMode, settings.vatRate]);

  const returnLogRows = useMemo<ReturnLogRow[]>(
    () =>
      filteredReturns.map((r) => {
        const prod = productMap.get(r.productId);
        const val = r.qtyAccepted * (prod?.rrpIncVat ?? 0);
        return {
          rrn: r.rrn,
          orderId: r.orderId,
          requestDate: r.requestDate,
          sku: r.productId,
          title: prod?.title ?? r.productId,
          channelName: channelMap.get(r.channelId) ?? r.channelId,
          reason: r.reason,
          qtyRequested: r.qtyRequested,
          qtyAccepted: r.qtyAccepted,
          returnValue: Number(disp(val).toFixed(2)),
          status: r.status,
        };
      }),
    [filteredReturns, productMap, channelMap, vatMode, settings.vatRate]
  );

  const productCols = useMemo<DataTableColumnDef<ProductReturnAgg>[]>(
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
          <span className="text-xs font-medium text-slate-900 dark:text-white">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'qtyReturned',
        header: 'Accepted Returns',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums font-semibold">
            {Number(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'returnValue',
        header: `Return Value (${vatMode})`,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">
            {formatZar(Number(info.getValue()))}
          </span>
        ),
      },
      {
        accessorKey: 'returnRatePct',
        header: 'Return Rate %',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
            {Number(info.getValue()).toFixed(2)}%
          </span>
        ),
      },
      {
        accessorKey: 'topReason',
        header: 'Primary Reason',
        cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
      },
    ],
    [vatMode]
  );

  const logCols = useMemo<DataTableColumnDef<ReturnLogRow>[]>(
    () => [
      {
        accessorKey: 'rrn',
        header: 'Return Ref',
        cell: (info) => <span className="font-mono text-xs">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'requestDate',
        header: 'Date',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'sku',
        header: 'SKU',
        cell: (info) => (
          <span className="font-mono text-xs font-semibold">{String(info.getValue())}</span>
        ),
      },
      {
        accessorKey: 'channelName',
        header: 'Marketplace',
        cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'reason',
        header: 'Reason',
        cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'qtyAccepted',
        header: 'Qty',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">{Number(info.getValue())}</span>
        ),
      },
      {
        accessorKey: 'returnValue',
        header: `Value (${vatMode})`,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">
            {formatZar(Number(info.getValue()))}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: (info) => <span className="text-xs font-medium">{String(info.getValue())}</span>,
      },
    ],
    [vatMode]
  );

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
          Returns &amp; Quality Analytics
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Return rate %, credited value, defect reasons, monthly trend, and marketplace quality comparison
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Overall Return Rate</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {kpis.returnRatePct.toFixed(2)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Accepted returns / units sold</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Return Value ({vatMode})
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
            {formatZar(disp(kpis.returnValueInc))}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {kpis.acceptedQty} accepted · {kpis.requestedQty} requested
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Top Return Reason</div>
          <div className="text-lg font-semibold text-slate-900 dark:text-white mt-1 truncate">
            {kpis.topReason}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Primary root cause</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Returned SKUs</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {mostReturnedProducts.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Distinct SKUs with claims</div>
        </div>
      </div>

      {state.returns.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            No returns imported.
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Upload marketplace returns files to analyse defect reasons, return rate %, and credited value by channel.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onOpenUpload?.('returns')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Returns
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Return Reasons Breakdown
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reasonChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="reason" tick={{ fontSize: 10 }} stroke="#64748b" />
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
                    <Bar dataKey="units" name="Returned Units" fill="#dc2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Monthly Return Trends
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                    <Bar dataKey="value" name="Return Value" fill="#d97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Marketplace Return Comparison
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={marketplaceComparison} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="channel" tick={{ fontSize: 10 }} stroke="#64748b" />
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
                    <Bar dataKey="returnedUnits" name="Units Returned" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Most Returned Products */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Most Returned Products
            </h3>
            <DataTable
              data={mostReturnedProducts}
              columns={productCols}
              exportFileName="most_returned_products"
              searchPlaceholder="Filter SKU or reason..."
              maxHeight={300}
            />
          </section>

          {/* Return Claim Log */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Returns Authorization Log (RRN)
            </h3>
            <DataTable
              data={returnLogRows}
              columns={logCols}
              exportFileName="returns_ledger_rrn"
              searchPlaceholder="Filter RRN, SKU, or reason..."
              maxHeight={320}
            />
          </section>
        </>
      )}
    </div>
  );
};
