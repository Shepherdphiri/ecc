import { z } from 'zod';

export type UserRole =
  | 'Platform Owner'
  | 'Business Owner'
  | 'Manager'
  | 'User'
  | 'Read Only';

export function isReadOnlyRole(role: UserRole): boolean {
  return role === 'Read Only';
}

export function isPlatformOwnerRole(role: UserRole): boolean {
  return role === 'Platform Owner';
}

export interface BusinessTenant {
  id: string;
  code: string;
  name: string;
  currency: string;
  timezone: string;
  vatRate: number;
  fiscalYearStartMonth?: number;
  active: boolean;
}

export const ChannelTypeSchema = z.enum([
  'marketplace',
  'retail',
  'own-store',
  'international',
  'cash/other',
]);
export type ChannelType = z.infer<typeof ChannelTypeSchema>;

export const LocationTypeSchema = z.enum([
  'own-warehouse',
  'channel-DC',
  'FBA/FBM',
]);
export type LocationType = z.infer<typeof LocationTypeSchema>;

export const AttributeDataTypeSchema = z.enum([
  'text',
  'number',
  'boolean',
  'select',
]);
export type AttributeDataType = z.infer<typeof AttributeDataTypeSchema>;

export const BrandSchema = z.object({
  id: z.string(),
  name: z.string().min(1, 'Brand name is required'),
  aliases: z.array(z.string()).default([]),
  active: z.boolean().default(true),
  approvalStatus: z.enum(['approved', 'suggested', 'merged']).default('approved'),
  mergedIntoId: z.string().nullable().optional(),
  discoveredInFile: z.string().optional(),
});
export type Brand = z.infer<typeof BrandSchema>;

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string().min(1, 'Category name is required'),
  parentId: z.string().nullable().default(null),
  source: z.enum(['manual', 'import']).default('manual'),
});
export type Category = z.infer<typeof CategorySchema>;

export const ChannelSchema = z.object({
  id: z.string(),
  code: z.string().min(1, 'Channel code is required'),
  name: z.string().min(1, 'Channel name is required'),
  type: ChannelTypeSchema,
  idFieldName: z.string().min(1, 'ID field name is required'),
  commissionPct: z.number().min(0).max(100),
  feeModel: z.object({
    fulfilmentFeePerUnit: z.number().min(0).default(0),
    paymentGatewayPct: z.number().min(0).max(100).default(0),
    storageFeeMonthly: z.number().min(0).default(0),
    notes: z.string().default(''),
  }),
  activeStatuses: z.array(z.string()).default(['Active', 'Buyable']),
  exportColumns: z.array(z.string()).default([]),
  active: z.boolean().default(true),
});
export type Channel = z.infer<typeof ChannelSchema>;

export const LocationSchema = z.object({
  id: z.string(),
  code: z.string().min(1, 'Location code is required'),
  name: z.string().min(1, 'Location name is required'),
  type: LocationTypeSchema,
  parentChannelId: z.string().nullable().default(null),
  demandSharePct: z.number().min(0).max(100).default(0),
  active: z.boolean().default(true),
});
export type Location = z.infer<typeof LocationSchema>;

export const AttributeDefinitionSchema = z.object({
  id: z.string(),
  key: z.string().min(1).regex(/^[a-z0-9_]+$/, 'Use lowercase snake_case key'),
  label: z.string().min(1),
  dataType: AttributeDataTypeSchema,
  options: z.array(z.string()).default([]),
  categoryId: z.string().nullable().default(null),
  required: z.boolean().default(false),
});
export type AttributeDefinition = z.infer<typeof AttributeDefinitionSchema>;

export const AppSettingsSchema = z.object({
  currency: z.string().default('ZAR'),
  timezone: z.string().default('Africa/Johannesburg'),
  fiscalYearStartMonth: z.number().int().min(1).max(12).default(8),
  vatRate: z.number().min(0).max(1).default(0.15),
  targetCoverDays: z.number().int().min(1).max(365).default(30),
  replenishTriggerDays: z.number().int().min(1).max(365).default(30),
  hardCoverCapDays: z.number().int().min(1).max(365).default(35),
  salesWindowDays: z.union([z.literal(30), z.literal(60), z.literal(90)]).default(30),
  defaultLeadTimeDays: z.number().int().min(1).max(90).default(7),
  safetyStockDays: z.number().int().min(0).max(90).default(5),
  lowCoverAlertDays: z.number().int().min(1).max(180).default(7),
  marginWarningPct: z.number().min(0).max(100).default(15),
  staleSourceThresholdDays: z.number().int().min(1).max(90).default(2),
  excludedSaleStatuses: z.array(z.string()).default(['Cancelled', 'Returned', 'Refunded']),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export interface Product {
  stdCode: string;
  title: string;
  brandId: string;
  categoryId: string;
  status: string;
  cost: number;
  rrpIncVat: number;
  packSize: number;
  barcode?: string | null;
  attributes: Record<string, string | number | boolean>;
  isBundle?: boolean;
}

export interface BundleComponent {
  id: string;
  bundleProductId: string;
  componentProductId: string;
  qty: number;
}

export interface ReplenishmentItemState {
  productId: string;
  locationId: string;
  blocked: boolean;
  qtyLimit: number | null;
  blockReason: string | null;
  qtySending: number | null; // user-editable override
  approved: boolean;
  overrideReason?: string;
  note?: string;
}

export interface SourceFreshness {
  sourceKey: 'SOH' | 'Replen' | 'Retail_SOH' | 'Offers' | 'Sales_History';
  label: string;
  lastUpdated: string; // ISO timestamp
  rowCount: number;
}

export interface SavedFilterView {
  id: string;
  name: string;
  search: string;
  brandId: string;
  categoryId: string;
  dcId: string;
  statusFilter: string;
  activeOnly: boolean;
  lowStockOnly: boolean;
  partialOnly: boolean;
  viewMode: 'action' | 'talm_grid' | 'analytics';
}

export interface ChannelListing {
  id: string;
  productId: string;
  channelId: string;
  channelSku: string;
  externalId: string | null;
  status: string;
  sellingPrice: number;
  rrp: number | null;
  leadTimeDays: number;
  listingQuality: number | null;
  disabledReason: string | null;
}

export interface SalesOrder {
  id: string;
  orderId: string;
  orderDate: string; // YYYY-MM-DD
  channelId: string;
  productId: string;
  customer?: string | null;
  qty: number;
  grossSales: number; // Inc VAT
  promoName?: string | null;
  fees: Record<string, number>;
  netSales: number; // Inc VAT net of fees
  saleStatus: string;
  fulfilmentLocationId?: string | null;
  customerLocationId?: string | null;
}

export interface MonthlySales {
  id: string;
  productId: string;
  channelId: string;
  month: string; // YYYY-MM
  units: number;
  revenue: number; // Inc VAT
}

export interface StockSnapshot {
  id: string;
  productId: string;
  locationId: string;
  onHand: number;
  committed: number;
  onOrder: number;
  inbound: number;
  snapshotDate: string;
}

export interface ReturnRecord {
  rrn: string;
  orderId: string;
  requestDate: string;
  productId: string;
  channelId: string;
  reason: string;
  status: string;
  qtyRequested: number;
  qtyAccepted: number;
  description?: string;
  investigationNote?: string;
}

export interface Budget {
  id: string;
  ownerOrUnit: string;
  channelId: string;
  fiscalYear: number;
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  targetRevenue: number; // Ex VAT or configured baseline (we store Inc VAT for consistency and convert via toggle)
  targetProfit: number;
  gpPct: number;
}

export type ImporterSourceType =
  | 'marketplace_sales'
  | 'listings_offers'
  | 'replenishment'
  | 'erp_stock'
  | 'returns'
  | 'monthly_matrix'
  | 'budgets';

export interface ImportTemplate {
  id: string;
  name: string;
  sourceType: ImporterSourceType;
  channelId: string | null;
  headerRow: number;
  skipDescriptionRows: number;
  columnMapping: Record<string, string>;
  notes: string;
}

export interface ImportWarning {
  row: number;
  column?: string;
  code: 'NA_VALUE' | 'NEGATIVE_STOCK' | 'UNMATCHED_ID' | 'UNKNOWN_BRAND' | 'SECTION_CATEGORY' | 'VALIDATION_ERROR';
  message: string;
  rawValue?: string;
}

export interface ImportRun {
  id: string;
  templateId: string | null;
  type: string;
  filename: string;
  rowsRead: number;
  rowsOk: number;
  rowsRejected: number;
  errors: ImportWarning[];
  dryRun: boolean;
  createdAt: string;
}

export interface CostHistoryRecord {
  id: string;
  businessId: string;
  sku: string;
  cost: number;
  effectiveDate: string; // YYYY-MM-DD
  sourceFilename?: string;
}

export interface AlertRecord {
  id: string;
  businessId: string;
  sku?: string;
  severity: 'Critical' | 'Warning' | 'Info';
  category: string;
  title: string;
  message: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  businessId: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface WorkspaceState {
  activeBusinessId: string;
  onboardingCompleted?: boolean;
  businesses: BusinessTenant[];
  brands: Brand[];
  categories: Category[];
  channels: Channel[];
  locations: Location[];
  attributes: AttributeDefinition[];
  settings: AppSettings;
  products: Product[];
  costHistory: CostHistoryRecord[];
  bundleComponents: BundleComponent[];
  listings: ChannelListing[];
  orders: SalesOrder[];
  monthlySales: MonthlySales[];
  stockSnapshots: StockSnapshot[];
  replenishmentStates: ReplenishmentItemState[];
  productNotes: Record<string, string>;
  sourceFreshness: SourceFreshness[];
  savedViews: SavedFilterView[];
  previousCriticalProductIds: string[];
  returns: ReturnRecord[];
  budgets: Budget[];
  importTemplates: ImportTemplate[];
  importRuns: ImportRun[];
  alerts: AlertRecord[];
  auditLogs: AuditLogRecord[];
  workbookBenchmarks: Record<string, number>;
  unmatchedChannelIds: Array<{
    id: string;
    channelId: string;
    channelSku: string;
    externalId: string | null;
    productTitle: string;
    seenInFile: string;
  }>;
}

export interface GlobalFilters {
  datePreset: 'MTD' | 'QTD' | 'FYTD' | 'LAST_30' | 'LAST_90' | 'ALL';
  channelId: string; // 'ALL' or channel id
  brandId: string; // 'ALL' or brand id
  categoryId: string; // 'ALL' or category id
  locationId: string; // 'ALL' or location id
}
