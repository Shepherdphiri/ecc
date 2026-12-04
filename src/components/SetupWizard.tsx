import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  CostImportResult,
  ImporterDryRunResult,
  ParsedSheetData,
  ReturnsImportResult,
  SohImportResult,
  autoGuessCostMapping,
  autoGuessMapping,
  autoGuessReturnsMapping,
  autoGuessSohMapping,
  buildBlankCsvTemplate,
  parseSpreadsheetFile,
  runCostHistoryImport,
  runMarketplaceSalesImport,
  runReturnsImport,
  runSohImport,
} from '../lib/importer';
import { exportRowsToCsv } from '../lib/export';
import { getSalesHistoryCoverage } from '../lib/ai-readiness';
import { computeStockReplenCommand } from '../lib/replenishment-engine';
import { Channel, ChannelType } from '../lib/types';

interface SetupWizardProps {
  onFinishToOverview: () => void;
  onOpenReplen: () => void;
}

const STEPS = [
  { id: 1, label: 'Business Profile' },
  { id: 2, label: 'Upload SOH File' },
  { id: 3, label: 'Upload Sales Files' },
  { id: 4, label: 'Upload Cost File' },
  { id: 5, label: 'Upload Returns File' },
  { id: 6, label: 'Generate Analysis' },
] as const;

export const SetupWizard: React.FC<SetupWizardProps> = ({
  onFinishToOverview,
  onOpenReplen,
}) => {
  const {
    state,
    createBusinessProfile,
    completeOnboarding,
    saveChannel,
    saveLocation,
    commitSohImport,
    commitSalesImport,
    commitCostImport,
    commitReturnsImport,
    pushToast,
  } = useWorkspace();

  const existingBiz = state.businesses[0];
  const [step, setStep] = useState<number>(existingBiz ? 2 : 1);
  const [autoProceed, setAutoProceed] = useState<boolean>(true);

  // Step 1: Business Profile Form
  const [bizName, setBizName] = useState(existingBiz?.name ?? '');
  const [bizCode, setBizCode] = useState(existingBiz?.code ?? '');
  const [currency, setCurrency] = useState(existingBiz?.currency ?? state.settings.currency);
  const [timezone, setTimezone] = useState(existingBiz?.timezone ?? state.settings.timezone);
  const [vatPct, setVatPct] = useState(String(Math.round(state.settings.vatRate * 100)));
  const [fyMonth, setFyMonth] = useState(String(state.settings.fiscalYearStartMonth));
  const [targetCoverDays, setTargetCoverDays] = useState(String(state.settings.targetCoverDays));
  const [leadTimeDays, setLeadTimeDays] = useState(String(state.settings.defaultLeadTimeDays));

  // Optional inline channel & warehouse builder in Step 1 / Step 3
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelCode, setNewChannelCode] = useState('');
  const [newChannelType, setNewChannelType] = useState<ChannelType>('marketplace');
  const [newWhName, setNewWhName] = useState('');
  const [newWhCode, setNewWhCode] = useState('');

  // Upload step local state
  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    state.channels[0]?.id ?? ''
  );
  const [sohPreview, setSohPreview] = useState<{
    filename: string;
    parsed: ParsedSheetData;
    committed: boolean;
    res: SohImportResult;
  } | null>(null);
  const [salesPreview, setSalesPreview] = useState<{
    filename: string;
    parsed: ParsedSheetData;
    channelId: string;
    committed: boolean;
    res: ImporterDryRunResult;
  } | null>(null);
  const [costPreview, setCostPreview] = useState<{
    filename: string;
    parsed: ParsedSheetData;
    committed: boolean;
    res: CostImportResult;
  } | null>(null);
  const [returnsPreview, setReturnsPreview] = useState<{
    filename: string;
    parsed: ParsedSheetData;
    committed: boolean;
    res: ReturnsImportResult;
  } | null>(null);

  const activeChannel = useMemo(
    () => state.channels.find((c) => c.id === selectedChannelId) ?? state.channels[0] ?? null,
    [state.channels, selectedChannelId]
  );

  const replenSummary = useMemo(() => computeStockReplenCommand(state), [state]);
  const forecastCoverage = useMemo(() => getSalesHistoryCoverage(state), [state]);

  const handleSaveBusinessProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bizName.trim()) {
      pushToast({ title: 'Business name is required', variant: 'error' });
      return;
    }
    createBusinessProfile({
      name: bizName.trim(),
      code: bizCode.trim() || undefined,
      currency: currency.trim() || 'ZAR',
      timezone: timezone.trim() || 'Africa/Johannesburg',
      vatRate: Math.max(0, Math.min(1, (Number(vatPct) || 0) / 100)),
      fiscalYearStartMonth: Math.max(1, Math.min(12, Number(fyMonth) || 8)),
      targetCoverDays: Math.max(1, Number(targetCoverDays) || 30),
      defaultLeadTimeDays: Math.max(1, Number(leadTimeDays) || 7),
    });
    setStep(2);
  };

  const handleQuickAddChannel = () => {
    if (!newChannelName.trim() || !newChannelCode.trim()) return;
    const chId = `ch-${Date.now()}`;
    saveChannel({
      id: chId,
      code: newChannelCode.trim().toUpperCase(),
      name: newChannelName.trim(),
      type: newChannelType,
      idFieldName: 'SKU',
      commissionPct: 0,
      feeModel: {
        fulfilmentFeePerUnit: 0,
        paymentGatewayPct: 0,
        storageFeeMonthly: 0,
        notes: 'Configured in Setup Wizard',
      },
      activeStatuses: ['Active', 'Buyable'],
      exportColumns: ['SKU', 'Title', 'Qty'],
      active: true,
    });
    setSelectedChannelId(chId);
    setNewChannelName('');
    setNewChannelCode('');
  };

  const handleQuickAddWarehouse = () => {
    if (!newWhName.trim() || !newWhCode.trim()) return;
    saveLocation({
      id: `loc-${Date.now()}`,
      code: newWhCode.trim().toUpperCase(),
      name: newWhName.trim(),
      type: 'own-warehouse',
      parentChannelId: null,
      demandSharePct: 0,
      active: true,
    });
    setNewWhName('');
    setNewWhCode('');
  };

  const ensureDefaultChannel = (filename: string, headers: string[] = []): Channel => {
    if (activeChannel) return activeChannel;
    const baseName = filename.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9 ]/g, ' ').trim();
    const shortName = baseName.slice(0, 24) || 'Primary Channel';
    const chId = `ch-${Date.now()}`;
    const hasTsin = headers.some((h) => /^tsin$/i.test(h.trim()));
    const ch: Channel = {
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
        notes: 'Auto-created during Setup Wizard',
      },
      activeStatuses: ['Active', 'Buyable'],
      exportColumns: ['SKU', 'Title', 'Qty'],
      active: true,
    };
    saveChannel(ch);
    setSelectedChannelId(chId);
    return ch;
  };

  const downloadBlankTemplate = (mod: 'sales' | 'soh' | 'cost' | 'returns') => {
    const csv = buildBlankCsvTemplate(mod);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${mod}_blank_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSohFile = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      const mapping = autoGuessSohMapping(parsed.headers);
      const res = runSohImport({
        rawRows: parsed.rawRows,
        headerRow: parsed.detectedHeaderRow,
        skipDescriptionRows: parsed.suggestedSkipDescriptionRows,
        columnMapping: mapping,
        filename: file.name,
        products: state.products,
        locations: state.locations,
      });
      if (autoProceed && res.rowsOk > 0) {
        commitSohImport({
          filename: file.name,
          snapshotDate: res.snapshotDate,
          rowsRead: res.rowsRead,
          rowsOk: res.rowsOk,
          rowsRejected: res.rowsRejected,
          productsToUpsert: res.productsToUpsert,
          locationsToCreate: res.locationsToCreate,
          snapshotPatches: res.snapshotPatches,
        });
        setSohPreview({ filename: file.name, parsed, committed: true, res });
      } else {
        setSohPreview({ filename: file.name, parsed, committed: false, res });
      }
    } catch (err) {
      pushToast({
        title: 'Failed to parse SOH file',
        description: err instanceof Error ? err.message : 'Unsupported format',
        variant: 'error',
      });
    }
  };

  const handleSalesFile = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      const ch = activeChannel ?? ensureDefaultChannel(file.name, parsed.headers);
      const mapping = autoGuessMapping(parsed.headers, null);
      const res = runMarketplaceSalesImport({
        rawRows: parsed.rawRows,
        headerRow: parsed.detectedHeaderRow,
        skipDescriptionRows: parsed.suggestedSkipDescriptionRows,
        columnMapping: mapping,
        channel: ch,
        brands: state.brands,
        categories: state.categories,
        products: state.products,
        listings: state.listings,
        locations: state.locations,
        filename: file.name,
      });
      if (autoProceed && res.rowsOk > 0) {
        commitSalesImport({
          filename: file.name,
          templateId: null,
          channelId: ch.id,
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
        setSalesPreview({ filename: file.name, parsed, channelId: ch.id, committed: true, res });
      } else {
        setSalesPreview({ filename: file.name, parsed, channelId: ch.id, committed: false, res });
      }
    } catch (err) {
      pushToast({
        title: 'Failed to parse Sales file',
        description: err instanceof Error ? err.message : 'Unsupported format',
        variant: 'error',
      });
    }
  };

  const handleCostFile = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      const mapping = autoGuessCostMapping(parsed.headers);
      const res = runCostHistoryImport({
        rawRows: parsed.rawRows,
        headerRow: parsed.detectedHeaderRow,
        skipDescriptionRows: parsed.suggestedSkipDescriptionRows,
        columnMapping: mapping,
        businessId: state.activeBusinessId || 'default',
        filename: file.name,
        products: state.products,
      });
      if (autoProceed && res.rowsOk > 0) {
        commitCostImport({
          filename: file.name,
          rowsRead: res.rowsRead,
          rowsOk: res.rowsOk,
          rowsRejected: res.rowsRejected,
          costRecords: res.costRecords,
        });
        setCostPreview({ filename: file.name, parsed, committed: true, res });
      } else {
        setCostPreview({ filename: file.name, parsed, committed: false, res });
      }
    } catch (err) {
      pushToast({
        title: 'Failed to parse Cost file',
        description: err instanceof Error ? err.message : 'Unsupported format',
        variant: 'error',
      });
    }
  };

  const handleReturnsFile = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      const mapping = autoGuessReturnsMapping(parsed.headers);
      const res = runReturnsImport({
        rawRows: parsed.rawRows,
        headerRow: parsed.detectedHeaderRow,
        skipDescriptionRows: parsed.suggestedSkipDescriptionRows,
        columnMapping: mapping,
        filename: file.name,
        products: state.products,
        channels: state.channels,
      });
      if (autoProceed && res.rowsOk > 0) {
        commitReturnsImport({
          filename: file.name,
          rowsRead: res.rowsRead,
          rowsOk: res.rowsOk,
          rowsRejected: res.rowsRejected,
          returnsToUpsert: res.returnsToUpsert,
        });
        setReturnsPreview({ filename: file.name, parsed, committed: true, res });
      } else {
        setReturnsPreview({ filename: file.name, parsed, committed: false, res });
      }
    } catch (err) {
      pushToast({
        title: 'Failed to parse Returns file',
        description: err instanceof Error ? err.message : 'Unsupported format',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            First-Time Production Setup Wizard
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Configure your business profile and upload live operational spreadsheets. No demo or sample records are loaded.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoProceed}
            onChange={(e) => setAutoProceed(e.target.checked)}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
          <span>Auto-detect &amp; Proceed</span>
        </label>
      </div>

      {/* Stepper */}
      <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {STEPS.map((s) => {
          const active = step === s.id;
          const completed =
            (s.id === 1 && state.businesses.length > 0) ||
            (s.id === 2 && state.stockSnapshots.length > 0) ||
            (s.id === 3 && (state.orders.length > 0 || state.monthlySales.length > 0)) ||
            (s.id === 4 && state.costHistory.length > 0) ||
            (s.id === 5 && state.returns.length > 0) ||
            (s.id === 6 && Boolean(state.onboardingCompleted));

          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setStep(s.id)}
                className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300 font-semibold'
                    : completed
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <div className="font-mono text-[10px]">Step {s.id}</div>
                <div className="truncate">{s.label}</div>
              </button>
            </li>
          );
        })}
      </ol>

      {/* STEP 1: BUSINESS PROFILE */}
      {step === 1 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 1: Create Business Profile
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Define your organization settings, channels, and warehouses.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveBusinessProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Business Name *
                </span>
                <input
                  type="text"
                  required
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  placeholder="Enter your legal or trading business name"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Business Code
                </span>
                <input
                  type="text"
                  value={bizCode}
                  onChange={(e) => setBizCode(e.target.value)}
                  placeholder="Short organization code"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Currency</span>
                <input
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Timezone</span>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">VAT Rate (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={vatPct}
                  onChange={(e) => setVatPct(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Fiscal Year Start Month (1–12)
                </span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={fyMonth}
                  onChange={(e) => setFyMonth(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Target Cover Days
                </span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={targetCoverDays}
                  onChange={(e) => setTargetCoverDays(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Default Lead Time (Days)
                </span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={leadTimeDays}
                  onChange={(e) => setLeadTimeDays(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md font-mono"
                />
              </label>
            </div>

            {/* Optional quick channel + warehouse setup */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Sales Channels Configured ({state.channels.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newChannelCode}
                    onChange={(e) => setNewChannelCode(e.target.value)}
                    placeholder="Code"
                    className="w-20 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  <input
                    type="text"
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    placeholder="Channel name"
                    className="flex-1 min-w-[120px] px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  <select
                    aria-label="Channel type"
                    value={newChannelType}
                    onChange={(e) => setNewChannelType(e.target.value as ChannelType)}
                    className="px-2 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    <option value="marketplace">Marketplace</option>
                    <option value="retail">Retail</option>
                    <option value="own-store">Own Store</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleQuickAddChannel}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 dark:bg-slate-700 text-white rounded-md hover:bg-slate-700"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
                {state.channels.length > 0 && (
                  <div className="text-[11px] text-slate-500">
                    Active: {state.channels.map((c) => `${c.name} (${c.code})`).join(', ')}
                  </div>
                )}
              </div>

              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Own Warehouses Configured ({state.locations.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newWhCode}
                    onChange={(e) => setNewWhCode(e.target.value)}
                    placeholder="Code"
                    className="w-24 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  <input
                    type="text"
                    value={newWhName}
                    onChange={(e) => setNewWhName(e.target.value)}
                    placeholder="Warehouse name"
                    className="flex-1 min-w-[120px] px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={handleQuickAddWarehouse}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 dark:bg-slate-700 text-white rounded-md hover:bg-slate-700"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
                {state.locations.length > 0 && (
                  <div className="text-[11px] text-slate-500">
                    Active: {state.locations.map((l) => l.code).join(', ')}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                Save Business Profile &amp; Continue
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STEP 2: UPLOAD SOH FILE */}
      {step === 2 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 2: Upload SOH File (Inventory &amp; Catalog Bootstrap)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Flexibly detects SKU / Item No., Stock On Hand / In Stock, Description, Bar Code, List Price, and optional Warehouse / Location across any sheet.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadBlankTemplate('soh')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Blank SOH Template
            </button>
          </div>

          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center cursor-pointer hover:border-blue-500 transition-colors">
            <Upload className="w-7 h-7 text-blue-600 mx-auto mb-2" />
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Select an SOH CSV or XLSX file {autoProceed ? 'to auto-detect & import' : 'to validate'}
            </div>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleSohFile(f);
                e.target.value = '';
              }}
            />
          </label>

          {sohPreview && (
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {sohPreview.filename} ({sohPreview.parsed.selectedSheet}):{' '}
                    {sohPreview.res.rowsOk} valid · {sohPreview.res.rowsRejected} rejected
                  </span>
                  {sohPreview.committed && (
                    <span className="ml-2 text-emerald-600 font-semibold">· Auto-committed</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {sohPreview.res.errorRows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => exportRowsToCsv('soh_import_errors', sohPreview.res.errorRows)}
                      className="px-2.5 py-1 border border-red-300 text-red-600 rounded"
                    >
                      Download Errors
                    </button>
                  )}
                  {!sohPreview.committed && (
                    <button
                      type="button"
                      disabled={sohPreview.res.rowsOk === 0}
                      onClick={() => {
                        commitSohImport({
                          filename: sohPreview.filename,
                          snapshotDate: sohPreview.res.snapshotDate,
                          rowsRead: sohPreview.res.rowsRead,
                          rowsOk: sohPreview.res.rowsOk,
                          rowsRejected: sohPreview.res.rowsRejected,
                          productsToUpsert: sohPreview.res.productsToUpsert,
                          locationsToCreate: sohPreview.res.locationsToCreate,
                          snapshotPatches: sohPreview.res.snapshotPatches,
                        });
                        setSohPreview((p) => (p ? { ...p, committed: true } : null));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-md disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Commit SOH Upload
                    </button>
                  )}
                </div>
              </div>
              {Object.keys(sohPreview.res.detectedMapping).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(sohPreview.res.detectedMapping).map(([k, v]) => (
                    <span
                      key={k}
                      className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded font-mono text-[11px]"
                    >
                      {v} → {k}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="flex items-center gap-3">
              <span className="text-slate-500 font-mono tabular-nums">
                Current SOH snapshots: {state.stockSnapshots.length}
              </span>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg"
              >
                Next: Sales Files
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: UPLOAD SALES FILES */}
      {step === 3 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 3: Upload Sales Files
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Auto-detects columns across marketplace exports. Upload 90+ days of history to unlock AI forecasting.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadBlankTemplate('sales')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Blank Sales Template
            </button>
          </div>

          {state.channels.length === 0 ? (
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs">
              <div className="text-slate-600 dark:text-slate-300">
                Optional: add a channel below, or upload a sales file and a channel will be created automatically.
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newChannelCode}
                  onChange={(e) => setNewChannelCode(e.target.value)}
                  placeholder="Code"
                  className="w-24 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  placeholder="Channel name"
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                />
                <button
                  type="button"
                  onClick={handleQuickAddChannel}
                  className="px-3 py-1.5 bg-blue-600 text-white rounded-md font-medium"
                >
                  Create Channel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Target Channel:</span>
              <select
                aria-label="Select sales channel"
                value={activeChannel?.id ?? ''}
                onChange={(e) => setSelectedChannelId(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                {state.channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name} ({ch.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center cursor-pointer hover:border-blue-500 transition-colors">
            <Upload className="w-7 h-7 text-blue-600 mx-auto mb-2" />
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Select a marketplace Sales CSV or XLSX file {autoProceed ? 'to auto-detect & import' : ''}
            </div>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleSalesFile(f);
                e.target.value = '';
              }}
            />
          </label>

          {salesPreview && (
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {salesPreview.filename} ({salesPreview.parsed.selectedSheet}):{' '}
                  {salesPreview.res.rowsOk} valid · {salesPreview.res.rowsRejected} rejected
                </span>
                {salesPreview.committed && (
                  <span className="ml-2 text-emerald-600 font-semibold">· Auto-committed</span>
                )}
              </div>
              {!salesPreview.committed && (
                <button
                  type="button"
                  disabled={salesPreview.res.rowsOk === 0}
                  onClick={() => {
                    commitSalesImport({
                      filename: salesPreview.filename,
                      templateId: null,
                      channelId: salesPreview.channelId,
                      rowsRead: salesPreview.res.rowsRead,
                      rowsOk: salesPreview.res.rowsOk,
                      rowsRejected: salesPreview.res.rowsRejected,
                      errors: salesPreview.res.warnings,
                      ordersToUpsert: salesPreview.res.ordersToUpsert,
                      productsToUpsert: salesPreview.res.productsToUpsert,
                      listingsToUpsert: salesPreview.res.listingsToUpsert,
                      locationsToCreate: salesPreview.res.locationsToCreate,
                      stockSnapshotsToUpsert: salesPreview.res.stockSnapshotsToUpsert,
                      suggestedBrands: salesPreview.res.suggestedBrands,
                      detectedCategories: salesPreview.res.detectedCategories,
                      unmatchedIds: salesPreview.res.unmatchedIds,
                    });
                    setSalesPreview((p) => (p ? { ...p, committed: true } : null));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-md disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Commit Sales Upload
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="flex items-center gap-3">
              <span className="text-slate-500 font-mono tabular-nums">
                Imported orders: {state.orders.length}
              </span>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg"
              >
                Next: Cost File
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: UPLOAD COST FILE */}
      {step === 4 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 4: Upload Cost File
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Auto-detects SKU / Item No., Cost / Price, and optional Effective Date. Gross Profit calculations remain N/A until SKU costs are uploaded.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadBlankTemplate('cost')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Blank Cost Template
            </button>
          </div>

          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center cursor-pointer hover:border-blue-500 transition-colors">
            <Upload className="w-7 h-7 text-blue-600 mx-auto mb-2" />
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Select a SKU Cost History CSV or XLSX file {autoProceed ? 'to auto-detect & import' : ''}
            </div>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleCostFile(f);
                e.target.value = '';
              }}
            />
          </label>

          {costPreview && (
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {costPreview.filename} ({costPreview.parsed.selectedSheet}):{' '}
                  {costPreview.res.rowsOk} valid · {costPreview.res.rowsRejected} rejected
                </span>
                {costPreview.committed && (
                  <span className="ml-2 text-emerald-600 font-semibold">· Auto-committed</span>
                )}
              </div>
              {!costPreview.committed && (
                <button
                  type="button"
                  disabled={costPreview.res.rowsOk === 0}
                  onClick={() => {
                    commitCostImport({
                      filename: costPreview.filename,
                      rowsRead: costPreview.res.rowsRead,
                      rowsOk: costPreview.res.rowsOk,
                      rowsRejected: costPreview.res.rowsRejected,
                      costRecords: costPreview.res.costRecords,
                    });
                    setCostPreview((p) => (p ? { ...p, committed: true } : null));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-md disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Commit Cost Upload
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="flex items-center gap-3">
              <span className="text-slate-500 font-mono tabular-nums">
                Cost records: {state.costHistory.length}
              </span>
              <button
                type="button"
                onClick={() => setStep(5)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg"
              >
                Next: Returns File
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 5: UPLOAD RETURNS FILE */}
      {step === 5 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 5: Upload Returns File
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Auto-detects SKU / Item No., Quantity, Reason, Value, Marketplace, and optional Date.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadBlankTemplate('returns')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Blank Returns Template
            </button>
          </div>

          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center cursor-pointer hover:border-blue-500 transition-colors">
            <Upload className="w-7 h-7 text-blue-600 mx-auto mb-2" />
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Select a Returns CSV or XLSX file {autoProceed ? 'to auto-detect & import' : ''}
            </div>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleReturnsFile(f);
                e.target.value = '';
              }}
            />
          </label>

          {returnsPreview && (
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {returnsPreview.filename} ({returnsPreview.parsed.selectedSheet}):{' '}
                  {returnsPreview.res.rowsOk} valid · {returnsPreview.res.rowsRejected} rejected
                </span>
                {returnsPreview.committed && (
                  <span className="ml-2 text-emerald-600 font-semibold">· Auto-committed</span>
                )}
              </div>
              {!returnsPreview.committed && (
                <button
                  type="button"
                  disabled={returnsPreview.res.rowsOk === 0}
                  onClick={() => {
                    commitReturnsImport({
                      filename: returnsPreview.filename,
                      rowsRead: returnsPreview.res.rowsRead,
                      rowsOk: returnsPreview.res.rowsOk,
                      rowsRejected: returnsPreview.res.rowsRejected,
                      returnsToUpsert: returnsPreview.res.returnsToUpsert,
                    });
                    setReturnsPreview((p) => (p ? { ...p, committed: true } : null));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-md disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Commit Returns Upload
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="flex items-center gap-3">
              <span className="text-slate-500 font-mono tabular-nums">
                Returns imported: {state.returns.length}
              </span>
              <button
                type="button"
                onClick={() => setStep(6)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg"
              >
                Next: Generate Analysis
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: GENERATE ANALYSIS */}
      {step === 6 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 6: Data Readiness &amp; Generate Analysis
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All calculations and dashboards derive strictly from your verified uploads below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500">Products</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
                {state.products.length}
              </div>
            </div>
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500">Inventory Snapshots</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
                {state.stockSnapshots.length}
              </div>
            </div>
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500">Sales Transactions</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
                {state.orders.length + state.monthlySales.length}
              </div>
            </div>
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500">Cost History Rows</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
                {state.costHistory.length}
              </div>
            </div>
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500">Returns Imported</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
                {state.returns.length}
              </div>
            </div>
            <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500">Replenishment Recs</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
                {replenSummary.canGenerateRecommendations ? replenSummary.rows.length : 0}
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <div>
              <span className="font-semibold">Replenishment Engine: </span>
              {replenSummary.canGenerateRecommendations
                ? `Active (${replenSummary.rows.length} SKU calculations ready)`
                : 'Insufficient data to generate replenishment recommendations (requires both SOH and Sales uploads).'}
            </div>
            <div>
              <span className="font-semibold">AI Forecasting Engine: </span>
              {forecastCoverage.eligible
                ? `Enabled (${forecastCoverage.salesHistoryDays} days of sales history)`
                : `${forecastCoverage.reason} (${forecastCoverage.salesHistoryDays}/90 days uploaded)`}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
            <button
              type="button"
              onClick={() => setStep(5)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  completeOnboarding();
                  onOpenReplen();
                }}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Open Stock &amp; Replen Command
              </button>
              <button
                type="button"
                onClick={() => {
                  completeOnboarding();
                  onFinishToOverview();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg"
              >
                Generate Analysis &amp; Open Executive Overview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
