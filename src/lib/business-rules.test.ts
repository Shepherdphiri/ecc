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
} from './business-rules';
import { computeStockReplenCommand } from './replenishment-engine';
import { createDemoWorkspaceState } from './demo-seed';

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
    const now = new Date('2026-12-04T12:00:00Z');
    expect(isSourceStale('2026-12-04T08:00:00Z', 2, now).stale).toBe(false);
    expect(isSourceStale('2026-12-01T08:00:00Z', 2, now).stale).toBe(true);
  });

  it('computes Stock & Replen command with bundle demand explosion and per-DC allocation', () => {
    const state = createDemoWorkspaceState();
    const summary = computeStockReplenCommand(state);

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
    const dec2026 = new Date('2026-12-04T10:00:00Z');
    const info = getFiscalPeriodInfo(dec2026, 8);
    expect(info.fiscalYear).toBe(2027);
    expect(info.quarter).toBe('Q2');
    expect(info.fyStart).toBe('2026-08-01');
    expect(info.fyEnd).toBe('2027-07-31');
    expect(info.qStart).toBe('2026-11-01');
    expect(info.qEnd).toBe('2027-01-31');
    expect(info.currentMonthKey).toBe('2026-12');
    expect(info.lastYearMonthKey).toBe('2025-12');
  });
});
