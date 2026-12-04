import React, { useMemo, useRef, useState } from 'react';
import {
  ColumnDef,
  ColumnVisibilityState,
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
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Download, Search } from 'lucide-react';
import { ComputedProductReplenRow } from '../lib/replenishment-engine';
import { Location } from '../lib/types';
import { exportRowsToCsv, exportRowsToXlsx } from '../lib/export';

const talmFeatures = tableFeatures({
  columnFilteringFeature,
  rowSortingFeature,
  globalFilteringFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns,
  filterFns,
});

interface TalmReplenGridProps {
  rows: ComputedProductReplenRow[];
  dcLocations: Location[];
  monthColumns: string[];
  idFieldName: string;
  onSelectProduct: (row: ComputedProductReplenRow) => void;
}

export const TalmReplenGrid: React.FC<TalmReplenGridProps> = ({
  rows,
  dcLocations,
  monthColumns,
  idFieldName,
  onSelectProduct,
}) => {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [showColumnMenu, setShowColumnMenu] = useState(false);

  const columns = useMemo<ColumnDef<typeof talmFeatures, ComputedProductReplenRow, unknown>[]>(() => {
    const baseCols: ColumnDef<typeof talmFeatures, ComputedProductReplenRow, unknown>[] = [
      {
        accessorKey: 'stdCode',
        header: 'STD CODE',
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => onSelectProduct(row.original)}
            className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left"
          >
            {row.original.stdCode}
          </button>
        ),
      },
      {
        accessorKey: 'externalId',
        header: idFieldName || 'TSIN',
        cell: (info) => (
          <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
            {(info.getValue() as string | null) || 'Unmapped'}
          </span>
        ),
      },
      {
        accessorKey: 'title',
        header: 'Product Title',
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => onSelectProduct(row.original)}
            className="text-xs font-medium text-slate-900 dark:text-white hover:text-blue-600 truncate max-w-[210px] block text-left"
            title={row.original.title}
          >
            {row.original.title}
          </button>
        ),
      },
      {
        accessorKey: 'categoryName',
        header: 'Category',
        cell: (info) => <span className="text-xs text-slate-500">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'ownWarehouseSoh',
        header: 'Own SOH',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">{Number(info.getValue())}</span>
        ),
      },
      {
        accessorKey: 'totalChannelSoh',
        header: 'Retail SOH',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums font-medium">
            {Number(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'comingOnOrder',
        header: 'Coming',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">{Number(info.getValue())}</span>
        ),
      },
      {
        accessorKey: 'listingStatus',
        header: 'Status',
        cell: ({ row }) => (
          <span
            className={`text-xs font-medium ${
              row.original.isActive
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {row.original.listingStatus}
          </span>
        ),
      },
      {
        accessorKey: 'dailyRos',
        header: '30d ROS',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums">
            {Number(info.getValue()).toFixed(2)}
          </span>
        ),
      },
    ];

    const dcCols: ColumnDef<typeof talmFeatures, ComputedProductReplenRow, unknown>[] = [];
    dcLocations.forEach((dc) => {
      dcCols.push(
        {
          id: `${dc.id}_cover`,
          header: `${dc.code} Cover`,
          accessorFn: (row) => {
            const c = row.perDc[dc.id]?.daysCover;
            return typeof c === 'number' ? c : 9999;
          },
          cell: ({ row }) => {
            const cell = row.original.perDc[dc.id];
            if (!cell) return '—';
            const c = cell.daysCover;
            return (
              <span
                className={`font-mono text-xs tabular-nums ${
                  cell.coverStatus === 'critical'
                    ? 'text-red-600 dark:text-red-400 font-semibold'
                    : cell.coverStatus === 'warning'
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : cell.coverStatus === 'overstock'
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {c === 'no sales' ? 'No sales' : `${c}d`}
              </span>
            );
          },
        },
        {
          id: `${dc.id}_stock`,
          header: `${dc.code} Stock`,
          accessorFn: (row) => row.perDc[dc.id]?.stockAtDc ?? 0,
          cell: ({ row }) => {
            const val = row.original.perDc[dc.id]?.stockAtDc ?? 0;
            return (
              <span
                className={`font-mono text-xs tabular-nums ${
                  val < 0 ? 'text-red-600 font-semibold' : ''
                }`}
              >
                {val}
              </span>
            );
          },
        },
        {
          id: `${dc.id}_way`,
          header: `${dc.code} On Way`,
          accessorFn: (row) => row.perDc[dc.id]?.stockOnWay ?? 0,
          cell: (info) => (
            <span className="font-mono text-xs tabular-nums">{Number(info.getValue())}</span>
          ),
        },
        {
          id: `${dc.id}_sending`,
          header: `${dc.code} Sending`,
          accessorFn: (row) => row.perDc[dc.id]?.qtySending ?? 0,
          cell: (info) => (
            <span className="font-mono text-xs tabular-nums font-semibold">
              {Number(info.getValue())}
            </span>
          ),
        },
        {
          id: `${dc.id}_blocked`,
          header: `${dc.code} Block/Limit`,
          accessorFn: (row) => {
            const c = row.perDc?.[dc.id];
            if (!c) return '';
            return c.blocked ? 'Blocked' : c.qtyLimit !== null ? `Max ${c.qtyLimit}` : 'Open';
          },
          cell: ({ row }) => {
            const c = row.original.perDc[dc.id];
            if (!c) return '—';
            if (c.blocked) {
              return <span className="text-xs text-red-600 dark:text-red-400">Blocked</span>;
            }
            if (c.qtyLimit !== null) {
              return (
                <span className="font-mono text-xs text-amber-600 dark:text-amber-400">
                  Cap {c.qtyLimit}
                </span>
              );
            }
            return <span className="text-xs text-slate-400">Open</span>;
          },
        }
      );
    });

    const allTimeCol: ColumnDef<typeof talmFeatures, ComputedProductReplenRow, unknown> = {
      accessorKey: 'allTimeUnits',
      header: 'All-Time Units',
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums font-medium">
          {Number(info.getValue()).toLocaleString('en-ZA')}
        </span>
      ),
    };

    const recentMonths = monthColumns.slice(-12);
    const matrixCols: ColumnDef<typeof talmFeatures, ComputedProductReplenRow, unknown>[] =
      recentMonths.map((m) => ({
        id: `m_${m}`,
        header: m,
        accessorFn: (row) => row.monthlyUnits[m] ?? 0,
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
            {Number(info.getValue())}
          </span>
        ),
      }));

    return [...baseCols, ...dcCols, allTimeCol, ...matrixCols];
  }, [dcLocations, monthColumns, idFieldName, onSelectProduct]);

  const table = useTable({
    features: talmFeatures,
    data: rows,
    columns,
    state: {
      sorting,
      globalFilter,
      columnVisibility,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    enableMultiSort: true,
  });

  const { rows: tableRows } = table.getRowModel();
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    overscan: 12,
  });

  const virtualRows = virtualizer.getVirtualItems();
  const totalHeight = virtualizer.getTotalSize();

  const flatExportRows = useMemo(() => {
    return tableRows.map((tr) => {
      const r = tr.original;
      const out: Record<string, unknown> = {
        STD_CODE: r.stdCode,
        EXTERNAL_ID: r.externalId ?? '',
        Title: r.title,
        Category: r.categoryName,
        Own_SOH: r.ownWarehouseSoh,
        Retail_SOH: r.totalChannelSoh,
        Coming: r.comingOnOrder,
        Status: r.listingStatus,
        ROS_30d: r.dailyRos,
      };
      dcLocations.forEach((dc) => {
        const c = r.perDc[dc.id];
        out[`${dc.code}_Cover`] = c?.daysCover ?? '';
        out[`${dc.code}_Stock`] = c?.stockAtDc ?? 0;
        out[`${dc.code}_OnWay`] = c?.stockOnWay ?? 0;
        out[`${dc.code}_Sending`] = c?.qtySending ?? 0;
      });
      out.All_Time_Units = r.allTimeUnits;
      monthColumns.forEach((m) => {
        out[m] = r.monthlyUnits[m] ?? 0;
      });
      return out;
    });
  }, [tableRows, dcLocations, monthColumns]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            placeholder="Search TALM Replen matrix..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-slate-500 tabular-nums">
            {tableRows.length} SKUs · Sticky STD CODE
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColumnMenu((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100"
            >
              <Columns3 className="w-3.5 h-3.5" />
              Columns
            </button>
            {showColumnMenu && (
              <div className="absolute right-0 mt-1 w-56 max-h-72 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-lg z-30 p-2 space-y-1">
                {table.getAllLeafColumns().map((col) => (
                  <label
                    key={col.id}
                    className="flex items-center gap-2 px-2 py-1 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 rounded cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={col.getIsVisible()}
                      onChange={col.getToggleVisibilityHandler()}
                    />
                    <span className="truncate">
                      {typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => exportRowsToCsv('talm_replen_matrix', flatExportRows)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => exportRowsToXlsx('talm_replen_matrix', 'TALM Replen', flatExportRows)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            XLSX
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="overflow-auto max-h-[520px] relative">
        <table className="w-full text-left border-collapse text-sm">
          <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header, colIdx) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      onClick={header.column.getToggleSortingHandler()}
                      className={`px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap select-none cursor-pointer ${
                        colIdx === 0
                          ? 'sticky left-0 z-30 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700'
                          : ''
                      }`}
                    >
                      <div className="inline-flex items-center gap-1">
                        <table.FlexRender header={header} />
                        {header.column.getCanSort() && (
                          <span className="text-slate-400">
                            {sorted === 'asc' ? (
                              <ArrowUp className="w-3 h-3" />
                            ) : sorted === 'desc' ? (
                              <ArrowDown className="w-3 h-3" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 opacity-40" />
                            )}
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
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
              return (
                <tr
                  key={row.id}
                  className="h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  {row.getVisibleCells().map((cell, colIdx) => (
                    <td
                      key={cell.id}
                      className={`px-3 py-2 whitespace-nowrap ${
                        colIdx === 0
                          ? 'sticky left-0 z-10 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800'
                          : ''
                      }`}
                    >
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
    </div>
  );
};
