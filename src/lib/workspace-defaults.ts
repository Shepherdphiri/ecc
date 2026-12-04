import { AppSettings, WorkspaceState } from './types';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  currency: 'ZAR',
  timezone: 'Africa/Johannesburg',
  fiscalYearStartMonth: 8,
  vatRate: 0.15,
  targetCoverDays: 30,
  replenishTriggerDays: 30,
  hardCoverCapDays: 35,
  salesWindowDays: 30,
  defaultLeadTimeDays: 7,
  safetyStockDays: 5,
  lowCoverAlertDays: 7,
  marginWarningPct: 15,
  staleSourceThresholdDays: 2,
  excludedSaleStatuses: ['Cancelled', 'Returned', 'Refunded'],
};

/**
 * Production clean-slate workspace state.
 * Contains ZERO demo, mock, sample, seeded, or placeholder business records.
 * Every product, order, snapshot, return, cost, recommendation, and alert
 * originates exclusively from user configuration and uploaded files.
 */
export function createEmptyWorkspaceState(): WorkspaceState {
  return {
    activeBusinessId: '',
    onboardingCompleted: false,
    businesses: [],
    brands: [],
    categories: [],
    channels: [],
    locations: [],
    attributes: [],
    settings: { ...DEFAULT_APP_SETTINGS },
    products: [],
    costHistory: [],
    bundleComponents: [],
    listings: [],
    orders: [],
    monthlySales: [],
    stockSnapshots: [],
    replenishmentStates: [],
    productNotes: {},
    sourceFreshness: [
      { sourceKey: 'SOH', label: 'Own Warehouse SOH', lastUpdated: '', rowCount: 0 },
      { sourceKey: 'Replen', label: 'Channel Replen Sheet', lastUpdated: '', rowCount: 0 },
      { sourceKey: 'Sales_History', label: 'Sales & Settlements', lastUpdated: '', rowCount: 0 },
    ],
    savedViews: [],
    previousCriticalProductIds: [],
    returns: [],
    budgets: [],
    importTemplates: [],
    importRuns: [],
    alerts: [],
    auditLogs: [],
    workbookBenchmarks: {},
    unmatchedChannelIds: [],
  };
}
