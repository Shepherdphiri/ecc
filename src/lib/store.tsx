import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  AppSettings,
  AttributeDefinition,
  Brand,
  Category,
  Channel,
  GlobalFilters,
  ImportRun,
  ImportTemplate,
  Location,
  SalesOrder,
  SavedFilterView,
  SourceFreshness,
  StockSnapshot,
  UserRole,
  WorkspaceState,
} from './types';
import { createDemoWorkspaceState } from './demo-seed';
import { computeStockReplenCommand } from './replenishment-engine';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'warning' | 'error' | 'info';
}

interface WorkspaceContextValue {
  state: WorkspaceState;
  loading: boolean;
  vatMode: 'INC' | 'EX';
  setVatMode: (mode: 'INC' | 'EX') => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;
  filters: GlobalFilters;
  setFilters: React.Dispatch<React.SetStateAction<GlobalFilters>>;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  // Configuration mutations
  saveBrand: (brand: Brand) => void;
  deleteBrand: (id: string) => void;
  approveSuggestedBrand: (id: string) => void;
  mergeSuggestedBrand: (suggestedId: string, targetBrandId: string) => void;
  saveCategory: (category: Category) => void;
  deleteCategory: (id: string) => void;
  saveChannel: (channel: Channel) => void;
  deleteChannel: (id: string) => void;
  saveLocation: (location: Location) => void;
  deleteLocation: (id: string) => void;
  saveAttribute: (attr: AttributeDefinition) => void;
  deleteAttribute: (id: string) => void;
  updateSettings: (settings: AppSettings) => void;
  // Replenishment & Stock Command mutations
  updateQtySending: (
    productId: string,
    locationId: string,
    qty: number,
    overrideReason?: string
  ) => void;
  bulkApproveReplenishment: (productIds: string[], targetChannelId?: string) => void;
  saveProductNote: (productId: string, note: string) => void;
  saveFilterView: (view: SavedFilterView) => void;
  deleteFilterView: (id: string) => void;
  refreshStockFeed: (
    sourceKey: SourceFreshness['sourceKey'],
    snapshotPatches: Array<{ productId: string; locationId: string; onHand?: number; inbound?: number; onOrder?: number }>
  ) => void;
  // Importer mutations
  saveImportTemplate: (template: ImportTemplate) => void;
  commitSalesImport: (payload: {
    filename: string;
    templateId: string | null;
    channelId: string;
    rowsRead: number;
    rowsOk: number;
    rowsRejected: number;
    errors: ImportRun['errors'];
    ordersToUpsert: SalesOrder[];
    suggestedBrands: string[];
    detectedCategories: string[];
    unmatchedIds: Array<{ channelSku: string; externalId: string | null; productTitle: string }>;
  }) => void;
  resolveUnmatchedId: (unmatchedId: string, targetProductStdCode: string) => void;
  resetDemoData: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<WorkspaceState>(() => createDemoWorkspaceState());
  const [loading, setLoading] = useState<boolean>(true);
  const [vatMode, setVatMode] = useState<'INC' | 'EX'>('INC');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [currentRole, setCurrentRole] = useState<UserRole>('Admin');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [filters, setFilters] = useState<GlobalFilters>({
    datePreset: 'FYTD',
    channelId: 'ALL',
    brandId: 'ALL',
    categoryId: 'ALL',
    locationId: 'ALL',
  });

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/workspace')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.brands)) {
          setState(data);
        }
      })
      .catch(() => {
        // Keep seeded state on offline/boot race
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistState = useCallback((updater: (prev: WorkspaceState) => WorkspaceState) => {
    setState((prev) => {
      const next = updater(prev);
      fetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      }).catch(() => {
        // Silent background sync fallback
      });
      return next;
    });
  }, []);

  const toggleDarkMode = () => setDarkMode((d) => !d);

  const saveBrand = (brand: Brand) => {
    persistState((prev) => {
      const exists = prev.brands.some((b) => b.id === brand.id);
      return {
        ...prev,
        brands: exists
          ? prev.brands.map((b) => (b.id === brand.id ? brand : b))
          : [...prev.brands, brand],
      };
    });
    pushToast({ title: 'Brand saved', description: brand.name, variant: 'success' });
  };

  const deleteBrand = (id: string) => {
    persistState((prev) => ({
      ...prev,
      brands: prev.brands.filter((b) => b.id !== id),
    }));
    pushToast({ title: 'Brand removed', variant: 'info' });
  };

  const approveSuggestedBrand = (id: string) => {
    persistState((prev) => ({
      ...prev,
      brands: prev.brands.map((b) =>
        b.id === id ? { ...b, active: true, approvalStatus: 'approved' } : b
      ),
    }));
    pushToast({ title: 'Suggested brand approved', variant: 'success' });
  };

  const mergeSuggestedBrand = (suggestedId: string, targetBrandId: string) => {
    persistState((prev) => {
      const suggested = prev.brands.find((b) => b.id === suggestedId);
      if (!suggested) return prev;
      const newAliases = Array.from(new Set([suggested.name, ...suggested.aliases]));
      return {
        ...prev,
        brands: prev.brands
          .filter((b) => b.id !== suggestedId)
          .map((b) =>
            b.id === targetBrandId
              ? { ...b, aliases: Array.from(new Set([...b.aliases, ...newAliases])) }
              : b
          ),
      };
    });
    pushToast({ title: 'Brand merged into alias list', variant: 'success' });
  };

  const saveCategory = (category: Category) => {
    persistState((prev) => {
      const exists = prev.categories.some((c) => c.id === category.id);
      return {
        ...prev,
        categories: exists
          ? prev.categories.map((c) => (c.id === category.id ? category : c))
          : [...prev.categories, category],
      };
    });
    pushToast({ title: 'Category saved', description: category.name, variant: 'success' });
  };

  const deleteCategory = (id: string) => {
    persistState((prev) => ({
      ...prev,
      categories: prev.categories.filter((c) => c.id !== id && c.parentId !== id),
    }));
    pushToast({ title: 'Category removed', variant: 'info' });
  };

  const saveChannel = (channel: Channel) => {
    persistState((prev) => {
      const exists = prev.channels.some((c) => c.id === channel.id);
      return {
        ...prev,
        channels: exists
          ? prev.channels.map((c) => (c.id === channel.id ? channel : c))
          : [...prev.channels, channel],
      };
    });
    pushToast({ title: 'Channel saved', description: channel.name, variant: 'success' });
  };

  const deleteChannel = (id: string) => {
    persistState((prev) => ({
      ...prev,
      channels: prev.channels.filter((c) => c.id !== id),
    }));
    pushToast({ title: 'Channel removed', variant: 'info' });
  };

  const saveLocation = (location: Location) => {
    persistState((prev) => {
      const exists = prev.locations.some((l) => l.id === location.id);
      return {
        ...prev,
        locations: exists
          ? prev.locations.map((l) => (l.id === location.id ? location : l))
          : [...prev.locations, location],
      };
    });
    pushToast({ title: 'Location saved', description: location.name, variant: 'success' });
  };

  const deleteLocation = (id: string) => {
    persistState((prev) => ({
      ...prev,
      locations: prev.locations.filter((l) => l.id !== id),
    }));
    pushToast({ title: 'Location removed', variant: 'info' });
  };

  const saveAttribute = (attr: AttributeDefinition) => {
    persistState((prev) => {
      const exists = prev.attributes.some((a) => a.id === attr.id);
      return {
        ...prev,
        attributes: exists
          ? prev.attributes.map((a) => (a.id === attr.id ? attr : a))
          : [...prev.attributes, attr],
      };
    });
    pushToast({ title: 'Custom attribute saved', description: attr.label, variant: 'success' });
  };

  const deleteAttribute = (id: string) => {
    persistState((prev) => ({
      ...prev,
      attributes: prev.attributes.filter((a) => a.id !== id),
    }));
    pushToast({ title: 'Attribute removed', variant: 'info' });
  };

  const updateSettings = (settings: AppSettings) => {
    persistState((prev) => ({ ...prev, settings }));
    pushToast({ title: 'Operational settings updated', variant: 'success' });
  };

  const saveImportTemplate = (template: ImportTemplate) => {
    persistState((prev) => {
      const exists = prev.importTemplates.some((t) => t.id === template.id);
      return {
        ...prev,
        importTemplates: exists
          ? prev.importTemplates.map((t) => (t.id === template.id ? template : t))
          : [...prev.importTemplates, template],
      };
    });
    pushToast({ title: 'Import template saved', description: template.name, variant: 'success' });
  };

  const commitSalesImport: WorkspaceContextValue['commitSalesImport'] = (payload) => {
    persistState((prev) => {
      // Idempotent order upserts by (orderId, productId, channelId)
      const orderMap = new Map<string, SalesOrder>();
      for (const existing of prev.orders) {
        orderMap.set(`${existing.orderId}::${existing.productId}::${existing.channelId}`, existing);
      }
      for (const incoming of payload.ordersToUpsert) {
        orderMap.set(`${incoming.orderId}::${incoming.productId}::${incoming.channelId}`, incoming);
      }

      // Queue any newly discovered unknown brands as suggested brands
      const existingNamesAndAliases = new Set(
        prev.brands.flatMap((b) => [b.name.toLowerCase(), ...b.aliases.map((a) => a.toLowerCase())])
      );
      const newSuggestedBrands: Brand[] = payload.suggestedBrands
        .filter((name) => !existingNamesAndAliases.has(name.toLowerCase()))
        .map((name) => ({
          id: `brand-sug-${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`,
          name,
          aliases: [name.toUpperCase()],
          active: false,
          approvalStatus: 'suggested',
          mergedIntoId: null,
          discoveredInFile: payload.filename,
        }));

      // Auto-create categories discovered from section-header rows
      const existingCatNames = new Set(prev.categories.map((c) => c.name.toLowerCase()));
      const newCategories: Category[] = payload.detectedCategories
        .filter((name) => !existingCatNames.has(name.toLowerCase()))
        .map((name) => ({
          id: `cat-imp-${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`,
          name,
          parentId: null,
          source: 'import',
        }));

      // Queue unmatched IDs
      const existingUnmatched = new Set(
        prev.unmatchedChannelIds.map((u) => `${u.channelId}:${u.channelSku}`)
      );
      const newUnmatched = payload.unmatchedIds
        .filter((u) => !existingUnmatched.has(`${payload.channelId}:${u.channelSku}`))
        .map((u) => ({
          id: `unm-${payload.channelId}-${u.channelSku}-${Date.now()}`,
          channelId: payload.channelId,
          channelSku: u.channelSku,
          externalId: u.externalId,
          productTitle: u.productTitle,
          seenInFile: payload.filename,
        }));

      const nowIso = new Date().toISOString();
      const newRun: ImportRun = {
        id: `run-${Date.now()}`,
        templateId: payload.templateId,
        type: 'marketplace_sales',
        filename: payload.filename,
        rowsRead: payload.rowsRead,
        rowsOk: payload.rowsOk,
        rowsRejected: payload.rowsRejected,
        errors: payload.errors,
        dryRun: false,
        createdAt: nowIso,
      };

      return {
        ...prev,
        orders: Array.from(orderMap.values()),
        brands: [...prev.brands, ...newSuggestedBrands],
        categories: [...prev.categories, ...newCategories],
        unmatchedChannelIds: [...prev.unmatchedChannelIds, ...newUnmatched],
        importRuns: [newRun, ...prev.importRuns],
        sourceFreshness: prev.sourceFreshness.map((sf) =>
          sf.sourceKey === 'Sales_History'
            ? { ...sf, lastUpdated: nowIso, rowCount: sf.rowCount + payload.rowsOk }
            : sf
        ),
      };
    });
    pushToast({
      title: 'Import committed',
      description: `${payload.rowsOk} rows upserted from ${payload.filename}`,
      variant: 'success',
    });
  };

  const resolveUnmatchedId = (unmatchedId: string, targetProductStdCode: string) => {
    persistState((prev) => {
      const target = prev.unmatchedChannelIds.find((u) => u.id === unmatchedId);
      if (!target) return prev;
      const newListing = {
        id: `lst-map-${Date.now()}`,
        productId: targetProductStdCode,
        channelId: target.channelId,
        channelSku: target.channelSku,
        externalId: target.externalId,
        status: 'Active',
        sellingPrice: prev.products.find((p) => p.stdCode === targetProductStdCode)?.rrpIncVat ?? 0,
        rrp: null,
        leadTimeDays: 3,
        listingQuality: 90,
        disabledReason: null,
      };
      return {
        ...prev,
        listings: [...prev.listings, newListing],
        unmatchedChannelIds: prev.unmatchedChannelIds.filter((u) => u.id !== unmatchedId),
      };
    });
    pushToast({ title: 'Channel ID mapped to product', variant: 'success' });
  };

  const updateQtySending = (
    productId: string,
    locationId: string,
    qty: number,
    overrideReason?: string
  ) => {
    const safeQty = Math.max(0, Math.round(qty));
    persistState((prev) => {
      const idx = prev.replenishmentStates.findIndex(
        (r) => r.productId === productId && r.locationId === locationId
      );
      if (idx >= 0) {
        const updated = [...prev.replenishmentStates];
        updated[idx] = {
          ...updated[idx],
          qtySending: safeQty,
          overrideReason: overrideReason ?? updated[idx].overrideReason,
        };
        return { ...prev, replenishmentStates: updated };
      }
      return {
        ...prev,
        replenishmentStates: [
          ...prev.replenishmentStates,
          {
            productId,
            locationId,
            blocked: false,
            qtyLimit: null,
            blockReason: null,
            qtySending: safeQty,
            approved: false,
            overrideReason,
          },
        ],
      };
    });
  };

  const bulkApproveReplenishment = (productIds: string[], targetChannelId?: string) => {
    const idSet = new Set(productIds);
    persistState((prev) => {
      const computed = computeStockReplenCommand(prev, targetChannelId);
      const nextStates = [...prev.replenishmentStates];

      for (const row of computed.rows) {
        if (!idSet.has(row.stdCode)) continue;
        for (const dcCell of Object.values(row.perDc)) {
          const existingIdx = nextStates.findIndex(
            (r) => r.productId === row.stdCode && r.locationId === dcCell.locationId
          );
          if (existingIdx >= 0) {
            nextStates[existingIdx] = {
              ...nextStates[existingIdx],
              qtySending: dcCell.qtySending,
              approved: true,
            };
          } else {
            nextStates.push({
              productId: row.stdCode,
              locationId: dcCell.locationId,
              blocked: dcCell.blocked,
              qtyLimit: dcCell.qtyLimit,
              blockReason: dcCell.blockReason,
              qtySending: dcCell.qtySending,
              approved: true,
            });
          }
        }
      }
      return { ...prev, replenishmentStates: nextStates };
    });
    pushToast({
      title: 'Replenishment approved',
      description: `${productIds.length} product(s) marked approved for DC dispatch`,
      variant: 'success',
    });
  };

  const saveProductNote = (productId: string, note: string) => {
    persistState((prev) => ({
      ...prev,
      productNotes: { ...prev.productNotes, [productId]: note },
    }));
    pushToast({ title: 'Product note saved', description: productId, variant: 'success' });
  };

  const saveFilterView = (view: SavedFilterView) => {
    persistState((prev) => {
      const exists = prev.savedViews.some((v) => v.id === view.id);
      return {
        ...prev,
        savedViews: exists
          ? prev.savedViews.map((v) => (v.id === view.id ? view : v))
          : [...prev.savedViews, view],
      };
    });
    pushToast({ title: 'Saved view stored', description: view.name, variant: 'success' });
  };

  const deleteFilterView = (id: string) => {
    persistState((prev) => ({
      ...prev,
      savedViews: prev.savedViews.filter((v) => v.id !== id),
    }));
  };

  const refreshStockFeed: WorkspaceContextValue['refreshStockFeed'] = (
    sourceKey,
    snapshotPatches
  ) => {
    const prevSummary = computeStockReplenCommand(state);
    const prevCriticalIds = prevSummary.rows
      .filter((r) => r.coverStatus === 'critical')
      .map((r) => r.stdCode);

    const nowIso = new Date().toISOString();

    const applyPatches = (base: WorkspaceState): WorkspaceState => {
      const snapMap = new Map<string, StockSnapshot>();
      base.stockSnapshots.forEach((s) => snapMap.set(`${s.productId}::${s.locationId}`, s));

      snapshotPatches.forEach((patch) => {
        const key = `${patch.productId}::${patch.locationId}`;
        const existing = snapMap.get(key);
        if (existing) {
          snapMap.set(key, {
            ...existing,
            onHand: patch.onHand !== undefined ? patch.onHand : existing.onHand,
            inbound: patch.inbound !== undefined ? patch.inbound : existing.inbound,
            onOrder: patch.onOrder !== undefined ? patch.onOrder : existing.onOrder,
            snapshotDate: nowIso.slice(0, 10),
          });
        } else {
          snapMap.set(key, {
            id: `stk-${patch.productId}-${patch.locationId}-${Date.now()}`,
            productId: patch.productId,
            locationId: patch.locationId,
            onHand: patch.onHand ?? 0,
            committed: 0,
            onOrder: patch.onOrder ?? 0,
            inbound: patch.inbound ?? 0,
            snapshotDate: nowIso.slice(0, 10),
          });
        }
      });

      const nextFreshness = base.sourceFreshness.map((sf) =>
        sf.sourceKey === sourceKey
          ? { ...sf, lastUpdated: nowIso, rowCount: snapshotPatches.length || sf.rowCount }
          : sf
      );

      return {
        ...base,
        stockSnapshots: Array.from(snapMap.values()),
        sourceFreshness: nextFreshness,
        previousCriticalProductIds: prevCriticalIds,
      };
    };

    const previewCandidate = applyPatches(state);
    const recomputed = computeStockReplenCommand(previewCandidate);
    const newCritCount = recomputed.newCriticalProductIds.length;

    persistState((prev) => applyPatches(prev));

    if (newCritCount > 0) {
      pushToast({
        title: `${newCritCount} new critical SKU(s) detected`,
        description: `${sourceKey} refresh recomputed cover & suggestions immediately.`,
        variant: 'warning',
      });
    } else {
      pushToast({
        title: `${sourceKey} feed refreshed`,
        description: 'Cover and replenishment suggestions recalculated.',
        variant: 'success',
      });
    }
  };

  const resetDemoData = async () => {
    const res = await fetch('/api/workspace/reset', { method: 'POST' });
    if (res.ok) {
      const fresh = (await res.json()) as WorkspaceState;
      setState(fresh);
      pushToast({ title: 'Demo workspace reset', variant: 'info' });
    }
  };

  return (
    <WorkspaceContext.Provider
      value={{
        state,
        loading,
        vatMode,
        setVatMode,
        darkMode,
        toggleDarkMode,
        currentRole,
        setCurrentRole,
        filters,
        setFilters,
        toasts,
        pushToast,
        dismissToast,
        saveBrand,
        deleteBrand,
        approveSuggestedBrand,
        mergeSuggestedBrand,
        saveCategory,
        deleteCategory,
        saveChannel,
        deleteChannel,
        saveLocation,
        deleteLocation,
        saveAttribute,
        deleteAttribute,
        updateSettings,
        updateQtySending,
        bulkApproveReplenishment,
        saveProductNote,
        saveFilterView,
        deleteFilterView,
        refreshStockFeed,
        saveImportTemplate,
        commitSalesImport,
        resolveUnmatchedId,
        resetDemoData,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
