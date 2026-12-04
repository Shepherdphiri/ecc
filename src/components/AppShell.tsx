import React, { useState } from 'react';
import {
  BarChart3,
  Boxes,
  ClipboardList,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '../lib/store';
import { isPlatformOwnerRole, UserRole } from '../lib/types';

export type NavPageId =
  | 'replenishment'
  | 'overview'
  | 'sales'
  | 'inventory'
  | 'returns'
  | 'imports'
  | 'registry'
  | 'configuration'
  | 'setup';

interface NavItem {
  id: NavPageId;
  label: string;
  section: string;
  implemented: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'replenishment', label: 'Stock & Replen Command', section: 'Operations', implemented: true, icon: ClipboardList },
  { id: 'inventory', label: 'Inventory & Cover', section: 'Operations', implemented: true, icon: Boxes },
  { id: 'overview', label: 'Executive Overview', section: 'Analytics', implemented: true, icon: LayoutDashboard },
  { id: 'sales', label: 'Sales & Margin Analytics', section: 'Analytics', implemented: true, icon: BarChart3 },
  { id: 'returns', label: 'Returns & Quality', section: 'Analytics', implemented: true, icon: RotateCcw },
  { id: 'setup', label: 'Setup Wizard', section: 'Governance & Setup', implemented: true, icon: Sparkles },
  { id: 'imports', label: 'Data Imports', section: 'Governance & Setup', implemented: true, icon: Upload },
  { id: 'registry', label: 'Workbook & Registry', section: 'Governance & Setup', implemented: true, icon: ShieldCheck },
  { id: 'configuration', label: 'Configuration', section: 'Governance & Setup', implemented: true, icon: Settings },
];

interface AppShellProps {
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  showFilterBar?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activePage,
  onNavigate,
  showFilterBar = false,
  children,
}) => {
  const {
    state,
    vatMode,
    setVatMode,
    darkMode,
    toggleDarkMode,
    currentRole,
    setCurrentRole,
    switchBusiness,
    filters,
    setFilters,
    toasts,
    dismissToast,
  } = useWorkspace();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];
  const sections = ['Operations', 'Analytics', 'Governance & Setup'];
  const pendingSuggestions = state.brands.filter((b) => b.approvalStatus === 'suggested').length;
  const newCriticalBadge = state.previousCriticalProductIds?.length ?? 0;
  const canSwitchTenant = isPlatformOwnerRole(currentRole);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-950/50 z-40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (248px) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[248px] shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-5 h-5 text-blue-600 shrink-0" />
            <span className="font-semibold text-sm tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
              Ecom Command Centre
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {sections.map((sectionName) => {
            const items = NAV_ITEMS.filter((item) => item.section === sectionName);
            return (
              <div key={sectionName}>
                <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {sectionName}
                </div>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = item.id === activePage;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onNavigate(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : item.implemented
                            ? 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'configuration' && pendingSuggestions > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                            {pendingSuggestions}
                          </span>
                        )}
                        {item.id === 'replenishment' && newCriticalBadge > 0 && (
                          <span
                            title="Critical items tracked from latest SOH refresh"
                            className="px-1.5 py-0.5 text-[10px] font-mono tabular-nums bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 rounded"
                          >
                            {newCriticalBadge}
                          </span>
                        )}
                        {!item.implemented && (
                          <span className="text-[10px] text-slate-400 dark:text-slate-600">
                            Next
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
          <span>{state.settings.currency}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{state.settings.timezone}</span>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap hidden sm:inline">
                {activeNav.section}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-white truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Global Inc VAT / Ex VAT segmented control */}
            <div
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 shrink-0"
              role="group"
              aria-label="VAT display mode"
            >
              <button
                type="button"
                onClick={() => setVatMode('INC')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  vatMode === 'INC'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Inc VAT ({Math.round(state.settings.vatRate * 100)}%)
              </button>
              <button
                type="button"
                onClick={() => setVatMode('EX')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  vatMode === 'EX'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Ex VAT
              </button>
            </div>

            {/* Business Tenant Scope Selector */}
            <select
              aria-label="Business tenant"
              value={state.activeBusinessId}
              disabled={!canSwitchTenant || (state.businesses ?? []).length === 0}
              title={
                canSwitchTenant
                  ? 'Platform Owner: switch active business tenant'
                  : 'Business-scoped RLS: tenant locked to active organization'
              }
              onChange={(e) => switchBusiness(e.target.value)}
              className="hidden md:block px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 disabled:opacity-75 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            >
              {(state.businesses ?? []).length === 0 ? (
                <option value="">No Business Profile</option>
              ) : (
                (state.businesses ?? []).map((biz) => (
                  <option key={biz.id} value={biz.id}>
                    {canSwitchTenant ? `Tenant: ${biz.name}` : `Org: ${biz.name}`}
                  </option>
                ))
              )}
            </select>

            {((state.businesses ?? []).length === 0 || !state.onboardingCompleted) && (
              <button
                type="button"
                onClick={() => onNavigate('setup')}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap shrink-0"
              >
                Setup Wizard
              </button>
            )}

            {/* 5-Role SaaS Selector */}
            <select
              aria-label="User role"
              value={currentRole}
              onChange={(e) => setCurrentRole(e.target.value as UserRole)}
              className="hidden sm:block px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            >
              <option value="Platform Owner">Role: Platform Owner</option>
              <option value="Business Owner">Role: Business Owner</option>
              <option value="Manager">Role: Manager</option>
              <option value="User">Role: User</option>
              <option value="Read Only">Role: Read Only</option>
            </select>

            {/* Dark / Light Toggle */}
            <button
              type="button"
              onClick={toggleDarkMode}
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md transition-colors shrink-0"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Sticky Global Filter Bar */}
        {showFilterBar && (
          <div className="sticky top-14 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-2.5 flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Date range"
              value={filters.datePreset}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  datePreset: e.target.value as typeof filters.datePreset,
                }))
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
            >
              <option value="MTD">Period: Month to Date</option>
              <option value="QTD">Period: Quarter to Date</option>
              <option value="FYTD">Period: Fiscal Year to Date</option>
              <option value="LAST_30">Period: Last 30 Days</option>
              <option value="LAST_90">Period: Last 90 Days</option>
              <option value="ALL">Period: All History</option>
            </select>

            <select
              aria-label="Channel filter"
              value={filters.channelId}
              onChange={(e) => setFilters((f) => ({ ...f, channelId: e.target.value }))}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Channels ({state.channels.length})</option>
              {state.channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Brand filter"
              value={filters.brandId}
              onChange={(e) => setFilters((f) => ({ ...f, brandId: e.target.value }))}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">
                All Brands ({state.brands.filter((b) => b.approvalStatus === 'approved').length})
              </option>
              {state.brands
                .filter((b) => b.approvalStatus === 'approved')
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>

            <select
              aria-label="Category filter"
              value={filters.categoryId}
              onChange={(e) => setFilters((f) => ({ ...f, categoryId: e.target.value }))}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Categories ({state.categories.length})</option>
              {state.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId ? `↳ ${c.name}` : c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Location filter"
              value={filters.locationId}
              onChange={(e) => setFilters((f) => ({ ...f, locationId: e.target.value }))}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Locations ({state.locations.length})</option>
              {state.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>

            {(filters.channelId !== 'ALL' ||
              filters.brandId !== 'ALL' ||
              filters.categoryId !== 'ALL' ||
              filters.locationId !== 'ALL') && (
              <button
                type="button"
                onClick={() =>
                  setFilters((f) => ({
                    ...f,
                    channelId: 'ALL',
                    brandId: 'ALL',
                    categoryId: 'ALL',
                    locationId: 'ALL',
                  }))
                }
                className="px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Reset filters
              </button>
            )}
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full px-4 sm:px-0">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg rounded-lg px-4 py-3 flex items-start justify-between gap-3"
            >
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  <span
                    className={`mr-1.5 ${
                      t.variant === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : t.variant === 'warning'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    ●
                  </span>
                  {t.title}
                </p>
                {t.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {t.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
