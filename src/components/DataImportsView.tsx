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
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  COST_FIELDS,
  CostImportResult,
  ImportErrorRow,
  ImporterDryRunResult,
  MARKETPLACE_SALES_FIELDS,
  ParsedSheetData,
  RETURNS_FIELDS,
  ReturnsImportResult,
  SOH_FIELDS,
  SohImportResult,
  autoGuessModuleMapping,
  buildBlankCsvTemplate,
  detectImportModule,
  extractHeaders,
  parseSpreadsheetFile,
  runCostHistoryImport,
  runMarketplaceSalesImport,
  runReturnsImport,
  runSohImport,
  selectSheetFromParsed,
} from '../lib/importer';
import { formatZar } from '../lib/business-rules';
import { exportRowsToCsv, exportRowsToXlsx } from '../lib/export';
import { Channel, ImportRun, isReadOnlyRole } from '../lib/types';
import { DataTable, DataTableColumnDef } from './DataTable';

export type UploadModuleType = 'sales' | 'soh' | 'cost' | 'returns';

interface DataImportsViewProps {
  initialModule?: UploadModuleType;
}

interface AutoCommitReport {
  filename: string;
  sheetName: string;
  headerRow: number;
  module: UploadModuleType;
  rowsRead: number;
  rowsOk: number;
  rowsRejected: number;
  errorRows: ImportErrorRow[];
  detectedMapping: Record<string, string>;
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
  const [autoProceed, setAutoProceed] = useState<boolean>(true);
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
  const [lastAutoReport, setLastAutoReport] = useState<AutoCommitReport | null>(null);
  const [showManualReview, setShowManualReview] = useState<boolean>(false);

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
      setLastAutoReport(null);
      setShowManualReview(false);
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

  const moduleFieldDefs = useMemo(() => {
    switch (uploadModule) {
      case 'soh':
        return SOH_FIELDS;
      case 'cost':
        return COST_FIELDS;
      case 'returns':
        return RETURNS_FIELDS;
      case 'sales':
        return MARKETPLACE_SALES_FIELDS;
    }
  }, [uploadModule]);

  const clearPreviews = () => {
    setSalesDryRun(null);
    setSohResult(null);
    setCostResult(null);
    setReturnsResult(null);
  };

  const handleModuleSwitch = (mod: UploadModuleType) => {
    setUploadModule(mod);
    clearPreviews();
    if (parsedFile) {
      const hdrs = extractHeaders(parsedFile.rawRows, headerRow);
      setColumnMapping(autoGuessModuleMapping(mod, hdrs, mod === 'sales' ? activeTemplate : null));
    }
  };

  const ensureSalesChannel = (filename: string, headers: string[] = []): Channel => {
    if (activeChannel) return activeChannel;
    const baseName = filename.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9 ]/g, ' ').trim();
    const shortName = baseName.slice(0, 24) || 'Primary Channel';
    const chId = `ch-${Date.now()}`;
    const hasTsin = headers.some((h) => /^tsin$/i.test(h.trim()));
    const newCh: Channel = {
      id: chId,
      code: (shortName.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'MAIN').toUpperCase(),
      name: shortName,
      type: 'marketplace',
      idFieldName: hasTsin ? 'TSIN' : 'SKU',
      commissionPct: 0,
      feeModel: {
        fulfilmentFeePerUnit: 0,
        paymentGatewayPct: 0,
        storageFeeMonthly: 0,
        notes: 'Auto-created during file import',
      },
      activeStatuses: ['Active', 'Buyable'],
      exportColumns: ['SKU', 'Title', 'Qty'],
      active: true,
    };
    saveChannel(newCh);
    setSelectedChannelId(chId);
    return newCh;
  };

  const runDryRunForModule = (
    mod: UploadModuleType,
    parsed: ParsedSheetData,
    hdrRow: number,
    skipRows: number,
    mapping: Record<string, string>,
    channelOverride?: Channel
  ) => {
    if (mod === 'sales') {
      const ch = channelOverride ?? activeChannel ?? ensureSalesChannel(parsed.filename, parsed.headers);
      const res = runMarketplaceSalesImport({
        rawRows: parsed.rawRows,
        headerRow: hdrRow,
        skipDescriptionRows: skipRows,
        columnMapping: mapping,
        channel: ch,
        brands: state.brands,
        categories: state.categories,
        products: state.products,
        listings: state.listings,
        locations: state.locations,
        filename: parsed.filename,
      });
      return { mod, res, channel: ch } as const;
    }
    if (mod === 'soh') {
      const res = runSohImport({
        rawRows: parsed.rawRows,
        headerRow: hdrRow,
        skipDescriptionRows: skipRows,
        columnMapping: mapping,
        filename: parsed.filename,
        products: state.products,
        locations: state.locations,
      });
      return { mod, res } as const;
    }
    if (mod === 'cost') {
      const res = runCostHistoryImport({
        rawRows: parsed.rawRows,
        headerRow: hdrRow,
        skipDescriptionRows: skipRows,
        columnMapping: mapping,
        businessId: state.activeBusinessId,
        filename: parsed.filename,
        products: state.products,
      });
      return { mod, res } as const;
    }
    const res = runReturnsImport({
      rawRows: parsed.rawRows,
      headerRow: hdrRow,
      skipDescriptionRows: skipRows,
      columnMapping: mapping,
      filename: parsed.filename,
      products: state.products,
      channels: state.channels,
    });
    return { mod, res } as const;
  };

  const handleFileLoad = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      const detected = detectImportModule(parsed.headers, file.name);
      let targetModule: UploadModuleType = uploadModule;

      // Auto-switch module when filename/headers strongly indicate another module or current module yields 0
      let guessed = autoGuessModuleMapping(
        targetModule,
        parsed.headers,
        targetModule === 'sales' ? activeTemplate : null
      );

      if (autoProceed && detected.confidence === 'high' && detected.module !== targetModule) {
        targetModule = detected.module;
        setUploadModule(targetModule);
        guessed = autoGuessModuleMapping(
          targetModule,
          parsed.headers,
          targetModule === 'sales' ? activeTemplate : null
        );
      }

      setParsedFile(parsed);
      setHeaderRow(parsed.detectedHeaderRow);
      setSkipDescriptionRows(parsed.suggestedSkipDescriptionRows);
      setColumnMapping(guessed);
      clearPreviews();
      setLastAutoReport(null);

      if (!autoProceed) {
        setShowManualReview(true);
        pushToast({
          title: 'Spreadsheet parsed',
          description: `${file.name} (${parsed.selectedSheet}, header row ${parsed.detectedHeaderRow})`,
          variant: 'info',
        });
        return;
      }

      // Auto-detect and proceed immediately
      const outcome = runDryRunForModule(
        targetModule,
        parsed,
        parsed.detectedHeaderRow,
        parsed.suggestedSkipDescriptionRows,
        guessed
      );

      if (outcome.mod === 'soh') {
        const res = outcome.res;
        if (res.rowsOk > 0 && !isReadOnly) {
          commitSohImport({
            filename: parsed.filename,
            snapshotDate: res.snapshotDate,
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            productsToUpsert: res.productsToUpsert,
            locationsToCreate: res.locationsToCreate,
            snapshotPatches: res.snapshotPatches,
          });
          setLastAutoReport({
            filename: parsed.filename,
            sheetName: parsed.selectedSheet,
            headerRow: parsed.detectedHeaderRow,
            module: 'soh',
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            errorRows: res.errorRows,
            detectedMapping: res.detectedMapping,
          });
          setShowManualReview(false);
          return;
        }
        setSohResult(res);
        setShowManualReview(true);
      } else if (outcome.mod === 'sales') {
        const res = outcome.res;
        if (res.rowsOk > 0 && !isReadOnly) {
          commitSalesImport({
            filename: parsed.filename,
            templateId: selectedTemplateId || null,
            channelId: outcome.channel.id,
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            errors: res.warnings,
            ordersToUpsert: res.ordersToUpsert,
            productsToUpsert: res.productsToUpsert,
            listingsToUpsert: res.listingsToUpsert,
            locationsToCreate: res.locationsToCreate,
            stockSnapshotsToUpsert: res.stockSnapshotsToUpsert,
            suggestedBrands: res.suggestedBrands,
            detectedCategories: res.detectedCategories,
            unmatchedIds: res.unmatchedIds,
          });
          setLastAutoReport({
            filename: parsed.filename,
            sheetName: parsed.selectedSheet,
            headerRow: parsed.detectedHeaderRow,
            module: 'sales',
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            errorRows: res.previewRows
              .filter((r) => !r.valid)
              .map((r) => ({
                rowNumber: r.rowNumber,
                sku: r.channelSku,
                field: 'Sales Order',
                reason: r.notes.join('; '),
              })),
            detectedMapping: guessed,
          });
          setShowManualReview(false);
          return;
        }
        setSalesDryRun(res);
        setShowManualReview(true);
      } else if (outcome.mod === 'cost') {
        const res = outcome.res;
        if (res.rowsOk > 0 && !isReadOnly) {
          commitCostImport({
            filename: parsed.filename,
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            costRecords: res.costRecords,
          });
          setLastAutoReport({
            filename: parsed.filename,
            sheetName: parsed.selectedSheet,
            headerRow: parsed.detectedHeaderRow,
            module: 'cost',
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            errorRows: res.errorRows,
            detectedMapping: res.detectedMapping,
          });
          setShowManualReview(false);
          return;
        }
        setCostResult(res);
        setShowManualReview(true);
      } else {
        const res = outcome.res;
        if (res.rowsOk > 0 && !isReadOnly) {
          commitReturnsImport({
            filename: parsed.filename,
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            returnsToUpsert: res.returnsToUpsert,
          });
          setLastAutoReport({
            filename: parsed.filename,
            sheetName: parsed.selectedSheet,
            headerRow: parsed.detectedHeaderRow,
            module: 'returns',
            rowsRead: res.rowsRead,
            rowsOk: res.rowsOk,
            rowsRejected: res.rowsRejected,
            errorRows: res.errorRows,
            detectedMapping: res.detectedMapping,
          });
          setShowManualReview(false);
          return;
        }
        setReturnsResult(res);
        setShowManualReview(true);
      }

      pushToast({
        title: 'Column mapping review required',
        description: `Detected 0 valid rows automatically in ${file.name}. Adjust columns below and re-validate.`,
        variant: 'warning',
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

  const handleSheetChange = (sheetName: string) => {
    if (!parsedFile) return;
    const switched = selectSheetFromParsed(parsedFile, sheetName);
    setParsedFile(switched);
    setHeaderRow(switched.detectedHeaderRow);
    setSkipDescriptionRows(switched.suggestedSkipDescriptionRows);
    setColumnMapping(
      autoGuessModuleMapping(
        uploadModule,
        switched.headers,
        uploadModule === 'sales' ? activeTemplate : null
      )
    );
    clearPreviews();
  };

  const handleHeaderRowChange = (nextRow: number) => {
    setHeaderRow(nextRow);
    if (parsedFile) {
      const hdrs = extractHeaders(parsedFile.rawRows, nextRow);
      setColumnMapping(
        autoGuessModuleMapping(uploadModule, hdrs, uploadModule === 'sales' ? activeTemplate : null)
      );
      clearPreviews();
    }
  };

  const handleDryRun = () => {
    if (!parsedFile) return;
    clearPreviews();

    if (uploadModule === 'sales') {
      const ch = activeChannel ?? ensureSalesChannel(parsedFile.filename, parsedFile.headers);
      const result = runMarketplaceSalesImport({
        rawRows: parsedFile.rawRows,
        headerRow,
        skipDescriptionRows,
        columnMapping,
        channel: ch,
        brands: state.brands,
        categories: state.categories,
        products: state.products,
        listings: state.listings,
        locations: state.locations,
        filename: parsedFile.filename,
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
        columnMapping,
        filename: parsedFile.filename,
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
        columnMapping,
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
        columnMapping,
        filename: parsedFile.filename,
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

    if (uploadModule === 'sales' && salesDryRun) {
      const ch = activeChannel ?? ensureSalesChannel(parsedFile.filename, parsedFile.headers);
      commitSalesImport({
        filename: parsedFile.filename,
        templateId: selectedTemplateId || null,
        channelId: ch.id,
        rowsRead: salesDryRun.rowsRead,
        rowsOk: salesDryRun.rowsOk,
        rowsRejected: salesDryRun.rowsRejected,
        errors: salesDryRun.warnings,
        ordersToUpsert: salesDryRun.ordersToUpsert,
        productsToUpsert: salesDryRun.productsToUpsert,
        listingsToUpsert: salesDryRun.listingsToUpsert,
        locationsToCreate: salesDryRun.locationsToCreate,
        stockSnapshotsToUpsert: salesDryRun.stockSnapshotsToUpsert,
        suggestedBrands: salesDryRun.suggestedBrands,
        detectedCategories: salesDryRun.detectedCategories,
        unmatchedIds: salesDryRun.unmatchedIds,
      });
    } else if (uploadModule === 'soh' && sohResult) {
      commitSohImport({
        filename: parsedFile.filename,
        snapshotDate: sohResult.snapshotDate,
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
    setShowManualReview(false);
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
    soh: {
      title: 'SOH Master Inventory Upload',
      fieldsHint:
        'Flexibly detects SKU / Item No., Stock On Hand / In Stock, Description, Bar Code, List Price, and optional Warehouse / Location across any sheet.',
      templateLabel: 'Blank SOH CSV Template',
    },
    sales: {
      title: 'Marketplace Sales Upload',
      fieldsHint:
        'Auto-detects sheets, header rows, and columns across marketplaces, matches universal SKU, validates rows, and proceeds automatically.',
      templateLabel: 'Blank Sales CSV Template',
    },
    cost: {
      title: 'Supplier Cost History Upload',
      fieldsHint:
        'Auto-detects SKU / Item No., Cost / Price, and optional Effective Date. Preserves historical pricing & updates SKU cost.',
      templateLabel: 'Blank Cost CSV Template',
    },
    returns: {
      title: 'Marketplace Returns Upload',
      fieldsHint:
        'Auto-detects SKU / Item No., Quantity, Reason, Value, Marketplace, and optional Date. Updates return rates & quality alerts.',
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
            Automatically detects sheets, header rows, and flexible column names across all files—validating and importing valid rows immediately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoProceed}
              onChange={(e) => setAutoProceed(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
            <span>Auto-detect &amp; Proceed</span>
          </label>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/60 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {moduleMeta[uploadModule].templateLabel}
          </button>
        </div>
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
                <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md space-y-2">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Optional: add a sales channel below, or drop a file and one will be created automatically.
                  </p>
                  <div className="flex flex-col gap-2">
                    <input
                      type="text"
                      value={quickChCode}
                      onChange={(e) => setQuickChCode(e.target.value)}
                      placeholder="Channel code"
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
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-lg">
            {autoProceed
              ? 'Auto-detect & Proceed is active: dropping a file detects the sheet, headers, and columns, and imports valid rows immediately.'
              : 'Manual Review is active: you can inspect sheets and override column mappings before committing.'}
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

      {/* Auto-Detected & Committed Banner */}
      {lastAutoReport && !showManualReview && (
        <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Auto-detected &amp; Imported: {lastAutoReport.filename} ({lastAutoReport.module.toUpperCase()})
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  Sheet <span className="font-mono">{lastAutoReport.sheetName}</span> · Header Row{' '}
                  <span className="font-mono">{lastAutoReport.headerRow}</span> · Imported{' '}
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                    {lastAutoReport.rowsOk}
                  </span>{' '}
                  of <span className="font-mono">{lastAutoReport.rowsRead}</span> rows
                  {lastAutoReport.rowsRejected > 0 && (
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      {' '}
                      · {lastAutoReport.rowsRejected} skipped
                    </span>
                  )}
                </div>
                {Object.keys(lastAutoReport.detectedMapping).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {Object.entries(lastAutoReport.detectedMapping).map(([target, source]) => (
                      <span
                        key={target}
                        className="px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800 text-[11px] font-mono text-slate-700 dark:text-slate-200"
                      >
                        {source} → {target}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lastAutoReport.errorRows.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(`${lastAutoReport.module}_error_report`, lastAutoReport.errorRows)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-md"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Skipped Rows ({lastAutoReport.errorRows.length})
                </button>
              )}
              {parsedFile && (
                <button
                  type="button"
                  onClick={() => setShowManualReview(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Adjust Sheet / Mapping
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Sheet Selection, Header Detection & Flexible Column Mapping */}
      {parsedFile && showManualReview && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                2. Sheet, Header Detection &amp; Column Mapping
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                File: {parsedFile.filename} · {parsedFile.rawRows.length} raw rows · Active Sheet: {parsedFile.selectedSheet}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {parsedFile.sheetNames.length > 1 && (
                <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  Sheet:
                  <select
                    value={parsedFile.selectedSheet}
                    onChange={(e) => handleSheetChange(e.target.value)}
                    className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
                  >
                    {parsedFile.sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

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
                Validate &amp; Preview
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {moduleFieldDefs.map((field) => (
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

          {uploadModule === 'sales' && (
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
          )}
        </div>
      )}

      {/* Step 3: Dry-Run Result & Downloadable Error Report */}
      {activeSummary && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                3. Validation Summary &amp; Error Report
              </h3>
              <div className="flex flex-wrap items-center gap-3 text-xs mt-1">
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  Read: {activeSummary.read}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                  Rows Valid: {activeSummary.ok}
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
                  {salesDryRun.previewRows.slice(0, 100).map((r) => (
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
                    <th className="px-3 py-2 font-semibold">SKU / Item No.</th>
                    <th className="px-3 py-2 font-semibold">Description</th>
                    <th className="px-3 py-2 font-semibold">Bar Code</th>
                    <th className="px-3 py-2 font-semibold text-right">List Price</th>
                    <th className="px-3 py-2 font-semibold">Location</th>
                    <th className="px-3 py-2 font-semibold text-right">In Stock</th>
                    <th className="px-3 py-2 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sohResult.previewRows.slice(0, 100).map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{r.sku}</td>
                      <td className="px-3 py-2">{r.description}</td>
                      <td className="px-3 py-2 font-mono">{r.barcode ?? '—'}</td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {r.listPrice !== null ? formatZar(r.listPrice, { decimals: 2 }) : '—'}
                      </td>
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
                  {costResult.costRecords.slice(0, 100).map((c) => (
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
                  {returnsResult.returnsToUpsert.slice(0, 100).map((r) => (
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
