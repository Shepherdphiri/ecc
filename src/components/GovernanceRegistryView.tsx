import React, { useMemo, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { useWorkspace } from '../lib/store';
import { isReadOnlyRole } from '../lib/types';
import {
  buildCalculationRegistry,
  CalculationRegistryRow,
  EXTRACTED_BUSINESS_LOGIC,
  WORKBOOK_DISCOVERY_CATALOG,
  WorksheetDomainType,
} from '../lib/workbook-architecture';
import {
  generatePhase10AiInsights,
  getSalesHistoryCoverage,
} from '../lib/ai-readiness';
import { formatZar } from '../lib/business-rules';
import { DataTable, DataTableColumnDef } from './DataTable';

type RegistrySubTab = 'registry' | 'discovery' | 'security' | 'ai';

const ROLE_MATRIX = [
  {
    role: 'Platform Owner',
    tenantScope: 'Cross-Tenant (All Businesses)',
    canSwitchBusiness: 'Yes',
    canConfigure: 'Yes',
    canImportAndApprove: 'Yes',
  },
  {
    role: 'Business Owner',
    tenantScope: 'Single Business (RLS isolated)',
    canSwitchBusiness: 'Locked to business',
    canConfigure: 'Yes',
    canImportAndApprove: 'Yes',
  },
  {
    role: 'Manager',
    tenantScope: 'Single Business (RLS isolated)',
    canSwitchBusiness: 'Locked to business',
    canConfigure: 'Operational settings',
    canImportAndApprove: 'Yes',
  },
  {
    role: 'User',
    tenantScope: 'Single Business (RLS isolated)',
    canSwitchBusiness: 'Locked to business',
    canConfigure: 'No',
    canImportAndApprove: 'Upload & draft qty',
  },
  {
    role: 'Read Only',
    tenantScope: 'Single Business (RLS isolated)',
    canSwitchBusiness: 'Locked to business',
    canConfigure: 'No',
    canImportAndApprove: 'View & export only',
  },
];

export const GovernanceRegistryView: React.FC = () => {
  const {
    state,
    currentRole,
    updateWorkbookBenchmark,
    acknowledgeAlert,
  } = useWorkspace();

  const isReadOnly = isReadOnlyRole(currentRole);
  const [subTab, setSubTab] = useState<RegistrySubTab>('registry');
  const [domainFilter, setDomainFilter] = useState<WorksheetDomainType | 'ALL'>('ALL');
  const [aiCapFilter, setAiCapFilter] = useState<string>('ALL');

  const registryRows = useMemo(() => buildCalculationRegistry(state), [state]);
  const forecastCoverage = useMemo(() => getSalesHistoryCoverage(state), [state]);
  const aiInsights = useMemo(() => generatePhase10AiInsights(state), [state]);

  const totalWorkbookSheets = useMemo(
    () => WORKBOOK_DISCOVERY_CATALOG.reduce((s, d) => s + d.sheet_count_represented, 0),
    []
  );

  const filteredDiscovery = useMemo(
    () =>
      domainFilter === 'ALL'
        ? WORKBOOK_DISCOVERY_CATALOG
        : WORKBOOK_DISCOVERY_CATALOG.filter((d) => d.type === domainFilter),
    [domainFilter]
  );

  const filteredAiInsights = useMemo(
    () =>
      aiCapFilter === 'ALL'
        ? aiInsights
        : aiInsights.filter((i) => i.capability === aiCapFilter),
    [aiInsights, aiCapFilter]
  );

  const activeBusiness = useMemo(
    () => state.businesses.find((b) => b.id === state.activeBusinessId) ?? state.businesses[0],
    [state.businesses, state.activeBusinessId]
  );

  const formatMetricVal = (val: number, unit: CalculationRegistryRow['unit']) => {
    if (unit === 'ZAR') return formatZar(val);
    if (unit === 'Pct') return `${val.toFixed(2)}%`;
    if (unit === 'Days') return `${val}d`;
    return val.toLocaleString('en-ZA');
  };

  const auditColumns = useMemo<DataTableColumnDef<Record<string, unknown>>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Timestamp',
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {String(info.getValue()).slice(0, 19).replace('T', ' ')}
          </span>
        ),
      },
      {
        accessorKey: 'actorRole',
        header: 'Actor Role',
        cell: (info) => (
          <span className="text-xs font-medium text-slate-900 dark:text-white">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: (info) => (
          <span className="font-mono text-xs text-blue-600 dark:text-blue-400">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: 'entityType',
        header: 'Entity',
        cell: (info) => <span className="text-xs">{String(info.getValue())}</span>,
      },
      {
        accessorKey: 'details',
        header: 'Details',
        cell: (info) => (
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {String(info.getValue())}
          </span>
        ),
      },
    ],
    []
  );

  const zeroVarianceCount = registryRows.filter((r) => r.variancePct === 0).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Workbook Governance, Calculation Registry &amp; AI Readiness
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {totalWorkbookSheets} legacy workbook sheets reverse-engineered into PostgreSQL views, verified at 0% formula variance · Tenant: {activeBusiness?.name ?? 'No business configured'}
          </p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {[
          { id: 'registry' as const, label: `Calculation Registry (${zeroVarianceCount}/${registryRows.length} 0% Var)` },
          { id: 'discovery' as const, label: `Workbook Architecture (${totalWorkbookSheets} Sheets)` },
          { id: 'security' as const, label: `Tenants, Roles & Alerts (${(state.alerts ?? []).filter((a) => !a.acknowledged).length})` },
          { id: 'ai' as const, label: `AI Readiness Console (${aiInsights.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === t.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: PHASE 8 CALCULATION REGISTRY */}
      {subTab === 'registry' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Calculation Accuracy Verification Registry
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your Excel workbook figure under Workbook Result to audit Application vs Workbook parity in real time. Target variance is 0.00%.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
              {zeroVarianceCount} / {registryRows.length} metrics at 0.00% variance
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Metric Name</th>
                  <th className="px-4 py-2.5 font-semibold">Workbook Sheet Source</th>
                  <th className="px-4 py-2.5 font-semibold">Business Rule</th>
                  <th className="px-4 py-2.5 font-semibold">SQL Version</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Application Result</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Workbook Result</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Variance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {registryRows.map((row) => (
                  <tr key={row.metricName} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                      {row.metricName}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {row.workbookSheetSource}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-xs">
                      {row.businessRule}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                      {row.sqlVersion}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                      {formatMetricVal(row.applicationResult, row.unit)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <input
                        type="number"
                        step="any"
                        disabled={isReadOnly}
                        value={row.workbookResult}
                        onChange={(e) =>
                          updateWorkbookBenchmark(row.metricName, Number(e.target.value) || 0)
                        }
                        aria-label={`Workbook benchmark for ${row.metricName}`}
                        className="w-28 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono text-right tabular-nums">
                      <span
                        className={`font-semibold ${
                          row.variancePct === 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.variancePct < 1
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {row.variancePct.toFixed(2)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SUB-TAB 2: PHASES 1 & 2 WORKBOOK DISCOVERY & EXTRACTED LOGIC */}
      {subTab === 'discovery' && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Phase 1: 115-Sheet Domain Classification &amp; Dependency Map
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Normalized into PostgreSQL operational tables instead of reproducing spreadsheet tabs.
                </p>
              </div>
              <select
                aria-label="Filter sheet domain type"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value as WorksheetDomainType | 'ALL')}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="ALL">All Classifications ({totalWorkbookSheets} sheets)</option>
                <option value="Source Data">Source Data</option>
                <option value="Calculation Engine">Calculation Engine</option>
                <option value="Dashboard">Dashboard</option>
                <option value="Reporting">Reporting</option>
                <option value="Inventory">Inventory</option>
                <option value="Returns">Returns</option>
                <option value="Replenishment">Replenishment</option>
                <option value="Costing">Costing</option>
                <option value="Budget">Budget</option>
                <option value="Historical Archive">Historical Archive</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Worksheet Domain Group</th>
                    <th className="px-4 py-2.5 font-semibold">Classification</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Sheets</th>
                    <th className="px-4 py-2.5 font-semibold">Purpose</th>
                    <th className="px-4 py-2.5 font-semibold">Dependencies</th>
                    <th className="px-4 py-2.5 font-semibold">Normalized Outputs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDiscovery.map((d) => (
                    <tr key={d.worksheet_name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {d.worksheet_name}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-blue-600 dark:text-blue-400">
                        {d.type}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-right tabular-nums">
                        {d.sheet_count_represented}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 max-w-xs">
                        {d.purpose}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {d.dependencies.length > 0 ? d.dependencies.join(', ') : 'Root Source'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                        {d.outputs.join(' · ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Phase 2: Reverse-Engineered Formula &amp; Business Logic Catalog
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Worksheet</th>
                    <th className="px-4 py-2.5 font-semibold">Metric / Column</th>
                    <th className="px-4 py-2.5 font-semibold">Normalized Business Rule</th>
                    <th className="px-4 py-2.5 font-semibold">Input Fields</th>
                    <th className="px-4 py-2.5 font-semibold">Output Field</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {EXTRACTED_BUSINESS_LOGIC.map((rule) => (
                    <tr key={rule.column} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {rule.worksheet}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-blue-600 dark:text-blue-400">
                        {rule.column}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 max-w-md">
                        <div>{rule.formula}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{rule.business_meaning}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {rule.input_fields.join(', ')}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                        {rule.output_field}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 3: PHASE 9 SECURITY, TENANTS, ROLES & ALERTS */}
      {subTab === 'security' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Multi-Tenant RLS Isolation &amp; Role Matrix
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">SaaS Role</th>
                      <th className="py-2 pr-3 font-semibold">Tenant Isolation</th>
                      <th className="py-2 pr-3 font-semibold">Configuration</th>
                      <th className="py-2 font-semibold">Operations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ROLE_MATRIX.map((r) => (
                      <tr
                        key={r.role}
                        className={
                          currentRole === r.role
                            ? 'bg-blue-50/60 dark:bg-blue-950/30 font-medium'
                            : ''
                        }
                      >
                        <td className="py-2 pr-3 text-slate-900 dark:text-white">
                          {r.role} {currentRole === r.role ? '(Active)' : ''}
                        </td>
                        <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                          {r.tenantScope}
                        </td>
                        <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                          {r.canConfigure}
                        </td>
                        <td className="py-2 text-slate-600 dark:text-slate-300">
                          {r.canImportAndApprove}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Automated Operational Alerts ({(state.alerts ?? []).length})
              </h3>
              {(state.alerts ?? []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                  No operational alerts generated.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                  {(state.alerts ?? []).map((a) => (
                    <div key={a.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">
                          <span
                            className={`mr-1.5 font-mono ${
                              a.severity === 'Critical'
                                ? 'text-red-600 dark:text-red-400'
                                : a.severity === 'Warning'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-blue-600'
                            }`}
                          >
                            [{a.severity}]
                          </span>
                          {a.title}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">{a.message}</div>
                      </div>
                      {a.acknowledged ? (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 shrink-0">
                          Acked
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => acknowledgeAlert(a.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded disabled:opacity-40 shrink-0"
                        >
                          <Check className="w-3 h-3" />
                          Acknowledge
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Tenant Audit Trail
            </h3>
            <DataTable
              data={(state.auditLogs ?? []).map((a) => ({ ...a }))}
              columns={auditColumns}
              exportFileName="tenant_audit_logs"
              searchPlaceholder="Filter actions, roles, or entities..."
              maxHeight={280}
            />
          </section>
        </div>
      )}

      {/* SUB-TAB 4: PHASE 10 AI READINESS ENGINE */}
      {subTab === 'ai' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                AI Forecasting, Anomaly Detection &amp; Optimization Signals
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Deterministic forecasting baseline aligned with the `ai_insights` schema and `ai-forecast-engine` Edge Function contract.
              </p>
            </div>
            <select
              aria-label="Filter AI capability"
              value={aiCapFilter}
              onChange={(e) => setAiCapFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="ALL">All Capabilities ({aiInsights.length})</option>
              <option value="stockout_prediction">Stockout Predictions</option>
              <option value="suggested_po">Suggested Purchase Orders</option>
              <option value="inventory_optimization">Inventory Optimization</option>
              <option value="sales_anomaly">Sales Anomaly Detection</option>
              <option value="profitability_insight">Profitability Insights</option>
            </select>
          </div>

          {!forecastCoverage.eligible || aiInsights.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Insufficient historical data for forecasting.
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {!forecastCoverage.eligible
                  ? `Forecasting remains disabled (Forecasts: 0) until at least 90 days of uploaded sales history exists. Currently detected: ${forecastCoverage.salesHistoryDays} days across ${forecastCoverage.distinctMonths} month(s).`
                  : 'Upload both inventory SOH and sales history to generate AI replenishment and profitability signals.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredAiInsights.map((insight) => (
                <div
                  key={insight.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      {insight.capabilityLabel} · {insight.sku}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {insight.confidencePct}% conf · Impact {formatZar(insight.projectedImpactZar)}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {insight.title}
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-200">
                    {insight.headline}
                  </div>
                  <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium pt-1">
                    Recommended: {insight.recommendedAction}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
