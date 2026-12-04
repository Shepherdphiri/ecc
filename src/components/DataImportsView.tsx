import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Link2,
  Play,
  Save,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  ImporterDryRunResult,
  MARKETPLACE_SALES_FIELDS,
  ParsedSheetData,
  autoGuessMapping,
  buildSampleMarketplaceCsv,
  extractHeaders,
  parseSpreadsheetFile,
  runMarketplaceSalesImport,
} from '../lib/importer';
import { formatZar } from '../lib/business-rules';
import { ImportRun } from '../lib/types';
import { DataTable, DataTableColumnDef } from './DataTable';

export const DataImportsView: React.FC = () => {
  const {
    state,
    currentRole,
    saveImportTemplate,
    commitSalesImport,
    resolveUnmatchedId,
    pushToast,
  } = useWorkspace();

  const isReadOnly = currentRole === 'Viewer';

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    state.importTemplates[0]?.id ?? ''
  );
  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    state.channels[0]?.id ?? ''
  );
  const [parsedFile, setParsedFile] = useState<ParsedSheetData | null>(null);
  const [headerRow, setHeaderRow] = useState<number>(1);
  const [skipDescriptionRows, setSkipDescriptionRows] = useState<number>(0);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [dryRunResult, setDryRunResult] = useState<ImporterDryRunResult | null>(null);
  const [newTemplateName, setNewTemplateName] = useState<string>('');
  const [mappingTargets, setMappingTargets] = useState<Record<string, string>>({});

  const activeTemplate = useMemo(
    () => state.importTemplates.find((t) => t.id === selectedTemplateId) ?? null,
    [state.importTemplates, selectedTemplateId]
  );

  const activeChannel = useMemo(
    () => state.channels.find((c) => c.id === selectedChannelId) ?? state.channels[0],
    [state.channels, selectedChannelId]
  );

  const currentHeaders = useMemo(() => {
    if (!parsedFile) return [];
    return extractHeaders(parsedFile.rawRows, headerRow);
  }, [parsedFile, headerRow]);

  const handleFileLoad = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      setParsedFile(parsed);
      setHeaderRow(parsed.detectedHeaderRow);
      setSkipDescriptionRows(parsed.suggestedSkipDescriptionRows);
      const guessed = autoGuessMapping(parsed.headers, activeTemplate);
      setColumnMapping(guessed);
      setDryRunResult(null);
      pushToast({
        title: 'Spreadsheet parsed',
        description: `${file.name} (${parsed.rawRows.length} raw rows, header row ${parsed.detectedHeaderRow})`,
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to parse file',
        description: err instanceof Error ? err.message : 'Unsupported format',
        variant: 'error',
      });
    }
  };

  const handleLoadSample = async () => {
    const csv = buildSampleMarketplaceCsv();
    const sampleFile = new File([csv], 'sample_marketplace_sales_export.csv', {
      type: 'text/csv',
    });
    await handleFileLoad(sampleFile);
  };

  const handleHeaderRowChange = (nextRow: number) => {
    setHeaderRow(nextRow);
    if (parsedFile) {
      const hdrs = extractHeaders(parsedFile.rawRows, nextRow);
      setColumnMapping(autoGuessMapping(hdrs, activeTemplate));
      setDryRunResult(null);
    }
  };

  const handleDryRun = () => {
    if (!parsedFile || !activeChannel) return;
    const result = runMarketplaceSalesImport({
      rawRows: parsedFile.rawRows,
      headerRow,
      skipDescriptionRows,
      columnMapping,
      channel: activeChannel,
      brands: state.brands,
      categories: state.categories,
      products: state.products,
      listings: state.listings,
    });
    setDryRunResult(result);
    pushToast({
      title: 'Dry-run validation complete',
      description: `${result.rowsOk} valid · ${result.rowsRejected} rejected · ${result.warnings.length} flags`,
      variant: result.rowsRejected > 0 ? 'warning' : 'success',
    });
  };

  const handleCommit = () => {
    if (!parsedFile || !dryRunResult || !activeChannel) return;
    commitSalesImport({
      filename: parsedFile.filename,
      templateId: selectedTemplateId || null,
      channelId: activeChannel.id,
      rowsRead: dryRunResult.rowsRead,
      rowsOk: dryRunResult.rowsOk,
      rowsRejected: dryRunResult.rowsRejected,
      errors: dryRunResult.warnings,
      ordersToUpsert: dryRunResult.ordersToUpsert,
      suggestedBrands: dryRunResult.suggestedBrands,
      detectedCategories: dryRunResult.detectedCategories,
      unmatchedIds: dryRunResult.unmatchedIds,
    });
    setDryRunResult(null);
    setParsedFile(null);
  };

  const handleSaveTemplate = () => {
    if (!newTemplateName.trim()) return;
    saveImportTemplate({
      id: `tpl-${Date.now()}`,
      name: newTemplateName.trim(),
      sourceType: 'marketplace_sales',
      channelId: activeChannel?.id ?? null,
      headerRow,
      skipDescriptionRows,
      columnMapping,
      notes: 'Saved from column-mapping UI',
    });
    setNewTemplateName('');
  };

  type ImportRunRow = ImportRun & Record<string, unknown>;

  const historyColumns: DataTableColumnDef<ImportRunRow>[] = [
    {
      accessorKey: 'createdAt',
      header: 'Timestamp',
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums">
          {String(info.getValue()).slice(0, 16).replace('T', ' ')}
        </span>
      ),
    },
    {
      accessorKey: 'filename',
      header: 'Filename',
      cell: (info) => (
        <span className="font-medium text-xs text-slate-900 dark:text-white">
          {String(info.getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'type',
      header: 'Template Type',
      cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
    },
    {
      accessorKey: 'rowsRead',
      header: 'Rows Read',
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums">{Number(info.getValue())}</span>
      ),
    },
    {
      accessorKey: 'rowsOk',
      header: 'Upserted',
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums text-emerald-600 dark:text-emerald-400">
          {Number(info.getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'rowsRejected',
      header: 'Rejected',
      cell: (info) => {
        const v = Number(info.getValue());
        return (
          <span
            className={`font-mono text-xs tabular-nums ${
              v > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'
            }`}
          >
            {v}
          </span>
        );
      },
    },
    {
      id: 'flags',
      header: 'Flags / Warnings',
      accessorFn: (row) => row.errors.length,
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
          {Number(info.getValue())} flags
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Template-Driven Data Importer
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Upload XLSX or CSV exports, auto-detect header rows, clean #N/A and Excel dates, resolve brand aliases, and dry-run before upserting.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadSample}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/60 whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4" />
          Load Sample Marketplace Export
        </button>
      </div>

      {/* Step 1: Source Setup & Upload Dropzone */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            1. Source & Template
          </h3>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Target Sales Channel
            </label>
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              {state.channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} ({ch.idFieldName})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Import Template
            </label>
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              {state.importTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {activeTemplate?.notes && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                {activeTemplate.notes}
              </p>
            )}
          </div>
        </div>

        <label className="lg:col-span-2 bg-white dark:bg-slate-900 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-lg p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
          <Upload className="w-8 h-8 text-blue-600 mb-3" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {parsedFile ? `Loaded: ${parsedFile.filename}` : 'Drop XLSX or CSV file here, or click to browse'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
            Preserves leading-zero SKUs & barcodes, converts Excel serial dates, strips #N/A literals, and detects section-header category rows automatically.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileLoad(f);
            }}
          />
        </label>
      </div>

      {/* Step 2: Header Detection & Column Mapping UI */}
      {parsedFile && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                2. Header Detection & Column Mapping
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                File: {parsedFile.filename} · {parsedFile.rawRows.length} rows · Sheet: {parsedFile.selectedSheet}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                Header Row:
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, parsedFile.rawRows.length)}
                  value={headerRow}
                  onChange={(e) => handleHeaderRowChange(Number(e.target.value) || 1)}
                  className="w-16 px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
                />
              </label>

              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                Skip Note Rows:
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={skipDescriptionRows}
                  onChange={(e) => setSkipDescriptionRows(Number(e.target.value) || 0)}
                  className="w-14 px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
                />
              </label>

              <button
                type="button"
                onClick={handleDryRun}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Run Dry-Run Preview
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {MARKETPLACE_SALES_FIELDS.map((field) => (
              <div key={field.key} className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {field.label}
                  {field.required && <span className="text-red-500 ml-0.5">*</span>}
                </label>
                <select
                  value={columnMapping[field.key] ?? ''}
                  onChange={(e) =>
                    setColumnMapping((prev) => ({
                      ...prev,
                      [field.key]: e.target.value,
                    }))
                  }
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="">-- Not Mapped --</option>
                  {currentHeaders.map((hdr) => (
                    <option key={hdr} value={hdr}>
                      {hdr}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                placeholder="Save mapping as new template..."
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md w-64"
              />
              <button
                type="button"
                disabled={isReadOnly || !newTemplateName.trim()}
                onClick={handleSaveTemplate}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Save Template
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Dry-Run Preview & Commit */}
      {dryRunResult && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                3. Dry-Run Cleaning & Validation Summary
              </h3>
              <div className="flex flex-wrap items-center gap-3 text-xs mt-1">
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  Read: {dryRunResult.rowsRead}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  Valid: {dryRunResult.rowsOk}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-red-600 dark:text-red-400">
                  Rejected: {dryRunResult.rowsRejected}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  Suggested Brands: {dryRunResult.suggestedBrands.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  Detected Categories: {dryRunResult.detectedCategories.length}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={isReadOnly || dryRunResult.rowsOk === 0}
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Commit {dryRunResult.rowsOk} Upserts to Workspace
            </button>
          </div>

          {dryRunResult.warnings.length > 0 && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-md p-3 space-y-1 max-h-40 overflow-y-auto">
              {dryRunResult.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span className="font-mono">Row {w.row}:</span>
                  <span>{w.message}</span>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 font-semibold">Row</th>
                  <th className="px-3 py-2 font-semibold">Order ID</th>
                  <th className="px-3 py-2 font-semibold">Order Date</th>
                  <th className="px-3 py-2 font-semibold">SKU (String)</th>
                  <th className="px-3 py-2 font-semibold">Resolved Brand</th>
                  <th className="px-3 py-2 font-semibold">Section Category</th>
                  <th className="px-3 py-2 font-semibold text-right">Qty</th>
                  <th className="px-3 py-2 font-semibold text-right">Gross (ZAR)</th>
                  <th className="px-3 py-2 font-semibold text-right">Net (ZAR)</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Cleaning Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dryRunResult.previewRows.map((r) => (
                  <tr key={r.rowNumber} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono tabular-nums">{r.rowNumber}</td>
                    <td className="px-3 py-2 font-mono">{r.orderId}</td>
                    <td className="px-3 py-2 font-mono">{r.orderDate}</td>
                    <td className="px-3 py-2 font-mono">{r.channelSku}</td>
                    <td className="px-3 py-2">
                      {r.brandResolved}
                      {r.brandIsSuggested && (
                        <span className="ml-1 text-[11px] text-amber-600 dark:text-amber-400">
                          (Suggested)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{r.categoryName || '—'}</td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">{r.qty}</td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">
                      {formatZar(r.grossSales, { decimals: 2 })}
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">
                      {formatZar(r.netSales, { decimals: 2 })}
                    </td>
                    <td className="px-3 py-2">{r.saleStatus}</td>
                    <td className="px-3 py-2 text-slate-500">
                      {r.notes.length > 0 ? r.notes.join(' · ') : 'Clean'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Unmatched Channel IDs Editor */}
      {state.unmatchedChannelIds.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Unmatched Channel IDs ({state.unmatchedChannelIds.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Map unrecognised external IDs or channel SKUs to a canonical Product stdCode.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {state.unmatchedChannelIds.map((u) => {
              const ch = state.channels.find((c) => c.id === u.channelId);
              return (
                <div
                  key={u.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="text-xs">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {u.channelSku}
                    </span>
                    {u.externalId && (
                      <span className="ml-2 font-mono text-slate-500">
                        ({ch?.idFieldName || 'ID'}: {u.externalId})
                      </span>
                    )}
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-300">{u.productTitle}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Map ${u.channelSku} to product`}
                      value={mappingTargets[u.id] || state.products[0]?.stdCode || ''}
                      onChange={(e) =>
                        setMappingTargets((m) => ({ ...m, [u.id]: e.target.value }))
                      }
                      className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                    >
                      {state.products.map((p) => (
                        <option key={p.stdCode} value={p.stdCode}>
                          {p.stdCode} — {p.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() =>
                        resolveUnmatchedId(
                          u.id,
                          mappingTargets[u.id] || state.products[0]?.stdCode
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Link Product
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Import History */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Import Run History
        </h3>
        <DataTable
          data={state.importRuns as ImportRunRow[]}
          columns={historyColumns}
          exportFileName="ecom_import_runs"
          searchPlaceholder="Search import history..."
          maxHeight={280}
        />
      </section>
    </div>
  );
};
