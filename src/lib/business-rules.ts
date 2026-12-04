/**
 * Pure, unit-tested business logic for Ecom Command Centre.
 * Nothing here references any specific brand, category, channel, or warehouse.
 */

export function calculateRateOfSale(unitsInWindow: number, daysInWindow: number): number {
  if (daysInWindow <= 0 || unitsInWindow <= 0) {
    return 0;
  }
  return unitsInWindow / daysInWindow;
}

export function calculateDaysCover(
  stock: number,
  onWay: number,
  dailyRos: number
): number | 'no sales' {
  if (dailyRos <= 0) {
    return 'no sales';
  }
  const totalAvailable = stock + onWay;
  return Number((totalAvailable / dailyRos).toFixed(1));
}

export function calculateNetSales(
  grossSales: number,
  fees: Record<string, number | null | undefined>
): number {
  const totalFees = Object.values(fees).reduce<number>((sum, fee) => {
    return sum + (typeof fee === 'number' && !Number.isNaN(fee) ? fee : 0);
  }, 0);
  return Number((grossSales - totalFees).toFixed(2));
}

export function toExVat(incVatAmount: number, vatRate: number): number {
  if (vatRate <= 0) return incVatAmount;
  return incVatAmount / (1 + vatRate);
}

export function toIncVat(exVatAmount: number, vatRate: number): number {
  if (vatRate <= 0) return exVatAmount;
  return exVatAmount * (1 + vatRate);
}

export function adjustForVatDisplay(
  incVatAmount: number,
  vatMode: 'INC' | 'EX',
  vatRate: number
): number {
  return vatMode === 'EX' ? toExVat(incVatAmount, vatRate) : incVatAmount;
}

export function calculateYoYPercent(current: number, previous: number): number | null {
  if (previous === 0) {
    return null;
  }
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(1));
}

export function isRevenueOrder(
  saleStatus: string,
  excludedStatuses: string[]
): boolean {
  const normalized = saleStatus.trim().toLowerCase();
  return !excludedStatuses.some((s) => s.trim().toLowerCase() === normalized);
}

export function isActiveStatus(
  status: string,
  channelActiveStatuses: string[]
): boolean {
  const normalized = status.trim().toLowerCase();
  return channelActiveStatuses.some((s) => s.trim().toLowerCase() === normalized);
}

export type CoverStatus = 'critical' | 'warning' | 'healthy' | 'overstock' | 'no_sales';

export function getCoverStatus(
  daysCover: number | 'no sales',
  lowCoverAlertDays: number,
  hardCoverCapDays: number,
  replenishTriggerDays?: number,
  stockOnHand?: number,
  unitsInWindow?: number
): CoverStatus {
  if (
    typeof stockOnHand === 'number' &&
    stockOnHand <= 0 &&
    typeof unitsInWindow === 'number' &&
    unitsInWindow > 0
  ) {
    return 'critical';
  }
  if (daysCover === 'no sales') return 'no_sales';
  if (daysCover < lowCoverAlertDays) return 'critical';
  if (daysCover > hardCoverCapDays) return 'overstock';
  const trigger = replenishTriggerDays ?? lowCoverAlertDays * 2;
  if (daysCover < trigger) return 'warning';
  return 'healthy';
}

export function getMarginStatus(
  marginPct: number,
  marginWarningPct: number
): 'low' | 'healthy' {
  return marginPct < marginWarningPct ? 'low' : 'healthy';
}

export function calculateSuggestedReplenQty(params: {
  targetCoverDays: number;
  replenishTriggerDays?: number;
  dailyRos: number;
  stockAtLocation: number;
  stockOnWay: number;
  qtyLimit?: number | null;
  blocked?: boolean;
  isActive?: boolean;
  supplierAvailableStock?: number;
}): number {
  if (params.blocked) return 0;
  if (params.isActive === false) return 0;
  if (
    params.supplierAvailableStock !== undefined &&
    params.supplierAvailableStock <= 0
  ) {
    return 0;
  }
  if (params.dailyRos <= 0) return 0;

  const currentCover =
    (params.stockAtLocation + params.stockOnWay) / params.dailyRos;
  const trigger = params.replenishTriggerDays ?? params.targetCoverDays;
  if (currentCover >= trigger) {
    return 0;
  }

  const rawNeed =
    params.targetCoverDays * params.dailyRos -
    params.stockAtLocation -
    params.stockOnWay;
  const positive = Math.max(0, Math.ceil(rawNeed));
  if (
    params.qtyLimit !== null &&
    params.qtyLimit !== undefined &&
    params.qtyLimit >= 0
  ) {
    return Math.min(positive, params.qtyLimit);
  }
  return positive;
}

export function calculateMissedSalesRisk(params: {
  dailyRos: number;
  daysCover: number | 'no sales';
  stockAtChannel: number;
  sellingPrice: number;
  criticalCoverDays: number;
  leadTimeDays: number;
}): number {
  if (params.dailyRos <= 0 || params.sellingPrice <= 0) return 0;
  let daysOutOfStock = 0;
  if (params.stockAtChannel <= 0) {
    daysOutOfStock = Math.max(1, params.leadTimeDays);
  } else if (
    params.daysCover !== 'no sales' &&
    params.daysCover < params.criticalCoverDays
  ) {
    daysOutOfStock = Math.max(0, params.criticalCoverDays - params.daysCover);
  }
  return Number((params.dailyRos * daysOutOfStock * params.sellingPrice).toFixed(2));
}

export function classifyAbcPareto<T extends { id: string; revenue: number }>(
  items: T[]
): Map<string, 'A' | 'B' | 'C'> {
  const sorted = [...items].sort((a, b) => b.revenue - a.revenue);
  const totalRev = sorted.reduce((s, i) => s + Math.max(0, i.revenue), 0);
  const result = new Map<string, 'A' | 'B' | 'C'>();
  if (totalRev <= 0) {
    sorted.forEach((i) => result.set(i.id, 'C'));
    return result;
  }
  let cumulative = 0;
  for (const item of sorted) {
    const shareBefore = cumulative / totalRev;
    cumulative += Math.max(0, item.revenue);
    if (shareBefore < 0.8) {
      result.set(item.id, 'A');
    } else if (shareBefore < 0.95) {
      result.set(item.id, 'B');
    } else {
      result.set(item.id, 'C');
    }
  }
  return result;
}

export function isSourceStale(
  lastUpdatedIso: string,
  thresholdDays: number,
  now: Date = new Date()
): { stale: boolean; ageDays: number } {
  const updated = new Date(lastUpdatedIso);
  if (Number.isNaN(updated.getTime())) {
    return { stale: true, ageDays: 999 };
  }
  const diffMs = Math.max(0, now.getTime() - updated.getTime());
  const ageDays = Number((diffMs / (1000 * 60 * 60 * 24)).toFixed(1));
  return { stale: ageDays > thresholdDays, ageDays };
}

export function calculateWeeksCover(daysCover: number | 'no sales'): number | 'no sales' {
  if (daysCover === 'no sales') return 'no sales';
  return Number((daysCover / 7).toFixed(1));
}

export function calculateLeadTimeDemand(dailyRos: number, leadTimeDays: number): number {
  if (dailyRos <= 0 || leadTimeDays <= 0) return 0;
  return Number((dailyRos * leadTimeDays).toFixed(2));
}

export function calculateSafetyStock(dailyRos: number, safetyStockDays: number): number {
  if (dailyRos <= 0 || safetyStockDays <= 0) return 0;
  return Number((dailyRos * safetyStockDays).toFixed(2));
}

export function calculateReorderPoint(leadTimeDemand: number, safetyStock: number): number {
  return Number((Math.max(0, leadTimeDemand) + Math.max(0, safetyStock)).toFixed(2));
}

export type ReplenishmentUrgency = 'Critical' | 'Urgent' | 'Medium' | 'Healthy';

export function getReplenishmentUrgency(params: {
  daysCover: number | 'no sales';
  leadTimeDays: number;
  safetyStockDays: number;
  replenishTriggerDays: number;
  stockOnHand: number;
  unitsInWindow: number;
}): ReplenishmentUrgency {
  if (params.stockOnHand <= 0 && params.unitsInWindow > 0) return 'Critical';
  if (params.daysCover === 'no sales') return 'Healthy';
  if (params.daysCover < params.leadTimeDays) return 'Critical';
  if (params.daysCover < params.leadTimeDays + params.safetyStockDays) return 'Urgent';
  if (params.daysCover < params.replenishTriggerDays) return 'Medium';
  return 'Healthy';
}

export interface ReplenishmentExplanation {
  currentStock: number;
  averageSalesPerDay: number;
  daysCover: number | 'no sales';
  leadTimeDays: number;
  leadTimeDemand: number;
  safetyStock: number;
  reorderPoint: number;
  targetCoverDays: number;
  suggestedOrder: number;
  summaryText: string;
}

export function buildReplenishmentExplanation(
  params: Omit<ReplenishmentExplanation, 'summaryText'>
): ReplenishmentExplanation {
  const coverTxt = params.daysCover === 'no sales' ? 'No sales' : `${params.daysCover}`;
  const summaryText = `Current Stock: ${params.currentStock} · Average Sales Per Day: ${params.averageSalesPerDay} · Days Cover: ${coverTxt} · Target Cover: ${params.targetCoverDays} · Suggested Order: ${params.suggestedOrder}`;
  return { ...params, summaryText };
}

export function calculateFormulaVariancePct(
  appResult: number,
  workbookResult: number
): number {
  if (workbookResult === 0) {
    return appResult === 0 ? 0 : 100;
  }
  return Number((Math.abs((appResult - workbookResult) / workbookResult) * 100).toFixed(4));
}

export function formatZar(
  amount: number,
  options?: { compact?: boolean; decimals?: number }
): string {
  const decimals = options?.decimals ?? (options?.compact ? 1 : 0);
  if (options?.compact) {
    const abs = Math.abs(amount);
    const sign = amount < 0 ? '-' : '';
    if (abs >= 1_000_000) {
      return `${sign}R ${(abs / 1_000_000).toFixed(decimals)}M`;
    }
    if (abs >= 1_000) {
      return `${sign}R ${(abs / 1_000).toFixed(decimals)}k`;
    }
  }
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);
}

export interface FiscalPeriodInfo {
  fiscalYear: number;
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  quarterIndex: 1 | 2 | 3 | 4;
  fyStart: string; // YYYY-MM-DD
  fyEnd: string;
  qStart: string;
  qEnd: string;
  mtdStart: string;
  mtdEnd: string;
  currentMonthKey: string; // YYYY-MM
  lastYearMonthKey: string; // YYYY-MM
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getJohannesburgDateParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const formatted = formatter.format(date); // YYYY-MM-DD
  const [y, m, d] = formatted.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function getFiscalPeriodInfo(
  referenceDate: Date,
  fiscalYearStartMonth: number
): FiscalPeriodInfo {
  const { year, month, day } = getJohannesburgDateParts(referenceDate);

  // If fiscal year starts in month M (e.g. August = 8), then:
  // Oct 2026 belongs to FY2027 (Aug 2026 - Jul 2027) if startMonth > 1, or FY2026 if startMonth === 1
  const fyStartYear = month >= fiscalYearStartMonth ? year : year - 1;
  const fiscalYear = fiscalYearStartMonth === 1 ? fyStartYear : fyStartYear + 1;

  const fyStart = toIsoDate(fyStartYear, fiscalYearStartMonth, 1);
  const endMonth = fiscalYearStartMonth === 1 ? 12 : fiscalYearStartMonth - 1;
  const endYear = fiscalYearStartMonth === 1 ? fyStartYear : fyStartYear + 1;
  const fyEnd = toIsoDate(endYear, endMonth, daysInMonth(endYear, endMonth));

  const monthsSinceStart = (month - fiscalYearStartMonth + 12) % 12;
  const quarterIndex = (Math.floor(monthsSinceStart / 3) + 1) as 1 | 2 | 3 | 4;
  const quarter = `Q${quarterIndex}` as 'Q1' | 'Q2' | 'Q3' | 'Q4';

  const qStartZeroMonth = fiscalYearStartMonth - 1 + (quarterIndex - 1) * 3;
  const qStartYear = fyStartYear + Math.floor(qStartZeroMonth / 12);
  const qStartMonth = (qStartZeroMonth % 12) + 1;
  const qStart = toIsoDate(qStartYear, qStartMonth, 1);

  const qEndZeroMonth = qStartZeroMonth + 2;
  const qEndYear = fyStartYear + Math.floor(qEndZeroMonth / 12);
  const qEndMonth = (qEndZeroMonth % 12) + 1;
  const qEnd = toIsoDate(qEndYear, qEndMonth, daysInMonth(qEndYear, qEndMonth));

  const mtdStart = toIsoDate(year, month, 1);
  const mtdEnd = toIsoDate(year, month, day);

  return {
    fiscalYear,
    quarter,
    quarterIndex,
    fyStart,
    fyEnd,
    qStart,
    qEnd,
    mtdStart,
    mtdEnd,
    currentMonthKey: `${year}-${pad2(month)}`,
    lastYearMonthKey: `${year - 1}-${pad2(month)}`,
  };
}
