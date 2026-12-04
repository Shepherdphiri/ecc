import {
  buildReplenishmentExplanation,
  calculateDaysCover,
  calculateLeadTimeDemand,
  calculateMissedSalesRisk,
  calculateRateOfSale,
  calculateReorderPoint,
  calculateSafetyStock,
  calculateSuggestedReplenQty,
  calculateWeeksCover,
  classifyAbcPareto,
  getCoverStatus,
  getReplenishmentUrgency,
  isActiveStatus,
  isRevenueOrder,
  CoverStatus,
  ReplenishmentExplanation,
  ReplenishmentUrgency,
} from './business-rules';
import { Location, WorkspaceState } from './types';

export interface DcCellMetrics {
  locationId: string;
  locationCode: string;
  locationName: string;
  stockAtDc: number;
  stockOnWay: number;
  daysCover: number | 'no sales';
  coverStatus: CoverStatus;
  suggestedQty: number;
  qtySending: number;
  blocked: boolean;
  qtyLimit: number | null;
  blockReason: string | null;
  approved: boolean;
  overrideReason?: string;
}

export type AvailabilityStatus = 'Full' | 'Partial' | 'None' | 'N/A';

export interface ComputedProductReplenRow extends Record<string, unknown> {
  stdCode: string;
  externalId: string | null;
  title: string;
  brandId: string;
  brandName: string;
  categoryId: string;
  categoryName: string;
  listingStatus: string;
  isActive: boolean;
  isBundle: boolean;
  ownWarehouseSoh: number;
  ownWarehouseCommitted: number;
  ownWarehouseAvailable: number;
  comingOnOrder: number;
  totalChannelSoh: number;
  totalChannelOnWay: number;
  windowUnits: number;
  directDailyRos: number;
  explodedRosFromBundles: number;
  dailyRos: number;
  daysCover: number | 'no sales';
  weeksCover: number | 'no sales';
  leadTimeDays: number;
  leadTimeDemand: number;
  safetyStock: number;
  reorderPoint: number;
  urgency: ReplenishmentUrgency;
  explanation: ReplenishmentExplanation;
  coverStatus: CoverStatus;
  perDc: Record<string, DcCellMetrics>;
  totalSuggestedQty: number;
  suggestedOrderValue: number;
  totalQtySending: number;
  canSendUnits: number;
  availability: AvailabilityStatus;
  blockedSummary: string | null;
  isBlockedOrLimited: boolean;
  inactiveWithStock: boolean;
  hasNegativeStock: boolean;
  isUnmappedCode: boolean;
  abcClass: 'A' | 'B' | 'C';
  abcLowStockFlag: boolean;
  missedSalesRiskZar: number;
  sellingPrice: number;
  cost: number;
  marginPct: number;
  allTimeUnits: number;
  allTimeRevenue: number;
  monthlyUnits: Record<string, number>;
  urgencyScore: number;
  note: string;
}

export interface DcSummaryCard {
  location: Location;
  totalStock: number;
  totalOnWay: number;
  avgCoverDays: number;
  lowStockCount: number;
  outOfStockCount: number;
  suggestedUnits: number;
  distribution: Array<{ bucket: string; count: number; color: string }>;
}

export interface StockReplenSummary {
  hasInventoryData: boolean;
  hasSalesHistory: boolean;
  canGenerateRecommendations: boolean;
  rows: ComputedProductReplenRow[];
  dcLocations: Location[];
  dcCards: DcSummaryCard[];
  monthColumns: string[];
  criticalCount: number;
  outOfStockAtDcCount: number;
  lowStockCount: number;
  healthyCount: number;
  overstockCount: number;
  totalSuggestedUnits: number;
  totalSuggestedOrderValue: number;
  suggestedByDc: Record<string, number>;
  fullSendUnits: number;
  partialSendUnits: number;
  blockedOrLimitedCount: number;
  inactiveWithStockCount: number;
  missedSalesRiskTotal: number;
  ownWarehouseStockValueCost: number;
  channelStockValueCost: number;
  negativeStockCount: number;
  unmappedCodeCount: number;
  newCriticalProductIds: string[];
}

export function computeStockReplenCommand(
  state: WorkspaceState,
  targetChannelId?: string
): StockReplenSummary {
  const { settings } = state;

  const hasInventoryData = state.stockSnapshots.length > 0;
  const hasSalesHistory = state.orders.length > 0 || state.monthlySales.length > 0;
  const canGenerateRecommendations = hasInventoryData && hasSalesHistory;

  if (!canGenerateRecommendations) {
    return {
      hasInventoryData,
      hasSalesHistory,
      canGenerateRecommendations: false,
      rows: [],
      dcLocations: [],
      dcCards: [],
      monthColumns: [],
      criticalCount: 0,
      outOfStockAtDcCount: 0,
      lowStockCount: 0,
      healthyCount: 0,
      overstockCount: 0,
      totalSuggestedUnits: 0,
      totalSuggestedOrderValue: 0,
      suggestedByDc: {},
      fullSendUnits: 0,
      partialSendUnits: 0,
      blockedOrLimitedCount: 0,
      inactiveWithStockCount: 0,
      missedSalesRiskTotal: 0,
      ownWarehouseStockValueCost: 0,
      channelStockValueCost: 0,
      negativeStockCount: 0,
      unmappedCodeCount: 0,
      newCriticalProductIds: [],
    };
  }

  // Dynamically pick target channel (explicitly chosen, or first marketplace channel, or first channel)
  const channel =
    state.channels.find((c) => c.id === targetChannelId) ??
    state.channels.find((c) => c.type === 'marketplace') ??
    state.channels[0];

  const dcLocations = state.locations.filter(
    (l) =>
      l.active &&
      l.type !== 'own-warehouse' &&
      (!channel || l.parentChannelId === channel.id)
  );

  const ownWarehouses = state.locations.filter(
    (l) => l.active && l.type === 'own-warehouse'
  );
  const ownWhIds = new Set(ownWarehouses.map((l) => l.id));

  const brandMap = new Map(state.brands.map((b) => [b.id, b.name]));
  const categoryMap = new Map(state.categories.map((c) => [c.id, c.name]));

  // Normalize DC demand share percentages across active DCs
  const rawShareSum = dcLocations.reduce((s, d) => s + (d.demandSharePct || 0), 0);
  const dcShareMap = new Map<string, number>();
  dcLocations.forEach((dc) => {
    if (rawShareSum > 0) {
      dcShareMap.set(dc.id, (dc.demandSharePct || 0) / rawShareSum);
    } else {
      dcShareMap.set(dc.id, 1 / Math.max(1, dcLocations.length));
    }
  });

  // Collect all month keys present in MonthlySales (sorted ascending)
  const monthSet = new Set<string>();
  state.monthlySales.forEach((m) => monthSet.add(m.month));
  const monthColumns = Array.from(monthSet).sort();
  const latestMonth = monthColumns[monthColumns.length - 1] ?? new Date().toISOString().slice(0, 7);

  // Compute direct window units (latest month + recent orders) and all-time sales per product
  const directWindowUnitsMap = new Map<string, number>();
  const allTimeUnitsMap = new Map<string, number>();
  const allTimeRevMap = new Map<string, number>();
  const monthlyUnitsByProd = new Map<string, Record<string, number>>();
  const windowRevMap = new Map<string, number>();

  for (const ms of state.monthlySales) {
    if (channel && ms.channelId !== channel.id) continue;
    allTimeUnitsMap.set(ms.productId, (allTimeUnitsMap.get(ms.productId) ?? 0) + ms.units);
    allTimeRevMap.set(ms.productId, (allTimeRevMap.get(ms.productId) ?? 0) + ms.revenue);
    const prodMonths = monthlyUnitsByProd.get(ms.productId) ?? {};
    prodMonths[ms.month] = (prodMonths[ms.month] ?? 0) + ms.units;
    monthlyUnitsByProd.set(ms.productId, prodMonths);

    // Use trailing months proportional to salesWindowDays (30 -> 1 mo, 60 -> 2 mo, 90 -> 3 mo)
    const monthsNeeded = Math.max(1, Math.round(settings.salesWindowDays / 30));
    const recentMonthCutoff = monthColumns[Math.max(0, monthColumns.length - monthsNeeded)] ?? latestMonth;
    if (ms.month >= recentMonthCutoff) {
      directWindowUnitsMap.set(
        ms.productId,
        (directWindowUnitsMap.get(ms.productId) ?? 0) + ms.units
      );
      windowRevMap.set(ms.productId, (windowRevMap.get(ms.productId) ?? 0) + ms.revenue);
    }
  }

  // Also include recent non-cancelled orders in window if they fall in a newer date not yet rolled up
  for (const ord of state.orders) {
    if (channel && ord.channelId !== channel.id) continue;
    if (!isRevenueOrder(ord.saleStatus, settings.excludedSaleStatuses)) continue;
    const ordMonth = ord.orderDate.slice(0, 7);
    if (!monthSet.has(ordMonth)) {
      directWindowUnitsMap.set(
        ord.productId,
        (directWindowUnitsMap.get(ord.productId) ?? 0) + ord.qty
      );
      allTimeUnitsMap.set(ord.productId, (allTimeUnitsMap.get(ord.productId) ?? 0) + ord.qty);
      allTimeRevMap.set(
        ord.productId,
        (allTimeRevMap.get(ord.productId) ?? 0) + ord.grossSales
      );
      windowRevMap.set(
        ord.productId,
        (windowRevMap.get(ord.productId) ?? 0) + ord.grossSales
      );
    }
  }

  // Explode bundle demand to component products
  const explodedUnitsMap = new Map<string, number>();
  for (const bc of state.bundleComponents) {
    const bundleUnits = directWindowUnitsMap.get(bc.bundleProductId) ?? 0;
    if (bundleUnits > 0) {
      explodedUnitsMap.set(
        bc.componentProductId,
        (explodedUnitsMap.get(bc.componentProductId) ?? 0) + bundleUnits * bc.qty
      );
    }
  }

  // ABC Pareto classification across products
  const abcMap = classifyAbcPareto(
    state.products.map((p) => ({
      id: p.stdCode,
      revenue: windowRevMap.get(p.stdCode) ?? allTimeRevMap.get(p.stdCode) ?? 0,
    }))
  );

  // ReplenishmentItemState lookup
  const replenStateMap = new Map(
    state.replenishmentStates.map((r) => [`${r.productId}::${r.locationId}`, r])
  );

  // Unmapped codes set
  const unmappedStdSet = new Set(state.unmatchedChannelIds.map((u) => u.channelSku));

  const rows: ComputedProductReplenRow[] = [];
  let ownWarehouseStockValueCost = 0;
  let channelStockValueCost = 0;

  for (const product of state.products) {
    const listing = state.listings.find(
      (l) => l.productId === product.stdCode && (!channel || l.channelId === channel.id)
    );
    const listingStatus = listing?.status ?? product.status;
    const isActive = channel
      ? isActiveStatus(listingStatus, channel.activeStatuses)
      : listingStatus.toLowerCase() === 'active';

    const snapshots = state.stockSnapshots.filter((s) => s.productId === product.stdCode);
    let ownWarehouseSoh = 0;
    let ownWarehouseCommitted = 0;
    let comingOnOrder = 0;
    let hasNegativeStock = false;

    for (const snap of snapshots) {
      if (snap.onHand < 0) hasNegativeStock = true;
      if (ownWhIds.has(snap.locationId)) {
        ownWarehouseSoh += snap.onHand;
        ownWarehouseCommitted += snap.committed;
        comingOnOrder += snap.onOrder + snap.inbound;
      }
    }
    const ownWarehouseAvailable = Math.max(0, ownWarehouseSoh - ownWarehouseCommitted);
    ownWarehouseStockValueCost += Math.max(0, ownWarehouseSoh) * product.cost;

    const directUnits = directWindowUnitsMap.get(product.stdCode) ?? 0;
    const explodedUnits = explodedUnitsMap.get(product.stdCode) ?? 0;
    const totalWindowUnits = directUnits + explodedUnits;
    const directDailyRos = calculateRateOfSale(directUnits, settings.salesWindowDays);
    const explodedRosFromBundles = calculateRateOfSale(explodedUnits, settings.salesWindowDays);
    const dailyRos = calculateRateOfSale(totalWindowUnits, settings.salesWindowDays);

    let totalChannelSoh = 0;
    let totalChannelOnWay = 0;
    let totalSuggestedQty = 0;
    let totalQtySending = 0;
    let isBlockedOrLimited = false;
    const blockReasons: string[] = [];

    const perDc: Record<string, DcCellMetrics> = {};

    for (const dc of dcLocations) {
      const dcSnap = snapshots.find((s) => s.locationId === dc.id);
      const stockAtDc = dcSnap?.onHand ?? 0;
      const stockOnWay = (dcSnap?.inbound ?? 0) + (dcSnap?.onOrder ?? 0);
      totalChannelSoh += stockAtDc;
      totalChannelOnWay += stockOnWay;

      const dcShare = dcShareMap.get(dc.id) ?? 0;
      const dcDailyRos = dailyRos * dcShare;
      const dcDaysCover = calculateDaysCover(stockAtDc, stockOnWay, dcDailyRos);
      const dcCoverStatus = getCoverStatus(
        dcDaysCover,
        settings.lowCoverAlertDays,
        settings.hardCoverCapDays,
        settings.replenishTriggerDays,
        stockAtDc,
        Math.round(totalWindowUnits * dcShare)
      );

      const itemState = replenStateMap.get(`${product.stdCode}::${dc.id}`);
      const blocked = itemState?.blocked ?? false;
      const qtyLimit = itemState?.qtyLimit ?? null;
      const blockReason = itemState?.blockReason ?? null;

      if (blocked || (qtyLimit !== null && qtyLimit >= 0)) {
        isBlockedOrLimited = true;
        if (blockReason) blockReasons.push(`${dc.code}: ${blockReason}`);
      }

      const suggestedQty = calculateSuggestedReplenQty({
        targetCoverDays: settings.targetCoverDays,
        replenishTriggerDays: settings.replenishTriggerDays,
        dailyRos: dcDailyRos,
        stockAtLocation: stockAtDc,
        stockOnWay,
        qtyLimit,
        blocked,
        isActive,
        supplierAvailableStock: ownWarehouseAvailable,
      });

      const qtySending =
        itemState?.qtySending !== null && itemState?.qtySending !== undefined
          ? itemState.qtySending
          : suggestedQty;

      totalSuggestedQty += suggestedQty;
      totalQtySending += qtySending;

      perDc[dc.id] = {
        locationId: dc.id,
        locationCode: dc.code,
        locationName: dc.name,
        stockAtDc,
        stockOnWay,
        daysCover: dcDaysCover,
        coverStatus: dcCoverStatus,
        suggestedQty,
        qtySending,
        blocked,
        qtyLimit,
        blockReason,
        approved: itemState?.approved ?? false,
        overrideReason: itemState?.overrideReason,
      };
    }

    channelStockValueCost += Math.max(0, totalChannelSoh) * product.cost;

    const daysCover = calculateDaysCover(totalChannelSoh, totalChannelOnWay, dailyRos);
    const coverStatus = getCoverStatus(
      daysCover,
      settings.lowCoverAlertDays,
      settings.hardCoverCapDays,
      settings.replenishTriggerDays,
      totalChannelSoh,
      totalWindowUnits
    );

    // Availability allocation against ownWarehouseAvailable
    let availability: AvailabilityStatus = 'N/A';
    let canSendUnits = 0;
    if (totalSuggestedQty > 0) {
      if (ownWarehouseAvailable >= totalSuggestedQty) {
        availability = 'Full';
        canSendUnits = totalSuggestedQty;
      } else if (ownWarehouseAvailable > 0) {
        availability = 'Partial';
        canSendUnits = ownWarehouseAvailable;
      } else {
        availability = 'None';
        canSendUnits = 0;
      }
    }

    const sellingPrice = listing?.sellingPrice ?? product.rrpIncVat;
    const exVatPrice = sellingPrice / (1 + settings.vatRate);
    const commissionAmt = (exVatPrice * (channel?.commissionPct ?? 12)) / 100;
    const fulfFee = channel?.feeModel.fulfilmentFeePerUnit ?? 0;
    const netContrib = exVatPrice - commissionAmt - fulfFee - product.cost;
    const marginPct = exVatPrice > 0 ? Number(((netContrib / exVatPrice) * 100).toFixed(1)) : 0;

    const missedSalesRiskZar = calculateMissedSalesRisk({
      dailyRos,
      daysCover,
      stockAtChannel: totalChannelSoh,
      sellingPrice,
      criticalCoverDays: settings.lowCoverAlertDays,
      leadTimeDays: listing?.leadTimeDays ?? 5,
    });

    const abcClass = abcMap.get(product.stdCode) ?? 'C';
    const abcLowStockFlag =
      abcClass === 'A' && (coverStatus === 'critical' || coverStatus === 'warning');

    const inactiveWithStock =
      !isActive && (totalChannelSoh > 0 || ownWarehouseSoh > 0);
    const isUnmappedCode =
      unmappedStdSet.has(product.stdCode) || !listing?.externalId;

    // Urgency score: lower cover + higher ROS + Class A bonus
    const numericCover = daysCover === 'no sales' ? 999 : daysCover;
    const abcBoost = abcClass === 'A' ? 500 : abcClass === 'B' ? 100 : 0;
    const urgencyScore =
      dailyRos > 0
        ? abcBoost + (Math.max(0, 60 - numericCover) * (1 + dailyRos))
        : -numericCover;

    const leadTimeDays = listing?.leadTimeDays ?? settings.defaultLeadTimeDays ?? 7;
    const safetyStockDays = settings.safetyStockDays ?? 5;
    const weeksCover = calculateWeeksCover(daysCover);
    const leadTimeDemand = calculateLeadTimeDemand(dailyRos, leadTimeDays);
    const safetyStock = calculateSafetyStock(dailyRos, safetyStockDays);
    const reorderPoint = calculateReorderPoint(leadTimeDemand, safetyStock);
    const urgency = getReplenishmentUrgency({
      daysCover,
      leadTimeDays,
      safetyStockDays,
      replenishTriggerDays: settings.replenishTriggerDays,
      stockOnHand: totalChannelSoh,
      unitsInWindow: totalWindowUnits,
    });
    const explanation = buildReplenishmentExplanation({
      currentStock: totalChannelSoh,
      averageSalesPerDay: Number(dailyRos.toFixed(2)),
      daysCover,
      leadTimeDays,
      leadTimeDemand,
      safetyStock,
      reorderPoint,
      targetCoverDays: settings.targetCoverDays,
      suggestedOrder: totalSuggestedQty,
    });
    const suggestedOrderValue = Number((totalSuggestedQty * product.cost).toFixed(2));

    rows.push({
      stdCode: product.stdCode,
      externalId: listing?.externalId ?? null,
      title: product.title,
      brandId: product.brandId,
      brandName: brandMap.get(product.brandId) ?? 'Unassigned',
      categoryId: product.categoryId,
      categoryName: categoryMap.get(product.categoryId) ?? 'Uncategorized',
      listingStatus,
      isActive,
      isBundle: Boolean(product.isBundle),
      ownWarehouseSoh,
      ownWarehouseCommitted,
      ownWarehouseAvailable,
      comingOnOrder,
      totalChannelSoh,
      totalChannelOnWay,
      windowUnits: totalWindowUnits,
      directDailyRos: Number(directDailyRos.toFixed(2)),
      explodedRosFromBundles: Number(explodedRosFromBundles.toFixed(2)),
      dailyRos: Number(dailyRos.toFixed(2)),
      daysCover,
      weeksCover,
      leadTimeDays,
      leadTimeDemand,
      safetyStock,
      reorderPoint,
      urgency,
      explanation,
      coverStatus,
      perDc,
      totalSuggestedQty,
      suggestedOrderValue,
      totalQtySending,
      canSendUnits,
      availability,
      blockedSummary: blockReasons.length > 0 ? blockReasons.join('; ') : null,
      isBlockedOrLimited,
      inactiveWithStock,
      hasNegativeStock,
      isUnmappedCode,
      abcClass,
      abcLowStockFlag,
      missedSalesRiskZar,
      sellingPrice,
      cost: product.cost,
      marginPct,
      allTimeUnits: allTimeUnitsMap.get(product.stdCode) ?? 0,
      allTimeRevenue: allTimeRevMap.get(product.stdCode) ?? 0,
      monthlyUnits: monthlyUnitsByProd.get(product.stdCode) ?? {},
      urgencyScore,
      note: state.productNotes[product.stdCode] ?? '',
    });
  }

  // Sort Action List most urgent first
  rows.sort((a, b) => b.urgencyScore - a.urgencyScore);

  // Build DC Summary Cards
  const dcCards: DcSummaryCard[] = dcLocations.map((dc) => {
    let totalStock = 0;
    let totalOnWay = 0;
    let coverSum = 0;
    let coverCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let suggestedUnits = 0;
    const buckets = { critical: 0, low: 0, healthy: 0, overstock: 0 };

    for (const row of rows) {
      const cell = row.perDc[dc.id];
      if (!cell) continue;
      totalStock += Math.max(0, cell.stockAtDc);
      totalOnWay += Math.max(0, cell.stockOnWay);
      suggestedUnits += cell.suggestedQty;
      if (cell.stockAtDc <= 0 && row.dailyRos > 0) outOfStockCount++;
      if (cell.daysCover !== 'no sales') {
        coverSum += cell.daysCover;
        coverCount++;
      }
      if (cell.coverStatus === 'critical') {
        buckets.critical++;
        lowStockCount++;
      } else if (cell.coverStatus === 'warning') {
        buckets.low++;
        lowStockCount++;
      } else if (cell.coverStatus === 'overstock') {
        buckets.overstock++;
      } else if (cell.coverStatus === 'healthy') {
        buckets.healthy++;
      }
    }

    return {
      location: dc,
      totalStock,
      totalOnWay,
      avgCoverDays: coverCount > 0 ? Number((coverSum / coverCount).toFixed(1)) : 0,
      lowStockCount,
      outOfStockCount,
      suggestedUnits,
      distribution: [
        { bucket: `<${settings.lowCoverAlertDays}d`, count: buckets.critical, color: '#dc2626' },
        { bucket: `${settings.lowCoverAlertDays}-${settings.replenishTriggerDays}d`, count: buckets.low, color: '#d97706' },
        { bucket: `${settings.replenishTriggerDays}-${settings.hardCoverCapDays}d`, count: buckets.healthy, color: '#16a34a' },
        { bucket: `>${settings.hardCoverCapDays}d`, count: buckets.overstock, color: '#2563eb' },
      ],
    };
  });

  const suggestedByDc: Record<string, number> = {};
  dcCards.forEach((c) => {
    suggestedByDc[c.location.id] = c.suggestedUnits;
  });

  const criticalRows = rows.filter((r) => r.coverStatus === 'critical');
  const prevCritSet = new Set(state.previousCriticalProductIds);
  const newCriticalProductIds = criticalRows
    .map((r) => r.stdCode)
    .filter((id) => !prevCritSet.has(id));

  return {
    hasInventoryData,
    hasSalesHistory,
    canGenerateRecommendations: true,
    rows,
    dcLocations,
    dcCards,
    monthColumns,
    criticalCount: criticalRows.length,
    outOfStockAtDcCount: rows.filter((r) =>
      dcLocations.some((dc) => (r.perDc[dc.id]?.stockAtDc ?? 0) <= 0 && r.dailyRos > 0)
    ).length,
    lowStockCount: rows.filter((r) => r.coverStatus === 'warning').length,
    healthyCount: rows.filter((r) => r.coverStatus === 'healthy').length,
    overstockCount: rows.filter((r) => r.coverStatus === 'overstock').length,
    totalSuggestedUnits: rows.reduce((s, r) => s + r.totalSuggestedQty, 0),
    totalSuggestedOrderValue: Number(
      rows.reduce((s, r) => s + r.suggestedOrderValue, 0).toFixed(2)
    ),
    suggestedByDc,
    fullSendUnits: rows
      .filter((r) => r.availability === 'Full')
      .reduce((s, r) => s + r.totalSuggestedQty, 0),
    partialSendUnits: rows
      .filter((r) => r.availability === 'Partial')
      .reduce((s, r) => s + r.canSendUnits, 0),
    blockedOrLimitedCount: rows.filter((r) => r.isBlockedOrLimited).length,
    inactiveWithStockCount: rows.filter((r) => r.inactiveWithStock).length,
    missedSalesRiskTotal: Number(
      rows.reduce((s, r) => s + r.missedSalesRiskZar, 0).toFixed(2)
    ),
    ownWarehouseStockValueCost: Math.round(ownWarehouseStockValueCost),
    channelStockValueCost: Math.round(channelStockValueCost),
    negativeStockCount: rows.filter((r) => r.hasNegativeStock).length,
    unmappedCodeCount: rows.filter((r) => r.isUnmappedCode).length,
    newCriticalProductIds,
  };
}
