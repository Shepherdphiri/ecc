import { describe, it, expect } from 'vitest';
import {
  calculateRateOfSale,
  calculateDaysCover,
  calculateNetSales,
  toExVat,
  toIncVat,
  calculateYoYPercent,
  isRevenueOrder,
  isActiveStatus,
  getCoverStatus,
  calculateSuggestedReplenQty,
  calculateMissedSalesRisk,
  classifyAbcPareto,
  isSourceStale,
  getFiscalPeriodInfo,
  calculateWeeksCover,
  calculateLeadTimeDemand,
  calculateSafetyStock,
  calculateReorderPoint,
  getReplenishmentUrgency,
  buildReplenishmentExplanation,
  calculateFormulaVariancePct,
} from './business-rules';
import { computeStockReplenCommand } from './replenishment-engine';
import { buildCalculationRegistry, WORKBOOK_DISCOVERY_CATALOG } from './workbook-architecture';
import { generatePhase10AiInsights, getSalesHistoryCoverage } from './ai-readiness';
import { createEmptyWorkspaceState } from './workspace-defaults';
import { WorkspaceState } from './types';

function buildUnitTestWorkspace(): WorkspaceState {
  const base = createEmptyWorkspaceState();
  return {
    ...base,
    activeBusinessId: 'biz-test',
    onboardingCompleted: true,
    businesses: [
      {
        id: 'biz-test',
        code: 'TEST',
        name: 'Test Supplier (Pty) Ltd',
        currency: 'ZAR',
        timezone: 'Africa/Johannesburg',
        vatRate: 0.15,
        fiscalYearStartMonth: 8,
        active: true,
      },
    ],
    brands: [
      {
        id: 'brand-alpha',
        name: 'Brand Alpha',
        aliases: ['BRAND ALPHA'],
        active: true,
        approvalStatus: 'approved',
      },
    ],
    categories: [
      {
        id: 'cat-appliances',
        name: 'Appliances',
        parentId: null,
        source: 'manual',
      },
    ],
    channels: [
      {
        id: 'ch-mkt',
        code: 'MKT',
        name: 'Primary Marketplace',
        type: 'marketplace',
        idFieldName: 'Offer ID',
        commissionPct: 12,
        feeModel: {
          fulfilmentFeePerUnit: 35,
          paymentGatewayPct: 0,
          storageFeeMonthly: 0,
          notes: '',
        },
        activeStatuses: ['Buyable', 'Active'],
        exportColumns: ['stdCode', 'qtySending'],
        active: true,
      },
    ],
    locations: [
      {
        id: 'loc-wh',
        code: 'WH-SOH',
        name: 'Main Warehouse',
        type: 'own-warehouse',
        parentChannelId: null,
        demandSharePct: 0,
        active: true,
      },
      {
        id: 'loc-cpt-dc',
        code: 'CPT',
        name: 'Cape Town DC',
        type: 'channel-DC',
        parentChannelId: 'ch-mkt',
        demandSharePct: 40,
        active: true,
      },
      {
        id: 'loc-jhb-dc',
        code: 'JHB',
        name: 'Johannesburg DC',
        type: 'channel-DC',
        parentChannelId: 'ch-mkt',
        demandSharePct: 40,
        active: true,
      },
      {
        id: 'loc-dbn-dc',
        code: 'DBN',
        name: 'Durban DC',
        type: 'channel-DC',
        parentChannelId: 'ch-mkt',
        demandSharePct: 20,
        active: true,
      },
    ],
    products: [
      {
        stdCode: '00841-KTL',
        title: 'Stainless Kettle 1.7L',
        brandId: 'brand-alpha',
        categoryId: 'cat-appliances',
        status: 'Active',
        cost: 200,
        rrpIncVat: 599,
        packSize: 1,
        barcode: '6001234560001',
        attributes: {},
      },
      {
        stdCode: '00843-BND',
        title: 'Kettle & Toaster Combo Pack',
        brandId: 'brand-alpha',
        categoryId: 'cat-appliances',
        status: 'Active',
        cost: 380,
        rrpIncVat: 999,
        packSize: 1,
        barcode: '6001234560002',
        attributes: {},
        isBundle: true,
      },
      {
        stdCode: '00912-FAN',
        title: 'Pedestal Cooling Fan',
        brandId: 'brand-alpha',
        categoryId: 'cat-appliances',
        status: 'Active',
        cost: 150,
        rrpIncVat: 499,
        packSize: 1,
        barcode: '6001234560003',
        attributes: {},
      },
      {
        stdCode: '00525-ADPT',
        title: 'Legacy Plug Adapter',
        brandId: 'brand-alpha',
        categoryId: 'cat-appliances',
        status: 'Inactive',
        cost: 40,
        rrpIncVat: 120,
        packSize: 1,
        barcode: null,
        attributes: {},
      },
    ],
    costHistory: [
      {
        id: 'cost-1',
        businessId: 'biz-test',
        sku: '00841-KTL',
        cost: 200,
        effectiveDate: '2026-06-01',
        sourceFilename: 'costs.csv',
      },
    ],
    bundleComponents: [
      {
        id: 'bc-1',
        bundleProductId: '00843-BND',
        componentProductId: '00841-KTL',
        qty: 1,
      },
    ],
    listings: [
      {
        id: 'lst-1',
        productId: '00841-KTL',
        channelId: 'ch-mkt',
        channelSku: '00841-KTL',
        externalId: 'EXT-001',
        status: 'Buyable',
        sellingPrice: 599,
        rrp: 599,
        leadTimeDays: 5,
        listingQuality: 95,
        disabledReason: null,
      },
      {
        id: 'lst-2',
        productId: '00843-BND',
        channelId: 'ch-mkt',
        channelSku: '00843-BND',
        externalId: 'EXT-002',
        status: 'Buyable',
        sellingPrice: 999,
        rrp: 999,
        leadTimeDays: 5,
        listingQuality: 92,
        disabledReason: null,
      },
      {
        id: 'lst-3',
        productId: '00912-FAN',
        channelId: 'ch-mkt',
        channelSku: '00912-FAN',
        externalId: 'EXT-003',
        status: 'Buyable',
        sellingPrice: 499,
        rrp: 499,
        leadTimeDays: 5,
        listingQuality: 90,
        disabledReason: null,
      },
      {
        id: 'lst-4',
        productId: '00525-ADPT',
        channelId: 'ch-mkt',
        channelSku: '00525-ADPT',
        externalId: null,
        status: 'Disabled',
        sellingPrice: 120,
        rrp: 120,
        leadTimeDays: 5,
        listingQuality: 60,
        disabledReason: 'End of line',
      },
    ],
    stockSnapshots: [
      {
        id: 'snap-1',
        productId: '00841-KTL',
        locationId: 'loc-wh',
        onHand: 150,
        committed: 10,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
      {
        id: 'snap-2',
        productId: '00841-KTL',
        locationId: 'loc-cpt-dc',
        onHand: 2,
        committed: 0,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
      {
        id: 'snap-3',
        productId: '00841-KTL',
        locationId: 'loc-jhb-dc',
        onHand: 3,
        committed: 0,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
      {
        id: 'snap-4',
        productId: '00841-KTL',
        locationId: 'loc-dbn-dc',
        onHand: 1,
        committed: 0,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
      {
        id: 'snap-5',
        productId: '00912-FAN',
        locationId: 'loc-wh',
        onHand: 50,
        committed: 0,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
      {
        id: 'snap-6',
        productId: '00912-FAN',
        locationId: 'loc-cpt-dc',
        onHand: 0,
        committed: 0,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
      {
        id: 'snap-7',
        productId: '00525-ADPT',
        locationId: 'loc-wh',
        onHand: 25,
        committed: 0,
        onOrder: 0,
        inbound: 0,
        snapshotDate: '2026-09-30',
      },
    ],
    replenishmentStates: [
      {
        productId: '00912-FAN',
        locationId: 'loc-cpt-dc',
        blocked: true,
        qtyLimit: null,
        blockReason: 'DC capacity limit',
        qtySending: 0,
        approved: false,
      },
    ],
    monthlySales: [
      { id: 'ms-1', productId: '00841-KTL', channelId: 'ch-mkt', month: '2026-06', units: 40, revenue: 23960 },
      { id: 'ms-2', productId: '00841-KTL', channelId: 'ch-mkt', month: '2026-07', units: 45, revenue: 26955 },
      { id: 'ms-3', productId: '00841-KTL', channelId: 'ch-mkt', month: '2026-08', units: 50, revenue: 29950 },
      { id: 'ms-4', productId: '00841-KTL', channelId: 'ch-mkt', month: '2026-09', units: 90, revenue: 53910 },
      { id: 'ms-5', productId: '00843-BND', channelId: 'ch-mkt', month: '2026-09', units: 30, revenue: 29970 },
      { id: 'ms-6', productId: '00912-FAN', channelId: 'ch-mkt', month: '2026-09', units: 60, revenue: 29940 },
    ],
    orders: [
      {
        id: 'ord-1',
        orderId: 'ORD-1001',
        orderDate: '2026-09-20',
        channelId: 'ch-mkt',
        productId: '00841-KTL',
        qty: 3,
        grossSales: 1797,
        fees: { commission: 215.64, fulfilment: 105 },
        netSales: 1476.36,
        saleStatus: 'Delivered',
      },
    ],
  };
}

describe('business-rules', () => {
  it('calculates rate of sale accurately and guards zero/negative windows', () => {
    expect(calculateRateOfSale(90, 30)).toBe(3);
    expect(calculateRateOfSale(0, 30)).toBe(0);
    expect(calculateRateOfSale(50, 0)).toBe(0);
  });

  it('calculates days cover and returns "no sales" when ROS is 0', () => {
    expect(calculateDaysCover(100, 20, 4)).toBe(30);
    expect(calculateDaysCover(50, 0, 0)).toBe('no sales');
  });

  it('calculates net sales by subtracting all configured fees', () => {
    expect(
      calculateNetSales(1000, {
        commission: 120,
        fulfilment: 35,
        promoFee: 25,
        ignoredNull: null,
      })
    ).toBe(820);
  });

  it('converts between Inc VAT and Ex VAT with configurable VAT rate', () => {
    expect(toExVat(115, 0.15)).toBeCloseTo(100, 4);
    expect(toIncVat(100, 0.15)).toBeCloseTo(115, 4);
    expect(toExVat(114, 0.14)).toBeCloseTo(100, 4);
  });

  it('computes YoY % aligned by month and handles zero previous baseline', () => {
    expect(calculateYoYPercent(125000, 100000)).toBe(25);
    expect(calculateYoYPercent(90000, 100000)).toBe(-10);
    expect(calculateYoYPercent(50000, 0)).toBeNull();
  });

  it('excludes cancelled and returned orders from revenue using configurable status lists', () => {
    const excluded = ['Cancelled', 'Returned', 'Refunded'];
    expect(isRevenueOrder('Delivered', excluded)).toBe(true);
    expect(isRevenueOrder('cancelled', excluded)).toBe(false);
    expect(isRevenueOrder('Returned', excluded)).toBe(false);
  });

  it('evaluates configurable active status per channel', () => {
    expect(isActiveStatus('Buyable', ['Buyable', 'Active'])).toBe(true);
    expect(isActiveStatus('Suspended', ['Buyable', 'Active'])).toBe(false);
  });

  it('evaluates cover status chips from settings thresholds and 0-stock with recent sales', () => {
    expect(getCoverStatus(5, 7, 35, 30)).toBe('critical');
    expect(getCoverStatus(12, 7, 35, 30)).toBe('warning');
    expect(getCoverStatus(32, 7, 35, 30)).toBe('healthy');
    expect(getCoverStatus(42, 7, 35, 30)).toBe('overstock');
    expect(getCoverStatus('no sales', 7, 35, 30)).toBe('no_sales');
    expect(getCoverStatus(0, 7, 35, 30, 0, 10)).toBe('critical');
  });

  it('calculates suggested replenishment qty respecting trigger, blocks, inactive status, warehouse stock, and qty limits', () => {
    expect(
      calculateSuggestedReplenQty({
        targetCoverDays: 30,
        replenishTriggerDays: 30,
        dailyRos: 5,
        stockAtLocation: 40,
        stockOnWay: 20,
      })
    ).toBe(90);

    // Above trigger -> 0 suggested
    expect(
      calculateSuggestedReplenQty({
        targetCoverDays: 30,
        replenishTriggerDays: 30,
        dailyRos: 5,
        stockAtLocation: 160,
        stockOnWay: 0,
      })
    ).toBe(0);

    // Qty limit cap
    expect(
      calculateSuggestedReplenQty({
        targetCoverDays: 30,
        replenishTriggerDays: 30,
        dailyRos: 5,
        stockAtLocation: 40,
        stockOnWay: 20,
        qtyLimit: 50,
      })
    ).toBe(50);

    // Blocked, inactive, or 0 supplier stock -> 0
    expect(
      calculateSuggestedReplenQty({
        targetCoverDays: 30,
        dailyRos: 5,
        stockAtLocation: 40,
        stockOnWay: 20,
        blocked: true,
      })
    ).toBe(0);
    expect(
      calculateSuggestedReplenQty({
        targetCoverDays: 30,
        dailyRos: 5,
        stockAtLocation: 40,
        stockOnWay: 20,
        isActive: false,
      })
    ).toBe(0);
    expect(
      calculateSuggestedReplenQty({
        targetCoverDays: 30,
        dailyRos: 5,
        stockAtLocation: 40,
        stockOnWay: 20,
        supplierAvailableStock: 0,
      })
    ).toBe(0);
  });

  it('calculates missed-sales risk and ABC Pareto classification', () => {
    expect(
      calculateMissedSalesRisk({
        dailyRos: 4,
        daysCover: 0,
        stockAtChannel: 0,
        sellingPrice: 500,
        criticalCoverDays: 7,
        leadTimeDays: 3,
      })
    ).toBe(6000);

    const abc = classifyAbcPareto([
      { id: 'sku1', revenue: 800 },
      { id: 'sku2', revenue: 150 },
      { id: 'sku3', revenue: 50 },
    ]);
    expect(abc.get('sku1')).toBe('A');
    expect(abc.get('sku2')).toBe('B');
    expect(abc.get('sku3')).toBe('C');
  });

  it('detects stale data sources accurately', () => {
    const now = new Date('2026-10-10T12:00:00Z');
    expect(isSourceStale('2026-10-10T08:00:00Z', 2, now).stale).toBe(false);
    expect(isSourceStale('2026-10-05T08:00:00Z', 2, now).stale).toBe(true);
  });

  it('initializes clean empty workspace with zero demo data and enforces data prerequisites', () => {
    const empty = createEmptyWorkspaceState();
    expect(empty.products).toHaveLength(0);
    expect(empty.orders).toHaveLength(0);
    expect(empty.stockSnapshots).toHaveLength(0);
    expect(empty.returns).toHaveLength(0);
    expect(empty.alerts).toHaveLength(0);
    expect(empty.onboardingCompleted).toBe(false);

    // Replenishment disabled on empty workspace
    const emptyReplen = computeStockReplenCommand(empty);
    expect(emptyReplen.canGenerateRecommendations).toBe(false);
    expect(emptyReplen.rows).toHaveLength(0);
    expect(emptyReplen.totalSuggestedUnits).toBe(0);

    // Inventory-only workspace still disables replenishment until sales history exists
    const invOnly: WorkspaceState = {
      ...empty,
      stockSnapshots: [
        {
          id: 'snap-only',
          productId: 'SKU-1',
          locationId: 'loc-wh',
          onHand: 20,
          committed: 0,
          onOrder: 0,
          inbound: 0,
          snapshotDate: '2026-09-30',
        },
      ],
    };
    const invOnlyReplen = computeStockReplenCommand(invOnly);
    expect(invOnlyReplen.hasInventoryData).toBe(true);
    expect(invOnlyReplen.hasSalesHistory).toBe(false);
    expect(invOnlyReplen.canGenerateRecommendations).toBe(false);

    // AI forecasting disabled when < 90 days of sales history exists
    const shortHistory: WorkspaceState = {
      ...buildUnitTestWorkspace(),
      monthlySales: [],
      orders: [
        {
          id: 'ord-short',
          orderId: 'ORD-SHORT',
          orderDate: '2026-09-20',
          channelId: 'ch-mkt',
          productId: '00841-KTL',
          qty: 5,
          grossSales: 2995,
          fees: {},
          netSales: 2500,
          saleStatus: 'Delivered',
        },
      ],
    };
    const coverage = getSalesHistoryCoverage(shortHistory);
    expect(coverage.eligible).toBe(false);
    expect(coverage.reason).toBe('Insufficient historical data for forecasting.');
    expect(generatePhase10AiInsights(shortHistory)).toHaveLength(0);
  });

  it('computes Stock & Replen command with bundle demand explosion and per-DC allocation', () => {
    const state = buildUnitTestWorkspace();
    const summary = computeStockReplenCommand(state);

    expect(summary.canGenerateRecommendations).toBe(true);
    expect(summary.dcLocations.length).toBe(3);
    expect(summary.criticalCount).toBeGreaterThan(0);
    expect(summary.totalSuggestedUnits).toBeGreaterThan(0);

    // 00841-KTL receives exploded demand from bundle 00843-BND
    const kettle = summary.rows.find((r) => r.stdCode === '00841-KTL');
    expect(kettle).toBeDefined();
    expect(kettle!.explodedRosFromBundles).toBeGreaterThan(0);
    expect(kettle!.dailyRos).toBeGreaterThan(kettle!.directDailyRos);

    // 00912-FAN is blocked at CPT DC -> CPT suggestedQty === 0
    const fan = summary.rows.find((r) => r.stdCode === '00912-FAN');
    expect(fan?.perDc['loc-cpt-dc']?.suggestedQty).toBe(0);

    // 00525-ADPT is inactive with stock & unmapped
    const adpt = summary.rows.find((r) => r.stdCode === '00525-ADPT');
    expect(adpt?.inactiveWithStock).toBe(true);
    expect(adpt?.isUnmappedCode).toBe(true);
    expect(adpt?.totalSuggestedQty).toBe(0);
  });

  it('computes South African fiscal periods starting in August (month 8)', () => {
    const decDate = new Date('2026-12-04T10:00:00Z');
    const info = getFiscalPeriodInfo(decDate, 8);
    expect(info.fiscalYear).toBe(2027);
    expect(info.quarter).toBe('Q2');
    expect(info.fyStart).toBe('2026-08-01');
    expect(info.fyEnd).toBe('2027-07-31');
    expect(info.qStart).toBe('2026-11-01');
    expect(info.qEnd).toBe('2027-01-31');
    expect(info.currentMonthKey).toBe('2026-12');
    expect(info.lastYearMonthKey).toBe('2025-12');
  });

  it('computes Phase 5/6 weeks cover, lead time demand, safety stock, reorder point, urgency, and transparent explanation', () => {
    expect(calculateWeeksCover(21)).toBe(3);
    expect(calculateWeeksCover('no sales')).toBe('no sales');
    expect(calculateLeadTimeDemand(4, 7)).toBe(28);
    expect(calculateSafetyStock(4, 5)).toBe(20);
    expect(calculateReorderPoint(28, 20)).toBe(48);

    expect(
      getReplenishmentUrgency({
        daysCover: 4,
        leadTimeDays: 7,
        safetyStockDays: 5,
        replenishTriggerDays: 30,
        stockOnHand: 16,
        unitsInWindow: 120,
      })
    ).toBe('Critical');

    expect(
      getReplenishmentUrgency({
        daysCover: 10,
        leadTimeDays: 7,
        safetyStockDays: 5,
        replenishTriggerDays: 30,
        stockOnHand: 40,
        unitsInWindow: 120,
      })
    ).toBe('Urgent');

    expect(
      getReplenishmentUrgency({
        daysCover: 20,
        leadTimeDays: 7,
        safetyStockDays: 5,
        replenishTriggerDays: 30,
        stockOnHand: 80,
        unitsInWindow: 120,
      })
    ).toBe('Medium');

    const explanation = buildReplenishmentExplanation({
      currentStock: 16,
      averageSalesPerDay: 4,
      daysCover: 4,
      leadTimeDays: 7,
      leadTimeDemand: 28,
      safetyStock: 20,
      reorderPoint: 48,
      targetCoverDays: 30,
      suggestedOrder: 104,
    });
    expect(explanation.summaryText).toContain('Current Stock: 16');
    expect(explanation.summaryText).toContain('Suggested Order: 104');
  });

  it('verifies Phase 1 catalog covers 115 sheets, Phase 8 Calculation Registry has 0% variance baseline, and Phase 10 AI insights generate cleanly once >= 90 days exist', () => {
    const totalSheets = WORKBOOK_DISCOVERY_CATALOG.reduce(
      (s, d) => s + d.sheet_count_represented,
      0
    );
    expect(totalSheets).toBe(115);

    const state = buildUnitTestWorkspace();
    const registry = buildCalculationRegistry(state);
    expect(registry.length).toBeGreaterThanOrEqual(7);
    expect(registry.every((r) => r.variancePct === 0)).toBe(true);
    expect(calculateFormulaVariancePct(100, 100)).toBe(0);
    expect(calculateFormulaVariancePct(110, 100)).toBe(10);

    const coverage = getSalesHistoryCoverage(state);
    expect(coverage.eligible).toBe(true);
    const insights = generatePhase10AiInsights(state);
    expect(insights.length).toBeGreaterThan(0);
  });
});
