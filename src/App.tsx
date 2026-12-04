import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { WorkspaceProvider } from './lib/store';
import { AppShell, NAV_ITEMS, NavPageId } from './components/AppShell';
import { ExecutiveOverview } from './components/ExecutiveOverview';
import { StockReplenCommand } from './components/StockReplenCommand';
import { ConfigurationView } from './components/ConfigurationView';
import { DataImportsView } from './components/DataImportsView';

const RoadmapPagePlaceholder: React.FC<{
  pageId: NavPageId;
  onNavigate: (page: NavPageId) => void;
}> = ({ pageId, onNavigate }) => {
  const nav = NAV_ITEMS.find((n) => n.id === pageId);
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 max-w-2xl space-y-4">
      <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
        Scheduled Module
      </div>
      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
        {nav?.label}
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        The data schema, business rules, and dynamic configuration for {nav?.label} are already in place and share the live workspace store.
      </p>
      <div className="pt-2 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => onNavigate('replenishment')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
        >
          Back to Stock &amp; Replen Command
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
        >
          Executive Overview
        </button>
      </div>
    </div>
  );
};

function DashboardRouter() {
  const [activePage, setActivePage] = useState<NavPageId>('replenishment');

  const showFilterBar =
    activePage === 'overview' ||
    activePage === 'channels' ||
    activePage === 'products' ||
    activePage === 'inventory';

  return (
    <AppShell
      activePage={activePage}
      onNavigate={setActivePage}
      showFilterBar={showFilterBar}
    >
      {activePage === 'replenishment' && <StockReplenCommand />}
      {activePage === 'overview' && <ExecutiveOverview />}
      {activePage === 'configuration' && <ConfigurationView />}
      {activePage === 'imports' && <DataImportsView />}
      {activePage !== 'replenishment' &&
        activePage !== 'overview' &&
        activePage !== 'configuration' &&
        activePage !== 'imports' && (
          <RoadmapPagePlaceholder pageId={activePage} onNavigate={setActivePage} />
        )}
    </AppShell>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <DashboardRouter />
    </WorkspaceProvider>
  );
}
