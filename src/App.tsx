import React, { useState } from 'react';
import { WorkspaceProvider } from './lib/store';
import { AppShell, NavPageId } from './components/AppShell';
import { ExecutiveOverview } from './components/ExecutiveOverview';
import { StockReplenCommand } from './components/StockReplenCommand';
import { SalesDashboard } from './components/SalesDashboard';
import { InventoryDashboard } from './components/InventoryDashboard';
import { ReturnsDashboard } from './components/ReturnsDashboard';
import { GovernanceRegistryView } from './components/GovernanceRegistryView';
import { ConfigurationView } from './components/ConfigurationView';
import { DataImportsView, UploadModuleType } from './components/DataImportsView';
import { SetupWizard } from './components/SetupWizard';

function DashboardRouter() {
  const [activePage, setActivePage] = useState<NavPageId>('overview');
  const [uploadTargetModule, setUploadTargetModule] = useState<UploadModuleType>('soh');

  const openUploadModule = (mod: UploadModuleType) => {
    setUploadTargetModule(mod);
    setActivePage('imports');
  };

  const showFilterBar =
    activePage === 'overview' ||
    activePage === 'sales' ||
    activePage === 'inventory' ||
    activePage === 'returns';

  return (
    <AppShell
      activePage={activePage}
      onNavigate={setActivePage}
      showFilterBar={showFilterBar}
    >
      {activePage === 'replenishment' && (
        <StockReplenCommand onOpenUpload={openUploadModule} />
      )}
      {activePage === 'overview' && (
        <ExecutiveOverview
          onOpenUpload={openUploadModule}
          onOpenSetup={() => setActivePage('setup')}
        />
      )}
      {activePage === 'sales' && <SalesDashboard onOpenUpload={openUploadModule} />}
      {activePage === 'inventory' && <InventoryDashboard onOpenUpload={openUploadModule} />}
      {activePage === 'returns' && <ReturnsDashboard onOpenUpload={openUploadModule} />}
      {activePage === 'imports' && <DataImportsView initialModule={uploadTargetModule} />}
      {activePage === 'registry' && <GovernanceRegistryView />}
      {activePage === 'configuration' && <ConfigurationView />}
      {activePage === 'setup' && (
        <SetupWizard
          onFinishToOverview={() => setActivePage('overview')}
          onOpenReplen={() => setActivePage('replenishment')}
        />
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
