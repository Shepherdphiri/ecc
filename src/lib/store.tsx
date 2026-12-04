import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  AlertRecord,
  AppSettings,
  AttributeDefinition,
  AuditLogRecord,
  Brand,
  BusinessTenant,
  Category,
  Channel,
  ChannelListing,
  CostHistoryRecord,
  GlobalFilters,
  ImportRun,
  ImportTemplate,
  Location,
  Product,
  ReturnRecord,
  SalesOrder,
  SavedFilterView,
  SourceFreshness,
  StockSnapshot,
  UserRole,
  WorkspaceState,
} from './types';
import { createEmptyWorkspaceState } from './workspace-defaults';
import { computeStockReplenCommand } from './replenishment-engine';
import {
  clearBusinessDataInSupabase,
  fetchWorkspaceFromSupabase,
  isSupabaseConfigured,
  syncBusinessProfileToSupabase,
} from './supabase';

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
  // Business Profile & Onboarding
  createBusinessProfile: (payload: {
    name: string;
    code?: string;
    currency: string;
    timezone: string;
    vatRate: number;
    fiscalYearStartMonth: number;
    targetCoverDays?: number;
    defaultLeadTimeDays?: number;
  }) => BusinessTenant;
  completeOnboarding: () => void;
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
  commitSohImport: (payload: {
    filename: string;
    snapshotDate?: string;
    rowsRead: number;
    rowsOk: number;
    rowsRejected: number;
    productsToUpsert: Product[];
    locationsToCreate: Location[];
    snapshotPatches: Array<{ productId: string; locationId: string; onHand: number; description: string }>;
  }) => void;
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
    productsToUpsert?: Product[];
    listingsToUpsert?: ChannelListing[];
    locationsToCreate?: Location[];
    stockSnapshotsToUpsert?: Array<{
      productId: string;
      locationId: string;
      onHand: number;
      snapshotDate: string;
    }>;
    suggestedBrands: string[];
    detectedCategories: string[];
    unmatchedIds: Array<{ channelSku: string; externalId: string | null; productTitle: string }>;
  }) => void;
  resolveUnmatchedId: (unmatchedId: string, targetProductStdCode: string) => void;
  // Multi-tenant & Phase 4/8/9 additions
  switchBusiness: (businessId: string) => void;
  commitCostImport: (payload: {
    filename: string;
    rowsRead: number;
    rowsOk: number;
    rowsRejected: number;
    costRecords: CostHistoryRecord[];
  }) => void;
  commitReturnsImport: (payload: {
    filename: string;
    rowsRead: number;
    rowsOk: number;
    rowsRejected: number;
    returnsToUpsert: ReturnRecord[];
  }) => void;
  acknowledgeAlert: (alertId: string) => void;
  updateWorkbookBenchmark: (metricName: string, workbookValue: number) => void;
  clearBusinessData: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<WorkspaceState>(() => createEmptyWorkspaceState());
  const [loading, setLoading] = useState<boolean>(true);
  const [vatMode, setVatMode] = useState<'INC' | 'EX'>('INC');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [currentRole, setCurrentRole] = useState<UserRole>('Business Owner');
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
    const loadWorkspace = async () => {
      try {
        if (isSupabaseConfigured) {
          const sbState = await fetchWorkspaceFromSupabase();
          if (!cancelled && sbState) {
            setState(sbState);
            return;
          }
        }
        const res = await fetch('/api/workspace');
        if (res.ok) {
          const data = (await res.json()) as WorkspaceState;
          if (!cancelled && data && Array.isArray(data.brands)) {
            setState(data);
          }
        }
      } catch {
        // Keep clean empty state if server is unreachable
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadWorkspace();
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
        // Background server sync
      });
      return next;
    });
  }, []);

  const toggleDarkMode = () => setDarkMode((d) => !d);

  const createBusinessProfile: WorkspaceContextValue['createBusinessProfile'] = (payload) => {
    const cleanCode =
      payload.code?.trim().toUpperCase() ||
      payload.name
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6) ||
      'BIZ';
    const newBiz: BusinessTenant = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `biz-${Date.now()}`,
      code: cleanCode,
      name: payload.name.trim(),
      currency: payload.currency || 'ZAR',
      timezone: payload.timezone || 'Africa/Johannesburg',
      vatRate: payload.vatRate,
      fiscalYearStartMonth: payload.fiscalYearStartMonth,
      active: true,
    };

    const nowIso = new Date().toISOString();
    persistState((prev) => {
      const existingIdx = prev.businesses.findIndex((b) => b.id === prev.activeBusinessId);
      const nextBusinesses =
        existingIdx >= 0
          ? prev.businesses.map((b, i) => (i === existingIdx ? { ...newBiz, id: b.id } : b))
          : [...prev.businesses, newBiz];
      const activeId = existingIdx >= 0 ? prev.businesses[existingIdx].id : newBiz.id;

      const audit: AuditLogRecord = {
        id: `aud-${Date.now()}`,
        businessId: activeId,
        actorRole: currentRole,
        action: 'CREATE_BUSINESS_PROFILE',
        entityType: 'Business',
        entityId: activeId,
        details: `Business profile "${newBiz.name}" (${newBiz.currency}, ${newBiz.timezone}) configured`,
        createdAt: nowIso,
      };

      return {
        ...prev,
        activeBusinessId: activeId,
        businesses: nextBusinesses,
        settings: {
          ...prev.settings,
          currency: newBiz.currency,
          timezone: newBiz.timezone,
          vatRate: newBiz.vatRate,
          fiscalYearStartMonth: payload.fiscalYearStartMonth,
          targetCoverDays: payload.targetCoverDays ?? prev.settings.targetCoverDays,
          defaultLeadTimeDays: payload.defaultLeadTimeDays ?? prev.settings.defaultLeadTimeDays,
        },
        auditLogs: [audit, ...(prev.auditLogs ?? [])],
      };
    });

    void syncBusinessProfileToSupabase(newBiz);
    pushToast({
      title: 'Business profile saved',
      description: `${newBiz.name} (${newBiz.currency})`,
      variant: 'success',
    });
    return newBiz;
  };

  const completeOnboarding = () => {
    persistState((prev) => ({ ...prev, onboardingCompleted: true }));
    pushToast({ title: 'Setup completed', description: 'Live dashboards are active.', variant: 'success' });
  };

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
    const nowIso = new Date().toISOString();
    persistState((prev) => {
      const orderMap = new Map<string, SalesOrder>();
      for (const existing of prev.orders) {
        orderMap.set(`${existing.orderId}::${existing.productId}::${existing.channelId}`, existing);
      }
      for (const incoming of payload.ordersToUpsert) {
        orderMap.set(`${incoming.orderId}::${incoming.productId}::${incoming.channelId}`, incoming);
      }

      // Bootstrap or enrich SKUs discovered in sales uploads
      const prodMap = new Map<string, Product>();
      prev.products.forEach((p) => prodMap.set(p.stdCode, p));
      (payload.productsToUpsert ?? []).forEach((np) => {
        const existing = prodMap.get(np.stdCode);
        if (!existing) {
          prodMap.set(np.stdCode, np);
        } else {
          prodMap.set(np.stdCode, {
            ...existing,
            title: existing.title === existing.stdCode && np.title ? np.title : existing.title,
            barcode: np.barcode || existing.barcode || null,
            rrpIncVat: np.rrpIncVat > 0 ? np.rrpIncVat : existing.rrpIncVat,
            status: np.status || existing.status,
          });
        }
      });

      // Upsert channel listings (TSIN, Buyable/Not Buyable status, Current Price, RRP, Leadtime)
      const listingMap = new Map<string, ChannelListing>();
      prev.listings.forEach((l) => listingMap.set(`${l.channelId}::${l.productId}`, l));
      (payload.listingsToUpsert ?? []).forEach((nl) => {
        const key = `${nl.channelId}::${nl.productId}`;
        const existing = listingMap.get(key);
        listingMap.set(
          key,
          existing
            ? {
                ...existing,
                channelSku: nl.channelSku || existing.channelSku,
                externalId: nl.externalId ?? existing.externalId,
                status: nl.status || existing.status,
                sellingPrice: nl.sellingPrice > 0 ? nl.sellingPrice : existing.sellingPrice,
                rrp: nl.rrp ?? existing.rrp,
                leadTimeDays: nl.leadTimeDays ?? existing.leadTimeDays,
              }
            : nl
        );
      });

      // Add dynamically discovered DCs / warehouses
      const locMap = new Map<string, Location>();
      prev.locations.forEach((l) => locMap.set(l.id, l));
      (payload.locationsToCreate ?? []).forEach((loc) => {
        if (!locMap.has(loc.id)) {
          locMap.set(loc.id, loc);
        }
      });

      // Upsert regional DC and warehouse stock snapshots when included in sales reports
      const snapMap = new Map<string, StockSnapshot>();
      prev.stockSnapshots.forEach((s) => snapMap.set(`${s.productId}::${s.locationId}`, s));
      (payload.stockSnapshotsToUpsert ?? []).forEach((patch) => {
        const key = `${patch.productId}::${patch.locationId}`;
        const existing = snapMap.get(key);
        if (existing) {
          snapMap.set(key, {
            ...existing,
            onHand: patch.onHand,
            snapshotDate: patch.snapshotDate,
          });
        } else {
          snapMap.set(key, {
            id: `stk-${patch.productId}-${patch.locationId}-${Date.now()}`,
            productId: patch.productId,
            locationId: patch.locationId,
            onHand: patch.onHand,
            committed: 0,
            onOrder: 0,
            inbound: 0,
            snapshotDate: patch.snapshotDate,
          });
        }
      });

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

      const existingCatNames = new Set(prev.categories.map((c) => c.name.toLowerCase()));
      const newCategories: Category[] = payload.detectedCategories
        .filter((name) => !existingCatNames.has(name.toLowerCase()))
        .map((name) => ({
          id: `cat-imp-${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`,
          name,
          parentId: null,
          source: 'import',
        }));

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

      const audit: AuditLogRecord = {
        id: `aud-${Date.now()}`,
        businessId: prev.activeBusinessId,
        actorRole: currentRole,
        action: 'SALES_UPLOAD',
        entityType: 'SalesOrder',
        entityId: newRun.id,
        details: `Imported ${payload.rowsOk} sales rows from ${payload.filename}`,
        createdAt: nowIso,
      };

      const hasStockPatches = (payload.stockSnapshotsToUpsert?.length ?? 0) > 0;
      const hasListings = (payload.listingsToUpsert?.length ?? 0) > 0;

      return {
        ...prev,
        products: Array.from(prodMap.values()),
        listings: Array.from(listingMap.values()),
        locations: Array.from(locMap.values()),
        stockSnapshots: Array.from(snapMap.values()),
        orders: Array.from(orderMap.values()),
        brands: [...prev.brands, ...newSuggestedBrands],
        categories: [...prev.categories, ...newCategories],
        unmatchedChannelIds: [...prev.unmatchedChannelIds, ...newUnmatched],
        importRuns: [newRun, ...prev.importRuns],
        auditLogs: [audit, ...(prev.auditLogs ?? [])],
        sourceFreshness: prev.sourceFreshness.map((sf) => {
          if (sf.sourceKey === 'Sales_History') {
            return { ...sf, lastUpdated: nowIso, rowCount: orderMap.size };
          }
          if (hasStockPatches && (sf.sourceKey === 'SOH' || sf.sourceKey === 'Retail_SOH')) {
            return { ...sf, lastUpdated: nowIso, rowCount: snapMap.size };
          }
          if (hasListings && sf.sourceKey === 'Offers') {
            return { ...sf, lastUpdated: nowIso, rowCount: listingMap.size };
          }
          return sf;
        }),
      };
    });
    pushToast({
      title: 'Sales import committed',
      description: `${payload.rowsOk} rows upserted from ${payload.filename}`,
      variant: 'success',
    });
  };

  const commitSohImport: WorkspaceContextValue['commitSohImport'] = (payload) => {
    const nowIso = new Date().toISOString();
    const effectiveSnapDate = payload.snapshotDate || nowIso.slice(0, 10);
    persistState((prev) => {
      const prodMap = new Map<string, Product>();
      prev.products.forEach((p) => prodMap.set(p.stdCode, p));
      payload.productsToUpsert.forEach((p) => {
        const existing = prodMap.get(p.stdCode);
        if (!existing) {
          prodMap.set(p.stdCode, p);
        } else {
          prodMap.set(p.stdCode, {
            ...existing,
            title: existing.title === existing.stdCode && p.title ? p.title : existing.title,
            barcode: p.barcode || existing.barcode || null,
            rrpIncVat: p.rrpIncVat > 0 ? p.rrpIncVat : existing.rrpIncVat,
            cost: p.cost > 0 && existing.cost === 0 ? p.cost : existing.cost,
          });
        }
      });

      const locMap = new Map<string, Location>();
      prev.locations.forEach((l) => locMap.set(l.id, l));
      payload.locationsToCreate.forEach((l) => {
        if (!locMap.has(l.id)) {
          locMap.set(l.id, l);
        }
      });

      const snapMap = new Map<string, StockSnapshot>();
      prev.stockSnapshots.forEach((s) => snapMap.set(`${s.productId}::${s.locationId}`, s));
      payload.snapshotPatches.forEach((patch) => {
        const key = `${patch.productId}::${patch.locationId}`;
        const existing = snapMap.get(key);
        if (existing) {
          snapMap.set(key, {
            ...existing,
            onHand: patch.onHand,
            snapshotDate: effectiveSnapDate,
          });
        } else {
          snapMap.set(key, {
            id: `stk-${patch.productId}-${patch.locationId}-${Date.now()}`,
            productId: patch.productId,
            locationId: patch.locationId,
            onHand: patch.onHand,
            committed: 0,
            onOrder: 0,
            inbound: 0,
            snapshotDate: effectiveSnapDate,
          });
        }
      });

      const run: ImportRun = {
        id: `run-soh-${Date.now()}`,
        templateId: null,
        type: 'soh_master',
        filename: payload.filename,
        rowsRead: payload.rowsRead,
        rowsOk: payload.rowsOk,
        rowsRejected: payload.rowsRejected,
        errors: [],
        dryRun: false,
        createdAt: nowIso,
      };

      const audit: AuditLogRecord = {
        id: `aud-${Date.now()}`,
        businessId: prev.activeBusinessId,
        actorRole: currentRole,
        action: 'SOH_UPLOAD',
        entityType: 'StockSnapshot',
        entityId: run.id,
        details: `Upserted ${payload.rowsOk} SOH snapshots (${payload.productsToUpsert.length} products) from ${payload.filename}`,
        createdAt: nowIso,
      };

      return {
        ...prev,
        products: Array.from(prodMap.values()),
        locations: Array.from(locMap.values()),
        stockSnapshots: Array.from(snapMap.values()),
        importRuns: [run, ...prev.importRuns],
        auditLogs: [audit, ...(prev.auditLogs ?? [])],
        sourceFreshness: prev.sourceFreshness.map((sf) =>
          sf.sourceKey === 'SOH'
            ? { ...sf, lastUpdated: nowIso, rowCount: snapMap.size }
            : sf
        ),
      };
    });

    pushToast({
      title: 'SOH inventory imported',
      description: `${payload.rowsOk} stock rows processed from ${payload.filename}`,
      variant: payload.rowsRejected > 0 ? 'warning' : 'success',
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
    const prevCriticalIds = prevSummary.canGenerateRecommendations
      ? prevSummary.rows
          .filter((r) => r.coverStatus === 'critical')
          .map((r) => r.stdCode)
      : [];

    const nowIso = new Date().toISOString();

    const applyPatches = (base: WorkspaceState): WorkspaceState => {
      const prodMap = new Map<string, Product>();
      base.products.forEach((p) => prodMap.set(p.stdCode, p));

      const snapMap = new Map<string, StockSnapshot>();
      base.stockSnapshots.forEach((s) => snapMap.set(`${s.productId}::${s.locationId}`, s));

      snapshotPatches.forEach((patch) => {
        if (!prodMap.has(patch.productId)) {
          prodMap.set(patch.productId, {
            stdCode: patch.productId,
            title: patch.productId,
            brandId: '',
            categoryId: '',
            status: 'Active',
            cost: 0,
            rrpIncVat: 0,
            packSize: 1,
            barcode: null,
            attributes: {},
          });
        }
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
          ? { ...sf, lastUpdated: nowIso, rowCount: snapMap.size }
          : sf
      );

      return {
        ...base,
        products: Array.from(prodMap.values()),
        stockSnapshots: Array.from(snapMap.values()),
        sourceFreshness: nextFreshness,
        previousCriticalProductIds: prevCriticalIds,
      };
    };

    const previewCandidate = applyPatches(state);
    const recomputed = computeStockReplenCommand(previewCandidate);
    const newCritCount = recomputed.canGenerateRecommendations
      ? recomputed.newCriticalProductIds.length
      : 0;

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
        description: 'Stock snapshots updated from uploaded file.',
        variant: 'success',
      });
    }
  };

  const switchBusiness = (businessId: string) => {
    persistState((prev) => {
      const target = prev.businesses.find((b) => b.id === businessId);
      if (!target) return prev;
      const audit: AuditLogRecord = {
        id: `aud-${Date.now()}`,
        businessId,
        actorRole: currentRole,
        action: 'SWITCH_BUSINESS_TENANT',
        entityType: 'Business',
        entityId: businessId,
        details: `Switched active tenant workspace to ${target.name}`,
        createdAt: new Date().toISOString(),
      };
      return {
        ...prev,
        activeBusinessId: businessId,
        auditLogs: [audit, ...(prev.auditLogs ?? [])],
      };
    });
    pushToast({ title: 'Active business switched', variant: 'info' });
  };

  const commitCostImport: WorkspaceContextValue['commitCostImport'] = (payload) => {
    const nowIso = new Date().toISOString();
    persistState((prev) => {
      const latestBySku = new Map<string, CostHistoryRecord>();
      payload.costRecords.forEach((cr) => {
        const cur = latestBySku.get(cr.sku);
        if (!cur || cr.effectiveDate >= cur.effectiveDate) {
          latestBySku.set(cr.sku, cr);
        }
      });

      const prodMap = new Map<string, Product>();
      prev.products.forEach((p) => {
        const newest = latestBySku.get(p.stdCode);
        prodMap.set(p.stdCode, newest ? { ...p, cost: newest.cost } : p);
      });
      latestBySku.forEach((cr, sku) => {
        if (!prodMap.has(sku)) {
          prodMap.set(sku, {
            stdCode: sku,
            title: sku,
            brandId: '',
            categoryId: '',
            status: 'Active',
            cost: cr.cost,
            rrpIncVat: 0,
            packSize: 1,
            barcode: null,
            attributes: {},
          });
        }
      });

      const run: ImportRun = {
        id: `run-cost-${Date.now()}`,
        templateId: null,
        type: 'cost_history',
        filename: payload.filename,
        rowsRead: payload.rowsRead,
        rowsOk: payload.rowsOk,
        rowsRejected: payload.rowsRejected,
        errors: [],
        dryRun: false,
        createdAt: nowIso,
      };

      const audit: AuditLogRecord = {
        id: `aud-${Date.now()}`,
        businessId: prev.activeBusinessId,
        actorRole: currentRole,
        action: 'COST_UPLOAD',
        entityType: 'CostHistory',
        entityId: run.id,
        details: `Updated ${payload.rowsOk} SKU costs from ${payload.filename}`,
        createdAt: nowIso,
      };

      return {
        ...prev,
        products: Array.from(prodMap.values()),
        costHistory: [...payload.costRecords, ...(prev.costHistory ?? [])],
        importRuns: [run, ...prev.importRuns],
        auditLogs: [audit, ...(prev.auditLogs ?? [])],
      };
    });
    pushToast({
      title: 'Cost history imported',
      description: `${payload.rowsOk} SKU costs updated (${payload.rowsRejected} rejected)`,
      variant: payload.rowsRejected > 0 ? 'warning' : 'success',
    });
  };

  const commitReturnsImport: WorkspaceContextValue['commitReturnsImport'] = (payload) => {
    const nowIso = new Date().toISOString();
    persistState((prev) => {
      const map = new Map<string, ReturnRecord>();
      prev.returns.forEach((r) => map.set(r.rrn, r));
      payload.returnsToUpsert.forEach((r) => map.set(r.rrn, r));

      const run: ImportRun = {
        id: `run-ret-${Date.now()}`,
        templateId: null,
        type: 'returns',
        filename: payload.filename,
        rowsRead: payload.rowsRead,
        rowsOk: payload.rowsOk,
        rowsRejected: payload.rowsRejected,
        errors: [],
        dryRun: false,
        createdAt: nowIso,
      };

      const newAlerts: AlertRecord[] = payload.returnsToUpsert.slice(0, 5).map((r, i) => ({
        id: `alt-ret-${Date.now()}-${i}`,
        businessId: prev.activeBusinessId,
        sku: r.productId,
        severity: 'Warning',
        category: 'returns',
        title: `Return logged on ${r.productId}`,
        message: `${r.qtyAccepted} units returned · Reason: ${r.reason}`,
        acknowledged: false,
        createdAt: nowIso,
      }));

      const audit: AuditLogRecord = {
        id: `aud-${Date.now()}`,
        businessId: prev.activeBusinessId,
        actorRole: currentRole,
        action: 'RETURNS_UPLOAD',
        entityType: 'Return',
        entityId: run.id,
        details: `Imported ${payload.rowsOk} returns from ${payload.filename}`,
        createdAt: nowIso,
      };

      return {
        ...prev,
        returns: Array.from(map.values()),
        importRuns: [run, ...prev.importRuns],
        alerts: [...newAlerts, ...(prev.alerts ?? [])],
        auditLogs: [audit, ...(prev.auditLogs ?? [])],
      };
    });
    pushToast({
      title: 'Returns imported',
      description: `${payload.rowsOk} returns imported (${payload.rowsRejected} rejected)`,
      variant: payload.rowsRejected > 0 ? 'warning' : 'success',
    });
  };

  const acknowledgeAlert = (alertId: string) => {
    persistState((prev) => ({
      ...prev,
      alerts: (prev.alerts ?? []).map((a) =>
        a.id === alertId ? { ...a, acknowledged: true } : a
      ),
    }));
  };

  const updateWorkbookBenchmark = (metricName: string, workbookValue: number) => {
    persistState((prev) => ({
      ...prev,
      workbookBenchmarks: {
        ...(prev.workbookBenchmarks ?? {}),
        [metricName]: workbookValue,
      },
    }));
  };

  const clearBusinessData = async () => {
    if (state.activeBusinessId) {
      await clearBusinessDataInSupabase(state.activeBusinessId);
    }
    const res = await fetch('/api/workspace/reset', { method: 'POST' });
    if (res.ok) {
      const fresh = (await res.json()) as WorkspaceState;
      setState(fresh);
    } else {
      setState(createEmptyWorkspaceState());
    }
    pushToast({
      title: 'Workspace cleared',
      description: 'All operational data removed; ready for fresh uploads.',
      variant: 'info',
    });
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
        createBusinessProfile,
        completeOnboarding,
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
        commitSohImport,
        saveImportTemplate,
        commitSalesImport,
        resolveUnmatchedId,
        switchBusiness,
        commitCostImport,
        commitReturnsImport,
        acknowledgeAlert,
        updateWorkbookBenchmark,
        clearBusinessData,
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
