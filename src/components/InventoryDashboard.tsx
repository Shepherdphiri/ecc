import React, { useMemo } from 'react';
import { useWorkspace } from '../lib/store';
import { computeStockReplenCommand } from '../lib/replenishment-engine';
import { formatZar } from '../lib/business-rules';
import { DataTable, DataTableColumnDef } from './DataTable';

import type { UploadModuleType } from './DataImportsView';
import { Upload } from 'lucide-react';

interface InventoryDashboardProps {
  onOpenUpload?: (mod: UploadModuleType) => void;
}

interface InventoryLedgerRow extends Record<string, unknown> {
  sku: string;
  title: string;
  brandName: string;
  categoryName: string;
  currentStock: number;
  reservedStock: number;
  availableStock: number;
  inboundStock: number;
  stockValue: number;
  dailyRos: number;
  daysCover: string;
  weeksCover: string;
  urgency: string;
  excessUnits: number;
}

interface CostAuditRow extends Record<string, unknown> {
  id: string;
  sku: string;
  title: string;
  cost: number;
  effectiveDate: string;
  sourceFilename: string;
}

export const InventoryDashboard: React.FC<InventoryDashboardProps> = ({ onOpenUpload }) => {
  const { state, loading, filters } = useWorkspace();

  const summary = useMemo(
    () =>
      computeStockReplenCommand(
        state,
        filters.channelId === 'ALL' ? undefined : filters.channelId
      ),
    [state, filters.channelId]
  );

  const productMap = useMemo(
    () => new Map(state.products.map((p) => [p.stdCode, p])),
    [state.products]
  );

  const ledgerRows = useMemo<InventoryLedgerRow[]>(() => {
    const childCatIds =
      filters.categoryId === 'ALL'
        ? []
        : state.categories
            .filter((c) => c.parentId === filters.categoryId)
            .map((c) => c.id);

    // When sales history does not yet exist, still allow viewing raw uploaded SOH by SKU
    if (summary.rows.length === 0 && state.stockSnapshots.length > 0) {
      const skuGroup = new Map<
        string,
        { currentStock: number; reservedStock: number; inboundStock: number }
      >();
      state.stockSnapshots.forEach((snap) => {
        if (filters.locationId !== 'ALL' && snap.locationId !== filters.locationId) return;
        const cur = skuGroup.get(snap.productId) ?? {
          currentStock: 0,
          reservedStock: 0,
          inboundStock: 0,
        };
        cur.currentStock += snap.onHand;
        cur.reservedStock += snap.committed;
        cur.inboundStock += snap.inbound + snap.onOrder;
        skuGroup.set(snap.productId, cur);
      });

      return Array.from(skuGroup.entries())
        .map(([sku, agg]) => {
          const prod = productMap.get(sku);
          const availableStock = Math.max(0, agg.currentStock - agg.reservedStock);
          const stockValue = Number((Math.max(0, agg.currentStock) * (prod?.cost ?? 0)).toFixed(2));
          return {
            sku,
            title: prod?.title ?? sku,
            brandName: prod?.brandId || 'Unassigned',
            categoryName: prod?.categoryId || 'Uncategorized',
            currentStock: agg.currentStock,
            reservedStock: agg.reservedStock,
            availableStock,
            inboundStock: agg.inboundStock,
            stockValue,
            dailyRos: 0,
            daysCover: 'No sales',
            weeksCover: 'No sales',
            urgency: 'Healthy',
            excessUnits: 0,
          };
        })
        .filter((row) => {
          const prod = productMap.get(row.sku);
          if (filters.brandId !== 'ALL' && prod?.brandId !== filters.brandId) return false;
          if (
            filters.categoryId !== 'ALL' &&
            prod?.categoryId !== filters.categoryId &&
            (!prod || !childCatIds.includes(prod.categoryId))
          ) {
            return false;
          }
          return true;
        });
    }

    return summary.rows
      .filter((r) => {
        if (filters.brandId !== 'ALL' && r.brandId !== filters.brandId) return false;
        if (
          filters.categoryId !== 'ALL' &&
          r.categoryId !== filters.categoryId &&
          !childCatIds.includes(r.categoryId)
        ) {
          return false;
        }
        return true;
      })
      .map((r) => {
        // Respect location filter if chosen
        let currentStock = r.ownWarehouseSoh + r.totalChannelSoh;
        let reservedStock = r.ownWarehouseCommitted;
        let inboundStock = r.comingOnOrder + r.totalChannelOnWay;

        if (filters.locationId !== 'ALL') {
          const locSnap = state.stockSnapshots.find(
            (s) => s.productId === r.stdCode && s.locationId === filters.locationId
          );
          currentStock = locSnap?.onHand ?? 0;
          reservedStock = locSnap?.committed ?? 0;
          inboundStock = (locSnap?.inbound ?? 0) + (locSnap?.onOrder ?? 0);
        }

        const availableStock = Math.max(0, currentStock - reservedStock);
        const stockValue = Number((Math.max(0, currentStock) * r.cost).toFixed(2));
        const capUnits = Math.ceil(r.dailyRos * state.settings.hardCoverCapDays);
        const excessUnits =
          r.coverStatus === 'overstock' ? Math.max(0, availableStock - capUnits) : 0;

        return {
          sku: r.stdCode,
          title: r.title,
          brandName: r.brandName,
          categoryName: r.categoryName,
          currentStock,
          reservedStock,
          availableStock,
          inboundStock,
          stockValue,
          dailyRos: r.dailyRos,
          daysCover: r.daysCover === 'no sales' ? 'No sales' : `${r.daysCover}d`,
          weeksCover: r.weeksCover === 'no sales' ? 'No sales' : `${r.weeksCover}w`,
          urgency: r.urgency,
          excessUnits,
        };
      });
  }, [
    summary.rows,
    productMap,
    filters.brandId,
    filters.categoryId,
    filters.locationId,
    state.categories,
    state.stockSnapshots,
    state.settings.hardCoverCapDays,
  ]);

  const kpis = useMemo(() => {
    const currentStock = ledgerRows.reduce((s, r) => s + Math.max(0, r.currentStock), 0);
    const availableStock = ledgerRows.reduce((s, r) => s + r.availableStock, 0);
    const reservedStock = ledgerRows.reduce((s, r) => s + r.reservedStock, 0);
    const stockValue = ledgerRows.reduce((s, r) => s + r.stockValue, 0);

    const coverNums = ledgerRows
      .map((r) => (r.daysCover === 'No sales' ? null : parseFloat(r.daysCover)))
      .filter((n): n is number => n !== null && !Number.isNaN(n));
    const avgDaysCover =
      coverNums.length > 0
        ? Number((coverNums.reduce((a, b) => a + b, 0) / coverNums.length).toFixed(1))
        : 0;
    const avgWeeksCover = Number((avgDaysCover / 7).toFixed(1));

    return {
      currentStock,
      availableStock,
      reservedStock,
      stockValue,
      avgDaysCover,
      avgWeeksCover,
    };
  }, [ledgerRows]);

  const stockRiskItems = useMemo(
    () =>
      ledgerRows
        .filter((r) => r.urgency === 'Critical' || r.urgency === 'Urgent')
        .slice(0, 6),
    [ledgerRows]
  );

  const overstockItems = useMemo(
    () =>
      ledgerRows
        .filter((r) => r.excessUnits > 0)
        .sort((a, b) => b.excessUnits - a.excessUnits)
        .slice(0, 6),
    [ledgerRows]
  );

  const costAuditRows = useMemo<CostAuditRow[]>(() => {
    return (state.costHistory ?? []).map((c) => ({
      id: c.id,
      sku: c.sku,
      title: productMap.get(c.sku)?.title ?? c.sku,
      cost: c.cost,
      effectiveDate: c.effectiveDate,
      sourceFilename: c.sourceFilename ?? 'Uploaded Cost Record',
    }));
  }, [state.costHistory, productMap]);

  const ledgerColumns = useMemo<DataTableColumnDef<InventoryLedgerRow>[]>(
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
        accessorKey: 'currentStock',
        header: 'Current Stock',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">
            {Number(info.getValue()).toLocaleString('en-ZA')}
          </span>
        ),
      },
      {
        accessorKey: 'availableStock',
        header: 'Available',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums font-semibold">
            {Number(info.getValue()).toLocaleString('en-ZA')}
          </span>
        ),
      },
      {
        accessorKey: 'reservedStock',
        header: 'Reserved',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {Number(info.getValue()).toLocaleString('en-ZA')}
          </span>
        ),
      },
      {
        accessorKey: 'inboundStock',
        header: 'Inbound',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {Number(info.getValue()).toLocaleString('en-ZA')}
          </span>
        ),
      },
      {
        accessorKey: 'stockValue',
        header: 'Stock Value (Cost)',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums font-medium">
            {formatZar(Number(info.getValue()))}
          </span>
        ),
      },
      {
        accessorKey: 'daysCover',
        header: 'Days Cover',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">{String(info.getValue())}</span>
        ),
      },
      {
        accessorKey: 'weeksCover',
        header: 'Weeks Cover',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'urgency',
        header: 'Urgency',
        cell: (info) => {
          const u = String(info.getValue());
          const cls =
            u === 'Critical'
              ? 'text-red-600 dark:text-red-400 font-semibold'
              : u === 'Urgent'
              ? 'text-amber-600 dark:text-amber-400 font-semibold'
              : u === 'Medium'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-emerald-600 dark:text-emerald-400';
          return <span className={`text-xs ${cls}`}>{u}</span>;
        },
      },
    ],
    []
  );

  const costAuditColumns = useMemo<DataTableColumnDef<CostAuditRow>[]>(
    () => [
      {
        accessorKey: 'sku',
        header: 'SKU',
        cell: (info) => (
          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'title',
        header: 'Product',
        cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'cost',
        header: 'Landing Cost (Ex VAT)',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums font-semibold">
            {formatZar(Number(info.getValue()))}
          </span>
        ),
      },
      {
        accessorKey: 'effectiveDate',
        header: 'Effective Date',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'sourceFilename',
        header: 'Source Feed',
        cell: (info) => (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {String(info.getValue())}
          </span>
        ),
      },
    ],
    []
  );

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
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
          Inventory Valuation &amp; Cover Health
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Stock on hand, committed reserves, inbound transit, cover in days &amp; weeks, and historical landed cost tracking
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Current Stock</div>
          <div className="text-xl font-semibold font-mono tabular-nums mt-1">
            {kpis.currentStock.toLocaleString('en-ZA')}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Available Stock</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {kpis.availableStock.toLocaleString('en-ZA')}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Reserved Stock</div>
          <div className="text-xl font-semibold font-mono tabular-nums mt-1">
            {kpis.reservedStock.toLocaleString('en-ZA')}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Inventory Value (Cost)</div>
          <div className="text-xl font-semibold font-mono tabular-nums mt-1">
            {formatZar(kpis.stockValue, { decimals: 0 })}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg Days Cover</div>
          <div className="text-xl font-semibold font-mono tabular-nums mt-1">
            {kpis.avgDaysCover}d
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg Weeks Cover</div>
          <div className="text-xl font-semibold font-mono tabular-nums mt-1">
            {kpis.avgWeeksCover}w
          </div>
        </div>
      </div>

      {state.stockSnapshots.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            No inventory data found.
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Upload an SOH file to begin inventory tracking.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onOpenUpload?.('soh')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload SOH
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Stock Risks vs Overstock Risks */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Stockout &amp; Lead-Time Risks ({stockRiskItems.length})
                </h3>
                <span className="text-xs text-red-600 dark:text-red-400 font-medium">
                  Below lead time + safety buffer
                </span>
              </div>
              {stockRiskItems.length === 0 ? (
                <p className="text-xs text-slate-500">No urgent stock risks for active filters.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {stockRiskItems.map((item) => (
                    <div key={item.sku} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                          {item.sku}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-900 dark:text-white truncate">{item.title}</span>
                      </div>
                      <div className="font-mono tabular-nums text-right shrink-0">
                        <span>{item.daysCover}</span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-500">{item.dailyRos.toFixed(1)}/d</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Overstock Capital Risks ({overstockItems.length})
                </h3>
                <span className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                  Cover &gt; {state.settings.hardCoverCapDays}d cap
                </span>
              </div>
              {overstockItems.length === 0 ? (
                <p className="text-xs text-slate-500">No SKUs exceeding hard cover cap.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {overstockItems.map((item) => (
                    <div key={item.sku} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                          {item.sku}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-900 dark:text-white truncate">{item.title}</span>
                      </div>
                      <div className="font-mono tabular-nums text-right shrink-0">
                        <span>+{item.excessUnits} excess</span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-500">{item.weeksCover}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Main Inventory Ledger */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Inventory Stock &amp; Cover Ledger
            </h3>
            <DataTable
              data={ledgerRows}
              columns={ledgerColumns}
              exportFileName="inventory_valuation_cover"
              searchPlaceholder="Filter SKUs or titles..."
              maxHeight={380}
            />
          </section>
        </>
      )}

      {/* Cost History Audit (only shown when cost records exist) */}
      {costAuditRows.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Cost History Ledger (Effective Date Audit)
          </h3>
          <DataTable
            data={costAuditRows}
            columns={costAuditColumns}
            exportFileName="sku_cost_history"
            searchPlaceholder="Filter SKU or upload source..."
            maxHeight={260}
          />
        </section>
      )}
    </div>
  );
};
