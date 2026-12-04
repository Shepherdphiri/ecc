import { describe, it, expect } from 'vitest';
import Papa from 'papaparse';
import {
  buildBlankCsvTemplate,
  detectHeaderRow,
  extractHeaders,
  autoGuessMapping,
  parseSpreadsheetDate,
  runMarketplaceSalesImport,
  runSohImport,
  runCostHistoryImport,
  runReturnsImport,
} from './importer';
import { Brand, Category, Channel, ChannelListing, ImportTemplate, Location, Product } from './types';

const TEST_CHANNEL: Channel = {
  id: 'ch-test',
  code: 'MKT',
  name: 'Test Marketplace',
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
  exportColumns: [],
  active: true,
};

const TEST_BRANDS: Brand[] = [
  {
    id: 'brand-alpha',
    name: 'Brand Alpha',
    aliases: ['BRAND ALPHA', 'alpha'],
    active: true,
    approvalStatus: 'approved',
  },
];

const TEST_CATEGORIES: Category[] = [
  {
    id: 'cat-app',
    name: 'Small Appliances',
    parentId: null,
    source: 'manual',
  },
];

const TEST_LOCATIONS: Location[] = [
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
    parentChannelId: 'ch-test',
    demandSharePct: 100,
    active: true,
  },
];

const TEST_PRODUCTS: Product[] = [
  {
    stdCode: '00841-KTL',
    title: 'Stainless Kettle 1.7L',
    brandId: 'brand-alpha',
    categoryId: 'cat-app',
    status: 'Active',
    cost: 200,
    rrpIncVat: 699,
    packSize: 1,
    barcode: '6001000000011',
    attributes: {},
  },
  {
    stdCode: '00912-FAN',
    title: 'Cooling Fan',
    brandId: 'brand-alpha',
    categoryId: 'cat-app',
    status: 'Active',
    cost: 150,
    rrpIncVat: 499,
    packSize: 1,
    barcode: '6001000000028',
    attributes: {},
  },
];

const TEST_LISTINGS: ChannelListing[] = [
  {
    id: 'lst-1',
    productId: '00841-KTL',
    channelId: 'ch-test',
    channelSku: '00841-KTL',
    externalId: 'EXT-101',
    status: 'Buyable',
    sellingPrice: 699,
    rrp: 699,
    leadTimeDays: 5,
    listingQuality: 95,
    disabledReason: null,
  },
];

const TEST_TEMPLATE: ImportTemplate = {
  id: 'tpl-sales',
  name: 'Standard Sales Export',
  sourceType: 'marketplace_sales',
  channelId: 'ch-test',
  headerRow: 2,
  skipDescriptionRows: 1,
  columnMapping: {
    orderDate: 'Order Date',
    saleStatus: 'Order Status',
    orderId: 'Order ID',
    productTitle: 'Product Title',
    channelSku: 'Channel SKU',
    externalId: 'Offer ID',
    brandName: 'Brand',
    barcode: 'Barcode',
    qty: 'Qty',
    grossSales: 'Gross Sales',
    commissionFee: 'Commission',
    fulfilmentFee: 'Fulfilment Fee',
    stockOnHand: 'Stock On Hand',
  },
  notes: '',
};

const TEST_SALES_CSV = [
  ['Export Title', 'Generated Report', '', '', '', '', '', '', '', '', '', '', ''],
  ['Order Date', 'Order Status', 'Order ID', 'Product Title', 'Channel SKU', 'Offer ID', 'Brand', 'Barcode', 'Qty', 'Gross Sales', 'Commission', 'Fulfilment Fee', 'Stock On Hand'],
  ['Format YYYY-MM-DD', 'Description row to skip automatically', 'Required', 'Optional', 'Preserve leading zeros', 'Channel ID', 'Brand alias', 'GTIN', 'Units', 'Inc VAT', 'Fee', 'Fee', 'Snapshot'],
  ['.', 'Small Appliances', '', '', '', '', '', '', '', '', '', '', ''],
  ['46357', 'Delivered', 'ORD-9001', 'Stainless Kettle 1.7L', '00841-KTL', 'EXT-101', 'BRAND ALPHA', '0600100000011', '3', '2097', '251.64', '105', '12'],
  ['02/12/2026', 'Delivered', 'ORD-9002', 'Cooling Fan', '00912-FAN', 'EXT-102', 'alpha', '0600100000028', '2', '998', '#N/A', '70', '-4'],
  ['2026-12-03', 'Delivered', 'ORD-9003', 'Unmapped Flask', '00999-FLK', 'EXT-999', 'Solstice Living', '0600100000099', '1', '399', '47.88', '35', '5'],
].map((row) => row.join(',')).join('\n');

const TEST_SOH_CSV = [
  'SKU,Description,Stock On Hand,Warehouse,Location',
  '00841-KTL,Stainless Kettle 1.7L,85,WH-SOH,WH-SOH',
  '00912-FAN,Cooling Fan,40,WH-SOH,CPT',
  '00777-NEW,New Ceramic Mug,15,MAIN-WH,MAIN-WH',
  '00999-BAD,Broken Qty Row,NOT_A_NUMBER,WH-SOH,WH-SOH',
].join('\n');

const TEST_COST_CSV = [
  'SKU,Cost,Effective Date',
  '00841-KTL,329.50,2026-09-01',
  '00912-FAN,185.00,2026-09-01',
  '00999-BAD,-10,INVALID_DATE',
].join('\n');

const TEST_RETURNS_CSV = [
  'SKU,Reason,Quantity,Value,Marketplace,Date',
  '00841-KTL,Damaged in transit,1,699,MKT,2026-09-10',
  '00912-FAN,Customer changed mind,2,998,MKT,2026-09-12',
  'BAD-SKU,Defective,0,100,MKT,INVALID',
].join('\n');

describe('generic importer engine', () => {
  it('converts Excel serial dates and ZA DD/MM/YYYY dates accurately', () => {
    // 46357 -> 2026-12-01 in Excel 1900 date system
    expect(parseSpreadsheetDate(46357)).toBe('2026-12-01');
    expect(parseSpreadsheetDate('03/12/2026')).toBe('2026-12-03');
    expect(parseSpreadsheetDate('2026-12-04')).toBe('2026-12-04');
    expect(parseSpreadsheetDate('#N/A')).toBeNull();
  });

  it('generates header-only blank CSV templates with zero sample data rows', () => {
    (['sales', 'soh', 'cost', 'returns'] as const).forEach((mod) => {
      const csv = buildBlankCsvTemplate(mod);
      const lines = csv.trim().split(/\r?\n/);
      expect(lines).toHaveLength(1);
    });
  });

  it('detects header rows, cleans #N/A, preserves leading zeros, resolves brand aliases, flags negative stock, and detects section categories', () => {
    const parsed = Papa.parse<unknown[]>(TEST_SALES_CSV, { dynamicTyping: false });
    const rawRows = parsed.data as unknown[][];

    const detected = detectHeaderRow(rawRows);
    expect(detected.headerRow).toBe(2);

    const headers = extractHeaders(rawRows, detected.headerRow);
    const mapping = autoGuessMapping(headers, TEST_TEMPLATE);

    const result = runMarketplaceSalesImport({
      rawRows,
      headerRow: detected.headerRow,
      skipDescriptionRows: detected.skipDescriptionRows,
      columnMapping: mapping,
      channel: TEST_CHANNEL,
      brands: TEST_BRANDS,
      categories: TEST_CATEGORIES,
      products: TEST_PRODUCTS,
      listings: TEST_LISTINGS,
    });

    expect(result.rowsRead).toBe(3);
    expect(result.rowsOk).toBe(3);
    expect(result.rowsRejected).toBe(0);

    // Leading zeros preserved on SKU & barcode
    expect(result.ordersToUpsert[0].productId).toBe('00841-KTL');
    expect(result.ordersToUpsert[0].orderDate).toBe('2026-12-01');
    expect(result.ordersToUpsert[0].grossSales).toBe(2097);

    // Section header "." -> "Small Appliances" detected
    expect(result.detectedCategories).toContain('Small Appliances');

    // Unknown brand "Solstice Living" queued for approval/merge
    expect(result.suggestedBrands).toContain('Solstice Living');

    // Brand alias "BRAND ALPHA" and "alpha" resolved to "Brand Alpha"
    expect(result.previewRows[0].brandResolved).toBe('Brand Alpha');
    expect(result.previewRows[1].brandResolved).toBe('Brand Alpha');

    // #N/A and negative stock warnings surfaced
    expect(result.warnings.some((w) => w.code === 'NA_VALUE')).toBe(true);
    expect(result.warnings.some((w) => w.code === 'NEGATIVE_STOCK')).toBe(true);

    // Unmatched ID reported for "00999-FLK"
    expect(result.unmatchedIds.some((u) => u.channelSku === '00999-FLK')).toBe(true);
  });

  it('bootstraps products and locations from SOH on an empty workspace and reports row-level validation errors', () => {
    // SOH Upload on clean empty workspace: 3 valid rows + 1 invalid quantity row
    const sohRows = Papa.parse<unknown[]>(TEST_SOH_CSV, { dynamicTyping: false }).data as unknown[][];
    const emptySohRes = runSohImport({
      rawRows: sohRows,
      headerRow: 1,
      skipDescriptionRows: 0,
      products: [],
      locations: [],
    });
    expect(emptySohRes.rowsRead).toBe(4);
    expect(emptySohRes.rowsOk).toBe(3);
    expect(emptySohRes.rowsRejected).toBe(1);
    expect(emptySohRes.productsToUpsert).toHaveLength(3);
    expect(emptySohRes.locationsToCreate.length).toBeGreaterThanOrEqual(2);
    expect(emptySohRes.errorRows[0].sku).toBe('00999-BAD');

    // Cost Upload: 2 valid rows + 1 invalid row
    const costRows = Papa.parse<unknown[]>(TEST_COST_CSV, { dynamicTyping: false }).data as unknown[][];
    const costRes = runCostHistoryImport({
      rawRows: costRows,
      headerRow: 1,
      skipDescriptionRows: 0,
      businessId: 'biz-test',
      filename: 'cost_test.csv',
      products: TEST_PRODUCTS,
    });
    expect(costRes.rowsRead).toBe(3);
    expect(costRes.rowsOk).toBe(2);
    expect(costRes.rowsRejected).toBe(1);
    expect(costRes.costRecords[0].cost).toBe(329.5);

    // Returns Upload: 2 valid rows + 1 invalid row
    const retRows = Papa.parse<unknown[]>(TEST_RETURNS_CSV, { dynamicTyping: false }).data as unknown[][];
    const retRes = runReturnsImport({
      rawRows: retRows,
      headerRow: 1,
      skipDescriptionRows: 0,
      products: TEST_PRODUCTS,
      channels: [TEST_CHANNEL],
    });
    expect(retRes.rowsRead).toBe(3);
    expect(retRes.rowsOk).toBe(2);
    expect(retRes.rowsRejected).toBe(1);
    expect(retRes.errorRows[0].sku).toBe('BAD-SKU');
  });
});
