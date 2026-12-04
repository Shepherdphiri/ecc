import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Layers, Save, X } from 'lucide-react';
import { useWorkspace } from '../lib/store';
import { isReadOnlyRole } from '../lib/types';
import { ComputedProductReplenRow } from '../lib/replenishment-engine';
import { adjustForVatDisplay, calculateYoYPercent, formatZar } from '../lib/business-rules';
import { ProductThumbnail } from './ProductThumbnail';

interface ProductDrawerProps {
  row: ComputedProductReplenRow | null;
  monthColumns: string[];
  onClose: () => void;
}

export const ProductDrawer: React.FC<ProductDrawerProps> = ({
  row,
  monthColumns,
  onClose,
}) => {
  const {
    state,
    vatMode,
    currentRole,
    saveProductNote,
    updateQtySending,
    pushToast,
  } = useWorkspace();

  const isReadOnly = isReadOnlyRole(currentRole);
  const [noteDraft, setNoteDraft] = useState('');
  const [overrideDcId, setOverrideDcId] = useState('');
  const [overrideQty, setOverrideQty] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  useEffect(() => {
    if (!row) return;
    setNoteDraft(row.note || '');
    const firstDc = Object.values(row.perDc)[0];
    if (firstDc) {
      setOverrideDcId(firstDc.locationId);
      setOverrideQty(String(firstDc.qtySending));
      setOverrideReason(firstDc.overrideReason ?? '');
    }
  }, [row]);

  const product = useMemo(
    () => (row ? state.products.find((p) => p.stdCode === row.stdCode) ?? null : null),
    [state.products, row]
  );

  const listings = useMemo(
    () => (row ? state.listings.filter((l) => l.productId === row.stdCode) : []),
    [state.listings, row]
  );

  const productReturns = useMemo(
    () => (row ? state.returns.filter((r) => r.productId === row.stdCode) : []),
    [state.returns, row]
  );

  const bundleChildren = useMemo(() => {
    if (!row) return [];
    return state.bundleComponents
      .filter((bc) => bc.bundleProductId === row.stdCode)
      .map((bc) => ({
        ...bc,
        component: state.products.find((p) => p.stdCode === bc.componentProductId),
      }));
  }, [state.bundleComponents, state.products, row]);

  const parentBundles = useMemo(() => {
    if (!row) return [];
    return state.bundleComponents
      .filter((bc) => bc.componentProductId === row.stdCode)
      .map((bc) => ({
        ...bc,
        bundle: state.products.find((p) => p.stdCode === bc.bundleProductId),
      }));
  }, [state.bundleComponents, state.products, row]);

  const monthlyHistoryData = useMemo(() => {
    if (!row) return [];
    return monthColumns.map((m) => ({
      month: m.slice(2), // e.g. 25-07
      units: row.monthlyUnits[m] ?? 0,
    }));
  }, [row, monthColumns]);

  const yoyUnitsDelta = useMemo(() => {
    if (!row || monthColumns.length < 13) return null;
    const latestMonth = monthColumns[monthColumns.length - 1];
    const priorYearMonth = `${Number(latestMonth.slice(0, 4)) - 1}-${latestMonth.slice(5)}`;
    const cur = row.monthlyUnits[latestMonth] ?? 0;
    const prev = row.monthlyUnits[priorYearMonth] ?? 0;
    return calculateYoYPercent(cur, prev);
  }, [row, monthColumns]);

  if (!row || !product) return null;

  const disp = (incVat: number) =>
    adjustForVatDisplay(incVat, vatMode, state.settings.vatRate);

  const handleApplyOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideDcId) return;
    if (!overrideReason.trim()) {
      pushToast({
        title: 'Override reason required',
        description: 'Enter a short reason for the manual replenishment override.',
        variant: 'warning',
      });
      return;
    }
    updateQtySending(row.stdCode, overrideDcId, Number(overrideQty) || 0, overrideReason.trim());
    pushToast({
      title: 'Manual override applied',
      description: `${row.stdCode} updated to ${Number(overrideQty) || 0} units`,
      variant: 'success',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label={`Product details for ${row.stdCode}`}
        className="relative z-10 w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <ProductThumbnail categoryName={row.categoryName} stdCode={row.stdCode} size="md" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {row.stdCode}
                </span>
                <span aria-hidden="true">·</span>
                <span>{row.brandName}</span>
                <span aria-hidden="true">·</span>
                <span>{row.categoryName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-blue-600 dark:text-blue-400">
                  Class {row.abcClass}
                </span>
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                {row.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-md"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Quick Snapshot Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">30d ROS</div>
              <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                {row.dailyRos.toFixed(2)}/d
              </div>
              {row.explodedRosFromBundles > 0 && (
                <div className="text-[11px] text-blue-600 dark:text-blue-400 tabular-nums">
                  +{row.explodedRosFromBundles.toFixed(2)} from bundles
                </div>
              )}
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Warehouse Avail</div>
              <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                {row.ownWarehouseAvailable}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Coming: {row.comingOnOrder}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Price ({vatMode})
              </div>
              <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                {formatZar(disp(row.sellingPrice))}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Cost {formatZar(row.cost)}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Net Margin</div>
              <div
                className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${
                  row.marginPct < state.settings.marginWarningPct
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {row.marginPct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                YoY: {yoyUnitsDelta !== null ? `${yoyUnitsDelta >= 0 ? '+' : ''}${yoyUnitsDelta}%` : '—'}
              </div>
            </div>
          </div>

          {/* Phase 6: Transparent Calculation Breakdown */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5 bg-slate-50/70 dark:bg-slate-800/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                How Suggested Order Was Calculated
              </h3>
              <span className="text-xs font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                Urgency: {row.urgency} · Suggested Value: {formatZar(row.suggestedOrderValue)}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-700 dark:text-slate-200">
              {row.explanation.summaryText}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
              <div>
                Weeks Cover:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {row.weeksCover === 'no sales' ? 'No sales' : `${row.weeksCover}w`}
                </span>
              </div>
              <div>
                Lead Time ({row.leadTimeDays}d):{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {row.leadTimeDemand}
                </span>
              </div>
              <div>
                Safety Stock:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {row.safetyStock}
                </span>
              </div>
              <div>
                Reorder Point:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {row.reorderPoint}
                </span>
              </div>
            </div>
          </section>

          {/* Monthly Sales History Chart */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Monthly Unit Sales History ({monthColumns.length} months)
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                All-time: {row.allTimeUnits.toLocaleString('en-ZA')} units
              </span>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyHistoryData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="month" tick={{ fontSize: 10 }} stroke="#64748b" />
                  <YAxis tick={{ fontSize: 10 }} stroke="#64748b" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #1e293b',
                      borderRadius: '6px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="units" name="Units Sold" fill="#2563eb" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Stock by Location */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
              Stock & Cover by Location
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Location</th>
                  <th className="px-3 py-2 font-medium text-right">On Hand</th>
                  <th className="px-3 py-2 font-medium text-right">On Way</th>
                  <th className="px-3 py-2 font-medium text-right">Cover</th>
                  <th className="px-3 py-2 font-medium text-right">Suggested</th>
                  <th className="px-3 py-2 font-medium text-right">Sending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                <tr>
                  <td className="px-3 py-2 font-medium">Own Warehouse (Available)</td>
                  <td className="px-3 py-2 font-mono text-right tabular-nums">
                    {row.ownWarehouseAvailable}
                  </td>
                  <td className="px-3 py-2 font-mono text-right tabular-nums">
                    {row.comingOnOrder}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-400">—</td>
                  <td className="px-3 py-2 text-right text-slate-400">—</td>
                  <td className="px-3 py-2 text-right text-slate-400">—</td>
                </tr>
                {Object.values(row.perDc).map((dc) => (
                  <tr key={dc.locationId}>
                    <td className="px-3 py-2">
                      <div className="font-medium">{dc.locationCode}</div>
                      {dc.blockReason && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400">
                          {dc.blockReason}
                        </div>
                      )}
                    </td>
                    <td
                      className={`px-3 py-2 font-mono text-right tabular-nums ${
                        dc.stockAtDc < 0 ? 'text-red-600 font-semibold' : ''
                      }`}
                    >
                      {dc.stockAtDc}
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">
                      {dc.stockOnWay}
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">
                      {dc.daysCover === 'no sales' ? 'No sales' : `${dc.daysCover}d`}
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">
                      {dc.suggestedQty}
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums font-semibold">
                      {dc.qtySending}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Listings & External IDs */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Channel Listings & External IDs
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {listings.map((l) => {
                const ch = state.channels.find((c) => c.id === l.channelId);
                return (
                  <div key={l.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-medium">{ch?.name || l.channelId}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        {ch?.idFieldName || 'ID'}: {l.externalId || 'Unmapped'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span
                        className={
                          l.status === 'Buyable' || l.status === 'Active'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-red-600 dark:text-red-400 font-medium'
                        }
                      >
                        {l.status}
                      </span>
                      {l.disabledReason && (
                        <div className="text-[11px] text-slate-400">{l.disabledReason}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Bundles & Returns */}
          {(bundleChildren.length > 0 || parentBundles.length > 0 || productReturns.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(bundleChildren.length > 0 || parentBundles.length > 0) && (
                <section className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
                  <h3 className="text-xs font-semibold flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-600" />
                    Bundle Explosion Links
                  </h3>
                  {bundleChildren.map((bc) => (
                    <div key={bc.id} className="text-xs text-slate-600 dark:text-slate-300">
                      Contains <span className="font-mono font-semibold">{bc.qty}×</span>{' '}
                      {bc.componentProductId} ({bc.component?.title})
                    </div>
                  ))}
                  {parentBundles.map((pb) => (
                    <div key={pb.id} className="text-xs text-slate-600 dark:text-slate-300">
                      Component of <span className="font-mono font-semibold">{pb.bundleProductId}</span>{' '}
                      ({pb.qty}× per pack)
                    </div>
                  ))}
                </section>
              )}

              {productReturns.length > 0 && (
                <section className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
                  <h3 className="text-xs font-semibold">Recent Returns ({productReturns.length})</h3>
                  {productReturns.map((r) => (
                    <div key={r.rrn} className="text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-mono">{r.rrn}</span> · {r.qtyAccepted} units · {r.reason}
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}

          {/* Manual Override with Reason & Product Note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <form
              onSubmit={handleApplyOverride}
              className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
            >
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Manual Qty Override
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Override DC"
                  value={overrideDcId}
                  onChange={(e) => {
                    setOverrideDcId(e.target.value);
                    const cell = row.perDc[e.target.value];
                    if (cell) setOverrideQty(String(cell.qtySending));
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  {Object.values(row.perDc).map((dc) => (
                    <option key={dc.locationId} value={dc.locationId}>
                      {dc.locationCode}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={overrideQty}
                  onChange={(e) => setOverrideQty(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  placeholder="Qty"
                />
              </div>
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Reason (e.g. Promo allocation, DC inbound delay)"
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
              <button
                type="submit"
                disabled={isReadOnly}
                className="w-full px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
              >
                Apply Override
              </button>
            </form>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Planner Note
              </h3>
              <textarea
                rows={3}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Add buyer or warehouse dispatch note..."
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => saveProductNote(row.stdCode, noteDraft)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Save Note
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
