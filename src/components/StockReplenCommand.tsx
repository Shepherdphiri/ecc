import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ColumnDef,
  SortingState,
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFns,
  globalFilteringFeature,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Bar, BarChart, Cell, ResponsiveContainer } from 'recharts';
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  CheckCheck,
  Clock,
  Download,
  Search,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { useWorkspace } from '../lib/store';
import {
  ComputedProductReplenRow,
  computeStockReplenCommand,
} from '../lib/replenishment-engine';
import {
  adjustForVatDisplay,
  formatZar,
  isSourceStale,
} from '../lib/business-rules';
import { runSohImport } from '../lib/importer';
import { exportRowsToCsv, exportRowsToXlsx } from '../lib/export';
import { isReadOnlyRole } from '../lib/types';
import { ProductThumbnail } from './ProductThumbnail';
import { ProductDrawer } from './ProductDrawer';
import { StockReplenCharts } from './StockReplenCharts';
import { TalmReplenGrid } from './TalmReplenGrid';
import type { UploadModuleType } from './DataImportsView';

const actionFeatures = tableFeatures({
  columnFilteringFeature,
  rowSortingFeature,
  globalFilteringFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns,
  filterFns,
});

interface StockReplenCommandProps {
  onOpenUpload?: (mod: UploadModuleType) => void;
}

export const StockReplenCommand: React.FC<StockReplenCommandProps> = ({ onOpenUpload }) => {
  const {
    state,
    loading,
    vatMode,
    currentRole,
    updateQtySending,
    bulkApproveReplenishment,
    saveFilterView,
    commitSohImport,
    pushToast,
  } = useWorkspace();

  const isReadOnly = isReadOnlyRole(currentRole);
  const actionListRef = useRef<HTMLDivElement>(null);
  const sohFileInputRef = useRef<HTMLInputElement>(null);

  // Target marketplace/retail channel selector (defaults to first marketplace channel dynamically)
  const marketplaceChannels = useMemo(
    () => state.channels.filter((c) => c.active),
    [state.channels]
  );
  const [targetChannelId, setTargetChannelId] = useState<string>(
    () =>
      state.channels.find((c) => c.type === 'marketplace')?.id ??
      state.channels[0]?.id ??
      ''
  );

  // Local sticky bar filters & view controls
  const [search, setSearch] = useState('');
  const [brandId, setBrandId] = useState('ALL');
  const [categoryId, setCategoryId] = useState('ALL');
  const [dcId, setDcId] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [activeOnly, setActiveOnly] = useState(false);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [partialOnly, setPartialOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'action' | 'talm_grid' | 'analytics'>('action');
  const [selectedViewId, setSelectedViewId] = useState('');
  const [newViewName, setNewViewName] = useState('');

  // Row selection & drill-down drawer
  const [selectedCodes, setSelectedCodes] = useState<Record<string, boolean>>({});
  const [drawerStdCode, setDrawerStdCode] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);

  const activeChannel = useMemo(
    () => state.channels.find((c) => c.id === targetChannelId) ?? state.channels[0],
    [state.channels, targetChannelId]
  );

  const summary = useMemo(
    () => computeStockReplenCommand(state, targetChannelId),
    [state, targetChannelId]
  );

  const drawerRow = useMemo(
    () => summary.rows.find((r) => r.stdCode === drawerStdCode) ?? null,
    [summary.rows, drawerStdCode]
  );

  const disp = (incVat: number) =>
    adjustForVatDisplay(incVat, vatMode, state.settings.vatRate);

  // Apply sticky filter controls
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.rows.filter((r) => {
      if (q) {
        const hay = `${r.stdCode} ${r.externalId ?? ''} ${r.title} ${r.brandName} ${r.categoryName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (brandId !== 'ALL' && r.brandId !== brandId) return false;
      if (categoryId !== 'ALL') {
        const childIds = state.categories
          .filter((c) => c.parentId === categoryId)
          .map((c) => c.id);
        if (r.categoryId !== categoryId && !childIds.includes(r.categoryId)) return false;
      }
      if (dcId !== 'ALL') {
        const dcCell = r.perDc[dcId];
        if (!dcCell) return false;
        if (lowStockOnly && dcCell.coverStatus !== 'critical' && dcCell.coverStatus !== 'warning') {
          return false;
        }
      }
      if (activeOnly && !r.isActive) return false;
      if (lowStockOnly && r.coverStatus !== 'critical' && r.coverStatus !== 'warning') {
        return false;
      }
      if (partialOnly && r.availability !== 'Partial') return false;

      if (statusFilter === 'CRITICAL' && r.coverStatus !== 'critical') return false;
      if (statusFilter === 'LOW' && r.coverStatus !== 'warning') return false;
      if (statusFilter === 'HEALTHY' && r.coverStatus !== 'healthy') return false;
      if (statusFilter === 'OVERSTOCK' && r.coverStatus !== 'overstock') return false;
      if (statusFilter === 'BLOCKED' && !r.isBlockedOrLimited) return false;
      if (statusFilter === 'INACTIVE_STOCK' && !r.inactiveWithStock) return false;
      if (statusFilter === 'ERRORS' && !r.hasNegativeStock && !r.isUnmappedCode) return false;

      return true;
    });
  }, [
    summary.rows,
    search,
    brandId,
    categoryId,
    dcId,
    statusFilter,
    activeOnly,
    lowStockOnly,
    partialOnly,
    state.categories,
  ]);

  const urgentReplenishCount = useMemo(
    () =>
      summary.rows.filter(
        (r) =>
          (r.coverStatus === 'critical' || r.coverStatus === 'warning') &&
          r.totalSuggestedQty > 0
      ).length,
    [summary.rows]
  );

  // Stale data sources check against current wall-clock time
  const freshnessChecks = useMemo(() => {
    const refNow = new Date();
    return state.sourceFreshness.map((sf) => {
      if (!sf.lastUpdated) {
        return { ...sf, stale: false, ageDays: 0 };
      }
      return {
        ...sf,
        ...isSourceStale(sf.lastUpdated, state.settings.staleSourceThresholdDays, refNow),
      };
    });
  }, [state.sourceFreshness, state.settings.staleSourceThresholdDays]);

  const staleCount = freshnessChecks.filter((f) => f.stale).length;

  const handleBannerClick = () => {
    setViewMode('action');
    setStatusFilter('ALL');
    setLowStockOnly(true);
    actionListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleApplySavedView = (viewId: string) => {
    setSelectedViewId(viewId);
    const v = state.savedViews.find((sv) => sv.id === viewId);
    if (!v) return;
    setSearch(v.search);
    setBrandId(v.brandId);
    setCategoryId(v.categoryId);
    setDcId(v.dcId);
    setStatusFilter(v.statusFilter);
    setActiveOnly(v.activeOnly);
    setLowStockOnly(v.lowStockOnly);
    setPartialOnly(v.partialOnly);
    setViewMode(v.viewMode);
  };

  const handleSaveCurrentView = () => {
    if (!newViewName.trim()) return;
    const id = `view-${Date.now()}`;
    saveFilterView({
      id,
      name: newViewName.trim(),
      search,
      brandId,
      categoryId,
      dcId,
      statusFilter,
      activeOnly,
      lowStockOnly,
      partialOnly,
      viewMode,
    });
    setSelectedViewId(id);
    setNewViewName('');
  };

  // Live SOH File Upload Handler (parses XLSX/CSV and commits via runSohImport + commitSohImport)
  const handleSohFileUpload = async (file: File) => {
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      let rawRows: unknown[][] = [];
      if (ext === 'csv' || ext === 'tsv') {
        const text = await file.text();
        const res = Papa.parse<unknown[]>(text, {
          header: false,
          skipEmptyLines: true,
          dynamicTyping: false,
        });
        rawRows = res.data;
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', raw: false });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false });
      }

      const sohRes = runSohImport({
        rawRows,
        headerRow: 1,
        skipDescriptionRows: 0,
        products: state.products,
        locations: state.locations,
      });

      if (sohRes.rowsOk === 0) {
        pushToast({
          title: 'No valid SOH rows found',
          description: 'Include SKU, Stock On Hand, Warehouse, and Location columns.',
          variant: 'warning',
        });
        return;
      }

      commitSohImport({
        filename: file.name,
        rowsRead: sohRes.rowsRead,
        rowsOk: sohRes.rowsOk,
        rowsRejected: sohRes.rowsRejected,
        productsToUpsert: sohRes.productsToUpsert,
        locationsToCreate: sohRes.locationsToCreate,
        snapshotPatches: sohRes.snapshotPatches,
      });
    } catch (err) {
      pushToast({
        title: 'SOH upload failed',
        description: err instanceof Error ? err.message : 'Unable to parse file',
        variant: 'error',
      });
    }
  };

  const selectedStdCodes = useMemo(
    () => Object.keys(selectedCodes).filter((k) => selectedCodes[k]),
    [selectedCodes]
  );

  const handleBulkApprove = () => {
    if (selectedStdCodes.length === 0) return;
    bulkApproveReplenishment(selectedStdCodes, targetChannelId);
    setSelectedCodes({});
  };

  const handleExportReplenTemplate = (format: 'xlsx' | 'csv') => {
    const targetRows =
      selectedStdCodes.length > 0
        ? filteredRows.filter((r) => selectedCodes[r.stdCode])
        : filteredRows.filter((r) => r.totalQtySending > 0);

    const exportData = targetRows.map((r) => {
      const obj: Record<string, unknown> = {
        [activeChannel?.idFieldName || 'TSIN']: r.externalId ?? '',
        'Channel SKU': r.stdCode,
        Title: r.title,
        Category: r.categoryName,
        'Own Warehouse Avail': r.ownWarehouseAvailable,
      };
      summary.dcLocations.forEach((dc) => {
        const c = r.perDc[dc.id];
        obj[`${dc.code} Stock`] = c?.stockAtDc ?? 0;
        obj[`${dc.code} On Way`] = c?.stockOnWay ?? 0;
        obj[`${dc.code} Qty Sending`] = c?.qtySending ?? 0;
      });
      obj['Total Sending'] = r.totalQtySending;
      obj['Availability'] = r.availability;
      return obj;
    });

    const filename = `${(activeChannel?.code || 'channel').toLowerCase()}_replen_upload`;
    if (format === 'xlsx') {
      exportRowsToXlsx(filename, 'Replen Upload', exportData);
    } else {
      exportRowsToCsv(filename, exportData);
    }
    pushToast({
      title: `Exported ${exportData.length} replen lines`,
      description: `Formatted for ${activeChannel?.name ?? 'Channel'} template (${format.toUpperCase()})`,
      variant: 'success',
    });
  };

  const visibleDcs = useMemo(
    () =>
      dcId === 'ALL'
        ? summary.dcLocations
        : summary.dcLocations.filter((d) => d.id === dcId),
    [summary.dcLocations, dcId]
  );

  const actionColumns = useMemo<
    ColumnDef<typeof actionFeatures, ComputedProductReplenRow, unknown>[]
  >(() => {
    return [
      {
        id: 'select',
        header: () => (
          <input
            type="checkbox"
            aria-label="Select all visible rows"
            checked={
              filteredRows.length > 0 &&
              filteredRows.every((r) => selectedCodes[r.stdCode])
            }
            onChange={(e) => {
              const checked = e.target.checked;
              const next: Record<string, boolean> = {};
              if (checked) {
                filteredRows.forEach((r) => {
                  next[r.stdCode] = true;
                });
              }
              setSelectedCodes(next);
            }}
            className="rounded border-slate-300 text-blue-600"
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`Select ${row.original.stdCode}`}
            checked={Boolean(selectedCodes[row.original.stdCode])}
            onChange={(e) =>
              setSelectedCodes((prev) => ({
                ...prev,
                [row.original.stdCode]: e.target.checked,
              }))
            }
            className="rounded border-slate-300 text-blue-600"
          />
        ),
        enableSorting: false,
      },
      {
        accessorKey: 'stdCode',
        header: 'Product',
        cell: ({ row }) => {
          const r = row.original;
          return (
            <button
              type="button"
              onClick={() => setDrawerStdCode(r.stdCode)}
              className="flex items-center gap-2.5 text-left group min-w-[230px] max-w-[280px]"
            >
              <ProductThumbnail categoryName={r.categoryName} stdCode={r.stdCode} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 group-hover:underline">
                    {r.stdCode}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {r.abcClass}
                  </span>
                  {r.abcLowStockFlag && (
                    <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                      Hero Low
                    </span>
                  )}
                  {r.isBundle && (
                    <span className="text-[11px] text-indigo-600 dark:text-indigo-400">
                      Bundle
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                  {r.title}
                </div>
              </div>
            </button>
          );
        },
      },
      {
        accessorKey: 'brandName',
        header: 'Brand / Category',
        cell: ({ row }) => (
          <div className="text-xs">
            <div className="font-medium text-slate-800 dark:text-slate-200">
              {row.original.brandName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {row.original.categoryName}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'dailyRos',
        header: 'ROS / day',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums">
            <div className="font-semibold text-slate-900 dark:text-white">
              {row.original.dailyRos.toFixed(2)}
            </div>
            {row.original.explodedRosFromBundles > 0 && (
              <div className="text-[10px] text-blue-600 dark:text-blue-400">
                +{row.original.explodedRosFromBundles.toFixed(1)} bdl
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'ownWarehouseAvailable',
        header: 'Own SOH',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums">
            <div className="font-semibold text-slate-900 dark:text-white">
              {row.original.ownWarehouseAvailable}
            </div>
            <div className="text-[10px] text-slate-400">
              +{row.original.comingOnOrder} coming
            </div>
          </div>
        ),
      },
      {
        id: 'dc_stock_cover',
        header: 'DC Stock & Cover',
        accessorFn: (row) => (row.daysCover === 'no sales' ? 9999 : row.daysCover),
        cell: ({ row }) => (
          <div className="flex items-center gap-2 min-w-[230px]">
            {visibleDcs.map((dc) => {
              const cell = row.original.perDc[dc.id];
              if (!cell) return null;
              const coverNum = typeof cell.daysCover === 'number' ? cell.daysCover : 0;
              const pct = Math.min(100, Math.round((coverNum / state.settings.hardCoverCapDays) * 100));
              const barColor =
                cell.coverStatus === 'critical'
                  ? 'bg-red-600'
                  : cell.coverStatus === 'warning'
                  ? 'bg-amber-500'
                  : cell.coverStatus === 'overstock'
                  ? 'bg-blue-600'
                  : 'bg-emerald-600';
              return (
                <div key={dc.id} className="w-[70px] space-y-0.5">
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                    <span className="text-slate-500">{dc.code}</span>
                    <span
                      className={
                        cell.stockAtDc <= 0
                          ? 'text-red-600 dark:text-red-400 font-bold'
                          : 'text-slate-800 dark:text-slate-200'
                      }
                    >
                      {cell.stockAtDc}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500">
                    {cell.daysCover === 'no sales' ? '0 ros' : `${cell.daysCover}d`}
                  </div>
                </div>
              );
            })}
          </div>
        ),
      },
      {
        id: 'suggested_per_dc',
        header: 'Suggested / DC',
        accessorFn: (row) => row.totalSuggestedQty,
        cell: ({ row }) => (
          <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
            {visibleDcs.map((dc) => {
              const cell = row.original.perDc[dc.id];
              return (
                <div key={dc.id} className="text-center min-w-[40px]">
                  <div className="text-[10px] text-slate-400">{dc.code}</div>
                  <div className="font-medium text-slate-800 dark:text-slate-200">
                    {cell?.suggestedQty ?? 0}
                  </div>
                </div>
              );
            })}
          </div>
        ),
      },
      {
        accessorKey: 'urgency',
        header: 'Urgency',
        cell: ({ row }) => {
          const u = row.original.urgency;
          const cls =
            u === 'Critical'
              ? 'text-red-600 dark:text-red-400 font-semibold'
              : u === 'Urgent'
              ? 'text-amber-600 dark:text-amber-400 font-semibold'
              : u === 'Medium'
              ? 'text-blue-600 dark:text-blue-400 font-medium'
              : 'text-emerald-600 dark:text-emerald-400';
          return (
            <div className="text-xs" title={row.original.explanation.summaryText}>
              <div className={cls}>{u}</div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500">
                {row.original.weeksCover === 'no sales' ? 'No sales' : `${row.original.weeksCover}w`} · ROP {Math.ceil(row.original.reorderPoint)}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'totalSuggestedQty',
        header: 'Total Sugg',
        cell: ({ row }) => (
          <div className="text-right font-mono tabular-nums" title={row.original.explanation.summaryText}>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              {row.original.totalSuggestedQty}
            </div>
            <div className="text-[10px] text-slate-500">
              {formatZar(row.original.suggestedOrderValue, { compact: true })}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'availability',
        header: 'Availability',
        cell: ({ row }) => {
          const av = row.original.availability;
          const color =
            av === 'Full'
              ? 'text-emerald-700 dark:text-emerald-400'
              : av === 'Partial'
              ? 'text-amber-700 dark:text-amber-400'
              : av === 'None'
              ? 'text-red-700 dark:text-red-400'
              : 'text-slate-400';
          return (
            <div className="text-xs">
              <div className={`font-semibold ${color}`}>{av}</div>
              {av === 'Partial' && (
                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                  Max {row.original.canSendUnits}
                </div>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'blockedSummary',
        header: 'Blocked / Reason',
        cell: ({ row }) => (
          <div className="text-xs max-w-[170px] truncate" title={row.original.blockedSummary ?? ''}>
            {row.original.blockedSummary ? (
              <span className="text-amber-700 dark:text-amber-400">
                {row.original.blockedSummary}
              </span>
            ) : !row.original.isActive ? (
              <span className="text-red-600 dark:text-red-400">Inactive listing</span>
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </div>
        ),
      },
      {
        id: 'qty_sending_edit',
        header: 'Qty Sending (Editable)',
        accessorFn: (row) => row.totalQtySending,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            {visibleDcs.map((dc) => {
              const cell = row.original.perDc[dc.id];
              if (!cell) return null;
              return (
                <label key={dc.id} className="flex flex-col items-center">
                  <span className="text-[10px] text-slate-400 font-mono">{dc.code}</span>
                  <input
                    type="number"
                    min={0}
                    disabled={isReadOnly || cell.blocked}
                    value={cell.qtySending}
                    onChange={(e) =>
                      updateQtySending(
                        row.original.stdCode,
                        dc.id,
                        Number(e.target.value) || 0
                      )
                    }
                    className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:opacity-50"
                  />
                </label>
              );
            })}
          </div>
        ),
      },
    ];
  }, [filteredRows, selectedCodes, visibleDcs, state.settings.hardCoverCapDays, isReadOnly, updateQtySending]);

  const table = useTable({
    features: actionFeatures,
    data: filteredRows,
    columns: actionColumns,
    state: { sorting },
    onSortingChange: setSorting,
    enableMultiSort: true,
  });

  const { rows: tableRows } = table.getRowModel();
  const scrollRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 58,
    overscan: 10,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalHeight = rowVirtualizer.getTotalSize();

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-14 bg-red-100/60 dark:bg-red-950/30 rounded-xl" />
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="h-96 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. TOP ALERT BANNER (only shown when recommendations are active) */}
      {summary.canGenerateRecommendations && urgentReplenishCount > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          onClick={handleBannerClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') handleBannerClick();
          }}
          className="w-full text-left bg-red-600 hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-600 text-white rounded-xl px-5 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <div className="text-sm font-medium">
              <span className="font-mono font-bold tabular-nums">{urgentReplenishCount}</span>{' '}
              products need replenishment now.{' '}
              <span className="font-mono font-bold tabular-nums">{summary.outOfStockAtDcCount}</span>{' '}
              are out of stock at a DC.{' '}
              <span className="font-mono font-bold tabular-nums">
                {summary.totalSuggestedUnits.toLocaleString('en-ZA')}
              </span>{' '}
              units are suggested.
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold shrink-0">
            {summary.newCriticalProductIds.length > 0 && (
              <span className="px-2 py-0.5 bg-white/20 rounded font-mono tabular-nums">
                +{summary.newCriticalProductIds.length} new critical
              </span>
            )}
            <span className="underline">Open Action List →</span>
          </div>
        </motion.div>
      )}

      {/* Header + Live Source Freshness & SOH Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
              Stock &amp; Replen Command
            </h2>
            {marketplaceChannels.length > 0 && (
              <select
                aria-label="Target channel"
                value={targetChannelId}
                onChange={(e) => setTargetChannelId(e.target.value)}
                className="px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                {marketplaceChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    Channel: {ch.name} ({ch.code})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {freshnessChecks.map((sf) => (
              <span key={sf.sourceKey} className="inline-flex items-center gap-1">
                <Clock
                  className={`w-3 h-3 ${
                    sf.stale ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                  }`}
                />
                <span>{sf.label}:</span>
                <span
                  className={`font-mono tabular-nums ${
                    sf.stale ? 'text-amber-700 dark:text-amber-300 font-semibold' : ''
                  }`}
                >
                  {sf.lastUpdated
                    ? `${sf.lastUpdated.slice(5, 16).replace('T', ' ')}${sf.stale ? ` (${sf.ageDays}d stale)` : ''}`
                    : 'Not uploaded'}
                </span>
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {staleCount > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300 mr-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              {staleCount} stale feed
            </span>
          )}
          <input
            ref={sohFileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleSohFileUpload(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => sohFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload SOH Refresh
          </button>
        </div>
      </div>

      {/* 2. KPI CARDS ROW */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {/* Critical */}
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'CRITICAL' ? 'ALL' : 'CRITICAL')}
          className={`text-left bg-white dark:bg-slate-900 border rounded-xl p-4 shadow-xs transition-colors ${
            statusFilter === 'CRITICAL'
              ? 'border-red-500 ring-2 ring-red-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-red-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400">
              {summary.criticalCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
              )}
              Critical (&lt;{state.settings.lowCoverAlertDays}d)
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {summary.criticalCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {summary.outOfStockAtDcCount} OOS at a DC
          </div>
        </button>

        {/* Low Stock */}
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'LOW' ? 'ALL' : 'LOW')}
          className={`text-left bg-white dark:bg-slate-900 border rounded-xl p-4 shadow-xs transition-colors ${
            statusFilter === 'LOW'
              ? 'border-amber-500 ring-2 ring-amber-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-amber-600 dark:text-amber-400">
              Low (&lt;{state.settings.replenishTriggerDays}d)
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {summary.lowStockCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Below trigger cover
          </div>
        </button>

        {/* Healthy */}
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'HEALTHY' ? 'ALL' : 'HEALTHY')}
          className={`text-left bg-white dark:bg-slate-900 border rounded-xl p-4 shadow-xs transition-colors ${
            statusFilter === 'HEALTHY'
              ? 'border-emerald-500 ring-2 ring-emerald-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-emerald-600 dark:text-emerald-400">Healthy</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {summary.healthyCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {state.settings.replenishTriggerDays}–{state.settings.hardCoverCapDays}d cover
          </div>
        </button>

        {/* Overstock */}
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'OVERSTOCK' ? 'ALL' : 'OVERSTOCK')}
          className={`text-left bg-white dark:bg-slate-900 border rounded-xl p-4 shadow-xs transition-colors ${
            statusFilter === 'OVERSTOCK'
              ? 'border-blue-500 ring-2 ring-blue-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-blue-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-blue-600 dark:text-blue-400">
              Overstock (&gt;{state.settings.hardCoverCapDays}d)
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {summary.overstockCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Above cover cap
          </div>
        </button>

        {/* Suggested Units split by DC */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Suggested Units</span>
            <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
              {summary.dcLocations.length} DCs
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {summary.totalSuggestedUnits.toLocaleString('en-ZA')}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {formatZar(summary.totalSuggestedOrderValue, { compact: true })} ·{' '}
            {summary.dcLocations
              .map((dc) => `${dc.code}:${summary.suggestedByDc[dc.id] ?? 0}`)
              .join(' · ')}
          </div>
        </div>

        {/* Full vs Partial */}
        <button
          type="button"
          onClick={() => setPartialOnly((p) => !p)}
          className={`text-left bg-white dark:bg-slate-900 border rounded-xl p-4 shadow-xs transition-colors ${
            partialOnly
              ? 'border-amber-500 ring-2 ring-amber-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Full vs Partial Send</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {summary.fullSendUnits.toLocaleString('en-ZA')}
          </div>
          <div className="text-[11px] text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-0.5">
            +{summary.partialSendUnits} partial (WH short)
          </div>
        </button>
      </div>

      {/* Secondary Operational Risk Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'BLOCKED' ? 'ALL' : 'BLOCKED')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 shadow-xs hover:border-amber-400"
        >
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Blocked / Qty-Limited</div>
          <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
            {summary.blockedOrLimitedCount} SKUs
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'INACTIVE_STOCK' ? 'ALL' : 'INACTIVE_STOCK')
          }
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 shadow-xs hover:border-amber-400"
        >
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Inactive Holding Stock
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
            {summary.inactiveWithStockCount} SKUs
          </div>
        </button>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Missed-Sales Risk ({vatMode})
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-red-600 dark:text-red-400 mt-0.5">
            {formatZar(disp(summary.missedSalesRiskTotal))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Stock Value at Cost (WH + Channel)
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
            {formatZar(summary.ownWarehouseStockValueCost + summary.channelStockValueCost, {
              compact: true,
            })}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            WH {formatZar(summary.ownWarehouseStockValueCost, { compact: true })} · DC{' '}
            {formatZar(summary.channelStockValueCost, { compact: true })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'ERRORS' ? 'ALL' : 'ERRORS')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 shadow-xs hover:border-red-400"
        >
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Negative Stock / Unmapped IDs
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
            {summary.negativeStockCount} neg · {summary.unmappedCodeCount} unmapped
          </div>
        </button>
      </div>

      {!summary.canGenerateRecommendations ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Insufficient data to generate replenishment recommendations.
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recommendations remain disabled (0 active suggestions) until both Inventory (SOH) and Sales history are uploaded.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-mono pt-1">
              <span className={summary.hasInventoryData ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                Inventory Data: {summary.hasInventoryData ? 'Uploaded' : 'Missing'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={summary.hasSalesHistory ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                Sales History: {summary.hasSalesHistory ? 'Uploaded' : 'Missing'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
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
          </div>
        </section>
      ) : (
        <>
          {/* 4. DC SUMMARY CARDS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {summary.dcCards.map((card) => (
              <div
                key={card.location.id}
                onClick={() => setDcId(dcId === card.location.id ? 'ALL' : card.location.id)}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-4 shadow-xs cursor-pointer transition-colors ${
                  dcId === card.location.id
                    ? 'border-blue-600 ring-2 ring-blue-600/15'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {card.location.code} · {card.location.demandSharePct}% share
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {card.location.name}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-lg font-bold text-slate-900 dark:text-white">
                      {card.totalStock.toLocaleString('en-ZA')}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      +{card.totalOnWay} on way
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-400">Avg Cover</div>
                    <div className="font-mono font-semibold tabular-nums">{card.avgCoverDays}d</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Low / OOS</div>
                    <div className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                      {card.lowStockCount} ({card.outOfStockCount} OOS)
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Suggested</div>
                    <div className="font-mono font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                      {card.suggestedUnits}
                    </div>
                  </div>
                </div>

                <div className="h-14 w-full mt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={card.distribution}>
                      <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                        {card.distribution.map((entry) => (
                          <Cell key={entry.bucket} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ))}
          </div>

          {/* 7. STICKY FILTER BAR & VIEW SWITCHER */}
          <div
            ref={actionListRef}
            className="sticky top-14 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-xs space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search STD CODE, TSIN, title..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>

              <select
                aria-label="Filter by brand"
                value={brandId}
                onChange={(e) => setBrandId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="ALL">All Brands</option>
                {state.brands
                  .filter((b) => b.approvalStatus === 'approved')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>

              <select
                aria-label="Filter by category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="ALL">All Categories</option>
                {state.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? `↳ ${c.name}` : c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by DC"
                value={dcId}
                onChange={(e) => setDcId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="ALL">All DCs</option>
                {summary.dcLocations.map((dc) => (
                  <option key={dc.id} value={dc.id}>
                    {dc.code} — {dc.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="ALL">All Statuses</option>
                <option value="CRITICAL">Critical (&lt;{state.settings.lowCoverAlertDays}d)</option>
                <option value="LOW">Low (&lt;{state.settings.replenishTriggerDays}d)</option>
                <option value="HEALTHY">Healthy</option>
                <option value="OVERSTOCK">Overstock</option>
                <option value="BLOCKED">Blocked / Qty-Limited</option>
                <option value="INACTIVE_STOCK">Inactive with Stock</option>
                <option value="ERRORS">Negative / Unmapped</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeOnly}
                    onChange={(e) => setActiveOnly(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Active only</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(e) => setLowStockOnly(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Low stock only</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={partialOnly}
                    onChange={(e) => setPartialOnly(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Has partial stock</span>
                </label>

                <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-slate-700">
                  <Bookmark className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    aria-label="Saved views"
                    value={selectedViewId}
                    onChange={(e) => handleApplySavedView(e.target.value)}
                    className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                  >
                    <option value="">Saved Views...</option>
                    {state.savedViews.map((sv) => (
                      <option key={sv.id} value={sv.id}>
                        {sv.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newViewName}
                    onChange={(e) => setNewViewName(e.target.value)}
                    placeholder="Save view..."
                    className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-28"
                  />
                  {newViewName.trim() && (
                    <button
                      type="button"
                      onClick={handleSaveCurrentView}
                      className="px-2 py-1 text-xs font-medium text-blue-600 hover:underline"
                    >
                      Save
                    </button>
                  )}
                </div>
              </div>

              {/* View Mode Segmented Control */}
              <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setViewMode('action')}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    viewMode === 'action'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Replenish Now ({filteredRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('talm_grid')}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    viewMode === 'talm_grid'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  TALM Replen Grid
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('analytics')}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    viewMode === 'analytics'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Charts &amp; Heatmaps
                </button>
              </div>
            </div>
          </div>

          {/* 3. HERO ACTION LIST ("Replenish Now") */}
          {viewMode === 'action' && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Replenish Now — Ranked Action List
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Sorted by urgency (lowest cover × highest ROS + Class A priority). Click any product for full drill-down.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isReadOnly || selectedStdCodes.length === 0}
                    onClick={handleBulkApprove}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md disabled:opacity-40 whitespace-nowrap"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Approve Selected ({selectedStdCodes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportReplenTemplate('csv')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportReplenTemplate('xlsx')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export {activeChannel?.code || 'Channel'} Replen XLSX
                  </button>
                </div>
              </div>

              <div ref={scrollRef} className="overflow-auto max-h-[540px] relative">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700">
                    {table.getHeaderGroups().map((hg) => (
                      <tr key={hg.id}>
                        {hg.headers.map((header) => (
                          <th
                            key={header.id}
                            onClick={
                              header.column.getCanSort()
                                ? header.column.getToggleSortingHandler()
                                : undefined
                            }
                            className="px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap select-none cursor-pointer"
                          >
                            <table.FlexRender header={header} />
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {virtualRows.length > 0 && virtualRows[0].start > 0 && (
                      <tr style={{ height: virtualRows[0].start }}>
                        <td colSpan={table.getVisibleLeafColumns().length} />
                      </tr>
                    )}
                    {virtualRows.map((vr) => {
                      const row = tableRows[vr.index];
                      const status = row.original.coverStatus;
                      const rowBg =
                        status === 'critical'
                          ? 'bg-red-50/70 dark:bg-red-950/25 hover:bg-red-100/60 dark:hover:bg-red-950/40'
                          : status === 'warning'
                          ? 'bg-amber-50/60 dark:bg-amber-950/20 hover:bg-amber-100/50 dark:hover:bg-amber-950/35'
                          : 'bg-emerald-50/30 dark:bg-emerald-950/10 hover:bg-slate-50 dark:hover:bg-slate-800/40';

                      return (
                        <tr key={row.id} className={`${rowBg} transition-colors`}>
                          {row.getVisibleCells().map((cell) => (
                            <td key={cell.id} className="px-3 py-2.5 whitespace-nowrap">
                              <table.FlexRender cell={cell} />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                    {virtualRows.length > 0 && (
                      <tr
                        style={{
                          height: Math.max(
                            0,
                            totalHeight - virtualRows[virtualRows.length - 1].end
                          ),
                        }}
                      >
                        <td colSpan={table.getVisibleLeafColumns().length} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TALM REPLEN GRID VIEW */}
          {viewMode === 'talm_grid' && (
            <TalmReplenGrid
              rows={filteredRows}
              dcLocations={visibleDcs}
              monthColumns={summary.monthColumns}
              idFieldName={activeChannel?.idFieldName || 'TSIN'}
              onSelectProduct={(r) => setDrawerStdCode(r.stdCode)}
            />
          )}

          {/* 5. CHARTS SECTION */}
          {(viewMode === 'analytics' || viewMode === 'action') && (
            <StockReplenCharts
              rows={filteredRows.length > 0 ? filteredRows : summary.rows}
              dcLocations={visibleDcs}
              monthColumns={summary.monthColumns}
              settings={state.settings}
              onSelectProduct={(r) => setDrawerStdCode(r.stdCode)}
            />
          )}
        </>
      )}

      {/* 6. PRODUCT DRILL-DOWN DRAWER */}
      <ProductDrawer
        row={drawerRow}
        monthColumns={summary.monthColumns}
        onClose={() => setDrawerStdCode(null)}
      />
    </div>
  );
};
