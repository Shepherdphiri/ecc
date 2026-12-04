import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Link2,
  Play,
  Plus,
  Save,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  CostImportResult,
  ImportErrorRow,
  ImporterDryRunResult,
  MARKETPLACE_SALES_FIELDS,
  ParsedSheetData,
  ReturnsImportResult,
  SohImportResult,
  autoGuessMapping,
  buildBlankCsvTemplate,
  extractHeaders,
  parseSpreadsheetFile,
  runCostHistoryImport,
  runMarketplaceSalesImport,
  runReturnsImport,
  runSohImport,
} from '../lib/importer';
import { formatZar } from '../lib/business-rules';
import { exportRowsToCsv, exportRowsToXlsx } from '../lib/export';
import { ImportRun, isReadOnlyRole } from '../lib/types';
import { DataTable, DataTableColumnDef } from './DataTable';

export type UploadModuleType = 'sales' | 'soh' | 'cost' | 'returns';

interface DataImportsViewProps {
  initialModule?: UploadModuleType;
}

export const DataImportsView: React.FC<DataImportsViewProps> = ({ initialModule }) => {
  const {
    state,
    currentRole,
    saveImportTemplate,
    saveChannel,
    commitSalesImport,
    commitSohImport,
    commitCostImport,
    commitReturnsImport,
    resolveUnmatchedId,
    pushToast,
  } = useWorkspace();

  const isReadOnly = isReadOnlyRole(currentRole);

  const [uploadModule, setUploadModule] = useState<UploadModuleType>(initialModule ?? 'soh');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    state.importTemplates[0]?.id ?? ''
  );
  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    state.channels[0]?.id ?? ''
  );
  const [quickChName, setQuickChName] = useState('');
  const [quickChCode, setQuickChCode] = useState('');

  const [parsedFile, setParsedFile] = useState<ParsedSheetData | null>(null);
  const [headerRow, setHeaderRow] = useState<number>(1);
  const [skipDescriptionRows, setSkipDescriptionRows] = useState<number>(0);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});

  // Validation / Dry-run states per module
  const [salesDryRun, setSalesDryRun] = useState<ImporterDryRunResult | null>(null);
  const [sohResult, setSohResult] = useState<SohImportResult | null>(null);
  const [costResult, setCostResult] = useState<CostImportResult | null>(null);
  const [returnsResult, setReturnsResult] = useState<ReturnsImportResult | null>(null);

  const [newTemplateName, setNewTemplateName] = useState<string>('');
  const [mappingTargets, setMappingTargets] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialModule) {
      setUploadModule(initialModule);
      setParsedFile(null);
      setSalesDryRun(null);
      setSohResult(null);
      setCostResult(null);
      setReturnsResult(null);
    }
  }, [initialModule]);

  useEffect(() => {
    if (!selectedChannelId && state.channels.length > 0) {
      setSelectedChannelId(state.channels[0].id);
    }
  }, [state.channels, selectedChannelId]);

  const activeTemplate = useMemo(
    () => state.importTemplates.find((t) => t.id === selectedTemplateId) ?? null,
    [state.importTemplates, selectedTemplateId]
  );

  const activeChannel = useMemo(
    () => state.channels.find((c) => c.id === selectedChannelId) ?? state.channels[0] ?? null,
    [state.channels, selectedChannelId]
  );

  const currentHeaders = useMemo(() => {
    if (!parsedFile) return [];
    return extractHeaders(parsedFile.rawRows, headerRow);
  }, [parsedFile, headerRow]);

  const clearPreviews = () => {
    setSalesDryRun(null);
    setSohResult(null);
    setCostResult(null);
    setReturnsResult(null);
  };

  const handleModuleSwitch = (mod: UploadModuleType) => {
    setUploadModule(mod);
    setParsedFile(null);
    clearPreviews();
  };

  const handleFileLoad = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      setParsedFile(parsed);
      setHeaderRow(parsed.detectedHeaderRow);
      setSkipDescriptionRows(parsed.suggestedSkipDescriptionRows);
      const guessed = autoGuessMapping(parsed.headers, activeTemplate);
      setColumnMapping(guessed);
      clearPreviews();
      pushToast({
        title: 'Spreadsheet parsed',
        description: `${file.name} (${parsed.rawRows.length} rows, header row ${parsed.detectedHeaderRow})`,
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

  const handleDownloadTemplate = () => {
    const csv = buildBlankCsvTemplate(uploadModule);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${uploadModule}_blank_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleQuickAddChannel = () => {
    if (!quickChName.trim() || !quickChCode.trim()) return;
    const chId = `ch-${Date.now()}`;
    saveChannel({
      id: chId,
      code: quickChCode.trim().toUpperCase(),
      name: quickChName.trim(),
      type: 'marketplace',
      idFieldName: 'SKU',
      commissionPct: 0,
      feeModel: {
        fulfilmentFeePerUnit: 0,
        paymentGatewayPct: 0,
        storageFeeMonthly: 0,
        notes: 'Created from Data Imports',
      },
      activeStatuses: ['Active', 'Buyable'],
      exportColumns: ['SKU', 'Title', 'Qty'],
      active: true,
    });
    setSelectedChannelId(chId);
    setQuickChName('');
    setQuickChCode('');
  };

  const handleHeaderRowChange = (nextRow: number) => {
    setHeaderRow(nextRow);
    if (parsedFile) {
      const hdrs = extractHeaders(parsedFile.rawRows, nextRow);
      setColumnMapping(autoGuessMapping(hdrs, activeTemplate));
      clearPreviews();
    }
  };

  const handleDryRun = () => {
    if (!parsedFile) return;

    if (uploadModule === 'sales') {
      if (!activeChannel) {
        pushToast({
          title: 'Sales channel required',
          description: 'Create or select a sales channel before validating sales transactions.',
          variant: 'warning',
        });
        return;
      }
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
      setSalesDryRun(result);
      pushToast({
        title: 'Sales validation complete',
        description: `${result.rowsOk} valid · ${result.rowsRejected} rejected`,
        variant: result.rowsRejected > 0 ? 'warning' : 'success',
      });
      return;
    }

    if (uploadModule === 'soh') {
      const result = runSohImport({
        rawRows: parsedFile.rawRows,
        headerRow,
        skipDescriptionRows,
        products: state.products,
        locations: state.locations,
      });
      setSohResult(result);
      pushToast({
        title: 'SOH validation complete',
        description: `${result.rowsOk} valid · ${result.rowsRejected} rejected`,
        variant: result.rowsRejected > 0 ? 'warning' : 'success',
      });
      return;
    }

    if (uploadModule === 'cost') {
      const result = runCostHistoryImport({
        rawRows: parsedFile.rawRows,
        headerRow,
        skipDescriptionRows,
        businessId: state.activeBusinessId,
        filename: parsedFile.filename,
        products: state.products,
      });
      setCostResult(result);
      pushToast({
        title: 'Cost validation complete',
        description: `${result.rowsOk} valid · ${result.rowsRejected} rejected`,
        variant: result.rowsRejected > 0 ? 'warning' : 'success',
      });
      return;
    }

    if (uploadModule === 'returns') {
      const result = runReturnsImport({
        rawRows: parsedFile.rawRows,
        headerRow,
        skipDescriptionRows,
        products: state.products,
        channels: state.channels,
      });
      setReturnsResult(result);
      pushToast({
        title: 'Returns validation complete',
        description: `${result.rowsOk} valid · ${result.rowsRejected} rejected`,
        variant: result.rowsRejected > 0 ? 'warning' : 'success',
      });
    }
  };

  const handleCommit = () => {
    if (!parsedFile) return;

    if (uploadModule === 'sales' && salesDryRun && activeChannel) {
      commitSalesImport({
        filename: parsedFile.filename,
        templateId: selectedTemplateId || null,
        channelId: activeChannel.id,
        rowsRead: salesDryRun.rowsRead,
        rowsOk: salesDryRun.rowsOk,
        rowsRejected: salesDryRun.rowsRejected,
        errors: salesDryRun.warnings,
        ordersToUpsert: salesDryRun.ordersToUpsert,
        productsToUpsert: salesDryRun.productsToUpsert,
        suggestedBrands: salesDryRun.suggestedBrands,
        detectedCategories: salesDryRun.detectedCategories,
        unmatchedIds: salesDryRun.unmatchedIds,
      });
    } else if (uploadModule === 'soh' && sohResult) {
      commitSohImport({
        filename: parsedFile.filename,
        rowsRead: sohResult.rowsRead,
        rowsOk: sohResult.rowsOk,
        rowsRejected: sohResult.rowsRejected,
        productsToUpsert: sohResult.productsToUpsert,
        locationsToCreate: sohResult.locationsToCreate,
        snapshotPatches: sohResult.snapshotPatches,
      });
    } else if (uploadModule === 'cost' && costResult) {
      commitCostImport({
        filename: parsedFile.filename,
        rowsRead: costResult.rowsRead,
        rowsOk: costResult.rowsOk,
        rowsRejected: costResult.rowsRejected,
        costRecords: costResult.costRecords,
      });
    } else if (uploadModule === 'returns' && returnsResult) {
      commitReturnsImport({
        filename: parsedFile.filename,
        rowsRead: returnsResult.rowsRead,
        rowsOk: returnsResult.rowsOk,
        rowsRejected: returnsResult.rowsRejected,
        returnsToUpsert: returnsResult.returnsToUpsert,
      });
    }

    clearPreviews();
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

  const activeErrorRows: ImportErrorRow[] = useMemo(() => {
    if (sohResult) return sohResult.errorRows;
    if (costResult) return costResult.errorRows;
    if (returnsResult) return returnsResult.errorRows;
    if (salesDryRun) {
      return salesDryRun.previewRows
        .filter((r) => !r.valid)
        .map((r) => ({
          rowNumber: r.rowNumber,
          sku: r.channelSku,
          field: 'Sales Order',
          reason: r.notes.join('; '),
        }));
    }
    return [];
  }, [sohResult, costResult, returnsResult, salesDryRun]);

  const activeSummary = useMemo(() => {
    if (salesDryRun) {
      return {
        read: salesDryRun.rowsRead,
        ok: salesDryRun.rowsOk,
        rejected: salesDryRun.rowsRejected,
      };
    }
    if (sohResult) return { read: sohResult.rowsRead, ok: sohResult.rowsOk, rejected: sohResult.rowsRejected };
    if (costResult) return { read: costResult.rowsRead, ok: costResult.rowsOk, rejected: costResult.rowsRejected };
    if (returnsResult) return { read: returnsResult.rowsRead, ok: returnsResult.rowsOk, rejected: returnsResult.rowsRejected };
    return null;
  }, [salesDryRun, sohResult, costResult, returnsResult]);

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
      header: 'Module Type',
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
      header: 'Rows Imported',
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums text-emerald-600 dark:text-emerald-400">
          {Number(info.getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'rowsRejected',
      header: 'Rows Rejected',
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
      header: 'Flags',
      accessorFn: (row) => row.errors.length,
      cell: (info) => (
        <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
          {Number(info.getValue())} flags
        </span>
      ),
    },
  ];

  const moduleMeta: Record<UploadModuleType, { title: string; fieldsHint: string; templateLabel: string }> = {
    sales: {
      title: 'Marketplace Sales Upload',
      fieldsHint: 'Auto-detects columns across marketplaces, matches universal SKU, validates rows, and skips bad rows safely.',
      templateLabel: 'Blank Sales CSV Template',
    },
    soh: {
      title: 'SOH Master Inventory Upload',
      fieldsHint: 'Required columns: SKU, Description, Stock On Hand, Warehouse, Location. Creates missing SKUs/locations & computes replenishment.',
      templateLabel: 'Blank SOH CSV Template',
    },
    cost: {
      title: 'Supplier Cost History Upload',
      fieldsHint: 'Required columns: SKU, Cost, Effective Date. Preserves historical pricing & updates current SKU cost.',
      templateLabel: 'Blank Cost CSV Template',
    },
    returns: {
      title: 'Marketplace Returns Upload',
      fieldsHint: 'Required columns: SKU, Reason, Quantity, Value, Marketplace, Date. Updates return rates & quality alerts.',
      templateLabel: 'Blank Returns CSV Template',
    },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Universal Data Import Engine
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Row-level validation continues past rejected rows and produces an exportable Error Report without halting valid records.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/60 whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4" />
          {moduleMeta[uploadModule].templateLabel}
        </button>
      </div>

      {/* 4 Upload Modules Switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {(
          [
            { id: 'soh', label: 'SOH Upload' },
            { id: 'sales', label: 'Sales Uploads' },
            { id: 'cost', label: 'Cost Upload' },
            { id: 'returns', label: 'Returns Upload' },
          ] as Array<{ id: UploadModuleType; label: string }>
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => handleModuleSwitch(m.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              uploadModule === m.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Step 1: Source Setup & Upload Dropzone */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            1. {moduleMeta[uploadModule].title}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {moduleMeta[uploadModule].fieldsHint}
          </p>

          {uploadModule === 'sales' && (
            <>
              {state.channels.length === 0 ? (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md space-y-2">
                  <p className="text-xs text-amber-800 dark:text-amber-200 font-medium">
                    No sales channels configured yet. Add one below before validating sales files:
                  </p>
                  <div className="flex flex-col gap-2">
                    <input
                      type="text"
                      value={quickChCode}
                      onChange={(e) => setQuickChCode(e.target.value)}
                      placeholder="Channel code (e.g. TAKEALOT)"
                      className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                    />
                    <input
                      type="text"
                      value={quickChName}
                      onChange={(e) => setQuickChName(e.target.value)}
                      placeholder="Channel name"
                      className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                    />
                    <button
                      type="button"
                      disabled={isReadOnly || !quickChCode.trim() || !quickChName.trim()}
                      onClick={handleQuickAddChannel}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Sales Channel
                    </button>
                  </div>
                </div>
              ) : (
                <>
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
                          {ch.name} (Universal SKU)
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
                      <option value="">Auto-detect columns</option>
                      {state.importTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <label className="lg:col-span-2 bg-white dark:bg-slate-900 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-lg p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
          <Upload className="w-8 h-8 text-blue-600 mb-3" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {parsedFile ? `Loaded: ${parsedFile.filename}` : `Drop XLSX or CSV file for ${moduleMeta[uploadModule].title}`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
            Preserves leading-zero SKUs, converts Excel dates, strips #N/A literals, validates row-by-row, and flags rejected rows separately.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileLoad(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {/* Step 2: Header Detection & Dry-Run Trigger */}
      {parsedFile && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                2. Header Detection & Validation
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                File: {parsedFile.filename} · {parsedFile.rawRows.length} raw rows · Sheet: {parsedFile.selectedSheet}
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
                Validate & Preview
              </button>
            </div>
          </div>

          {uploadModule === 'sales' && (
            <>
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
            </>
          )}
        </div>
      )}

      {/* Step 3: Dry-Run Result & Downloadable Error Report */}
      {activeSummary && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                3. Validation Summary & Error Report
              </h3>
              <div className="flex flex-wrap items-center gap-3 text-xs mt-1">
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  Read: {activeSummary.read}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                  Rows Imported (Valid): {activeSummary.ok}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-red-600 dark:text-red-400 font-semibold">
                  Rows Rejected: {activeSummary.rejected}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeErrorRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportRowsToCsv(`${uploadModule}_error_report`, activeErrorRows)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-md hover:bg-amber-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Error Report ({activeErrorRows.length})
                </button>
              )}

              <button
                type="button"
                disabled={isReadOnly || activeSummary.ok === 0}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                Commit {activeSummary.ok} Valid Rows
              </button>
            </div>
          </div>

          {activeErrorRows.length > 0 && (
            <div className="bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-md p-3 space-y-1 max-h-40 overflow-y-auto">
              <div className="text-xs font-semibold text-red-800 dark:text-red-200 mb-1">
                Rejected Rows (Valid rows above will still import cleanly):
              </div>
              {activeErrorRows.map((err, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-mono">Row {err.rowNumber}</span>
                  <span className="font-mono font-semibold">{err.sku}</span>
                  <span>·</span>
                  <span>{err.reason}</span>
                </div>
              ))}
            </div>
          )}

          {/* Module-specific preview tables */}
          {salesDryRun && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Row</th>
                    <th className="px-3 py-2 font-semibold">Order ID</th>
                    <th className="px-3 py-2 font-semibold">Order Date</th>
                    <th className="px-3 py-2 font-semibold">SKU</th>
                    <th className="px-3 py-2 font-semibold">Brand</th>
                    <th className="px-3 py-2 font-semibold text-right">Qty</th>
                    <th className="px-3 py-2 font-semibold text-right">Gross (ZAR)</th>
                    <th className="px-3 py-2 font-semibold text-right">Net (ZAR)</th>
                    <th className="px-3 py-2 font-semibold">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {salesDryRun.previewRows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 font-mono tabular-nums">{r.rowNumber}</td>
                      <td className="px-3 py-2 font-mono">{r.orderId}</td>
                      <td className="px-3 py-2 font-mono">{r.orderDate}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{r.channelSku}</td>
                      <td className="px-3 py-2">{r.brandResolved}</td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">{r.qty}</td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {formatZar(r.grossSales, { decimals: 2 })}
                      </td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {formatZar(r.netSales, { decimals: 2 })}
                      </td>
                      <td className="px-3 py-2">
                        {r.notes.length > 0 ? r.notes.join(' · ') : 'Valid'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {sohResult && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Row</th>
                    <th className="px-3 py-2 font-semibold">SKU</th>
                    <th className="px-3 py-2 font-semibold">Description</th>
                    <th className="px-3 py-2 font-semibold">Warehouse</th>
                    <th className="px-3 py-2 font-semibold">Location</th>
                    <th className="px-3 py-2 font-semibold text-right">SOH</th>
                    <th className="px-3 py-2 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sohResult.previewRows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{r.sku}</td>
                      <td className="px-3 py-2">{r.description}</td>
                      <td className="px-3 py-2 font-mono">{r.warehouse}</td>
                      <td className="px-3 py-2 font-mono">{r.location}</td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">{r.stockOnHand}</td>
                      <td className={`px-3 py-2 ${r.valid ? 'text-emerald-600' : 'text-red-600'}`}>
                        {r.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {costResult && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">SKU</th>
                    <th className="px-3 py-2 font-semibold text-right">New Cost (ZAR)</th>
                    <th className="px-3 py-2 font-semibold">Effective Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {costResult.costRecords.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-mono font-semibold">{c.sku}</td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {formatZar(c.cost, { decimals: 2 })}
                      </td>
                      <td className="px-3 py-2 font-mono">{c.effectiveDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {returnsResult && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">RRN</th>
                    <th className="px-3 py-2 font-semibold">SKU</th>
                    <th className="px-3 py-2 font-semibold">Reason</th>
                    <th className="px-3 py-2 font-semibold text-right">Qty</th>
                    <th className="px-3 py-2 font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {returnsResult.returnsToUpsert.map((r) => (
                    <tr key={r.rrn}>
                      <td className="px-3 py-2 font-mono">{r.rrn}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{r.productId}</td>
                      <td className="px-3 py-2">{r.reason}</td>
                      <td className="px-3 py-2 font-mono text-right">{r.qtyAccepted}</td>
                      <td className="px-3 py-2 font-mono">{r.requestDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Exception SKU Mismatch Queue (Only populated if SKU mismatch is detected) */}
      {state.unmatchedChannelIds.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Detected SKU Mismatches ({state.unmatchedChannelIds.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Marketplaces share the universal SKU key; map rows only when a channel file contains an unrecognised SKU.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {state.unmatchedChannelIds.map((u) => (
              <div
                key={u.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {u.channelSku}
                  </span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-slate-300">{u.productTitle}</span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Map ${u.channelSku} to SKU`}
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
                    Link SKU
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Upload History */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Upload Audit History
          </h3>
          {state.importRuns.length > 0 && (
            <button
              type="button"
              onClick={() => exportRowsToXlsx('upload_audit_history', 'Uploads', state.importRuns as ImportRunRow[])}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Export Audit XLSX
            </button>
          )}
        </div>
        {state.importRuns.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No files uploaded yet. Select a module above to import SOH, sales, cost history, or returns data.
          </div>
        ) : (
          <DataTable
            data={state.importRuns as ImportRunRow[]}
            columns={historyColumns}
            exportFileName="ecom_import_runs"
            searchPlaceholder="Search upload history..."
            maxHeight={280}
          />
        )}
      </section>
    </div>
  );
};
