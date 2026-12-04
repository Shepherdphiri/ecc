import { describe, it, expect } from 'vitest';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import {
  buildBlankCsvTemplate,
  detectHeaderRow,
  detectImportModule,
  extractHeaders,
  autoGuessMapping,
  parseSpreadsheetDate,
  parseSpreadsheetFile,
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

const TEST_SOH_WITH_PRICES_CSV = [
  '#,Item No.,Item Description,Bar Code,In Stock,List Price',
  '1,04103101461,"LONGLIFE AAA, BLI 10",4008496609314,0,20',
  '2,04103101461BU,LONGLIFE BATTERIES AAA BULK PACK,6009715640161,0,450',
  '3,04600945416,SIZE 675 HEARING AID BATTERIES (6 PK),96178218,0,45',
  '4,04606945416,SIZE 13 HEARING AID BATTERIES,96178225,1500,20',
].join('\n');

const TEST_COST_CSV = [
  'SKU,Cost,Effective Date',
  '00841-KTL,329.50,2026-09-01',
  '00912-FAN,185.00,2026-09-01',
  '00999-BAD,-10,INVALID_DATE',
].join('\n');

const TEST_FLEXIBLE_COST_CSV = [
  'Item No.,Unit Cost',
  '04103101461,12.50',
  '04606945416,14.00',
].join('\n');

const TEST_RETURNS_CSV = [
  'SKU,Reason,Quantity,Value,Marketplace,Date',
  '00841-KTL,Damaged in transit,1,699,MKT,2026-09-10',
  '00912-FAN,Customer changed mind,2,998,MKT,2026-09-12',
  'BAD-SKU,Defective,0,100,MKT,INVALID',
].join('\n');

describe('generic importer engine', () => {
  it('converts Excel serial dates, ZA DD/MM/YYYY, and DD.MM.YYYY dates accurately', () => {
    expect(parseSpreadsheetDate(46357)).toBe('2026-12-01');
    expect(parseSpreadsheetDate('03/12/2026')).toBe('2026-12-03');
    expect(parseSpreadsheetDate('04.12.2026')).toBe('2026-12-04');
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

  it('parses "# | Item No. | Item Description | Bar Code | In Stock | List Price" SOH sheets flexibly and extracts prices/barcodes', () => {
    const parsed = Papa.parse<unknown[]>(TEST_SOH_WITH_PRICES_CSV, { dynamicTyping: false });
    const rawRows = parsed.data as unknown[][];
    const detected = detectHeaderRow(rawRows);
    expect(detected.headerRow).toBe(1);

    const headers = extractHeaders(rawRows, detected.headerRow);
    expect(detectImportModule(headers, 'Independant - SOH with Prices-04.12.2026.xlsx').module).toBe('soh');

    const sohRes = runSohImport({
      rawRows,
      headerRow: detected.headerRow,
      skipDescriptionRows: detected.skipDescriptionRows,
      filename: 'Independant - SOH with Prices-04.12.2026.xlsx',
      products: [],
      locations: [],
    });

    expect(sohRes.rowsRead).toBe(4);
    expect(sohRes.rowsOk).toBe(4);
    expect(sohRes.rowsRejected).toBe(0);
    expect(sohRes.snapshotDate).toBe('2026-12-04');
    expect(sohRes.detectedMapping.sku).toBe('Item No.');
    expect(sohRes.detectedMapping.stockOnHand).toBe('In Stock');
    expect(sohRes.detectedMapping.barcode).toBe('Bar Code');
    expect(sohRes.detectedMapping.listPrice).toBe('List Price');

    // Leading zeros, barcodes, and list prices preserved on bootstrapped products
    expect(sohRes.productsToUpsert[0].stdCode).toBe('04103101461');
    expect(sohRes.productsToUpsert[0].barcode).toBe('4008496609314');
    expect(sohRes.productsToUpsert[0].rrpIncVat).toBe(20);
    expect(sohRes.productsToUpsert[1].stdCode).toBe('04103101461BU');
    expect(sohRes.productsToUpsert[1].rrpIncVat).toBe(450);
    expect(sohRes.snapshotPatches[3].onHand).toBe(1500);
    expect(sohRes.locationsToCreate[0].code).toBe('MAIN-WH');
  });

  it('auto-selects the populated data sheet from a multi-sheet XLSX workbook', async () => {
    const wb = XLSX.utils.book_new();
    const coverSheet = XLSX.utils.aoa_to_sheet([['Report Title'], ['Generated Today']]);
    const sohSheet = XLSX.utils.aoa_to_sheet([
      ['#', 'Item No.', 'Item Description', 'Bar Code', 'In Stock', 'List Price'],
      ['1', '04103101461', 'LONGLIFE AAA, BLI 10', '4008496609314', '25', '20'],
      ['2', '04606945416', 'SIZE 13 HEARING AID BATTERIES', '96178225', '1500', '20'],
    ]);
    XLSX.utils.book_append_sheet(wb, coverSheet, 'Summary');
    XLSX.utils.book_append_sheet(wb, sohSheet, 'SOH Data');

    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const file = new File([buf], 'Independant - SOH with Prices-04.12.2026.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const parsed = await parseSpreadsheetFile(file);
    expect(parsed.sheetNames).toEqual(['Summary', 'SOH Data']);
    expect(parsed.selectedSheet).toBe('SOH Data');
    expect(parsed.headers).toContain('In Stock');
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

    expect(result.ordersToUpsert[0].productId).toBe('00841-KTL');
    expect(result.ordersToUpsert[0].orderDate).toBe('2026-12-01');
    expect(result.ordersToUpsert[0].grossSales).toBe(2097);

    expect(result.detectedCategories).toContain('Small Appliances');
    expect(result.suggestedBrands).toContain('Solstice Living');
    expect(result.previewRows[0].brandResolved).toBe('Brand Alpha');
    expect(result.previewRows[1].brandResolved).toBe('Brand Alpha');
    expect(result.warnings.some((w) => w.code === 'NA_VALUE')).toBe(true);
    expect(result.warnings.some((w) => w.code === 'NEGATIVE_STOCK')).toBe(true);
    expect(result.unmatchedIds.some((u) => u.channelSku === '00999-FLK')).toBe(true);
  });

  it('bootstraps products and locations from SOH, supports Cost files without dates, and reports row-level validation errors', () => {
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

    // Flexible 2-column Cost file ("Item No.,Unit Cost") without Effective Date
    const flexCostRows = Papa.parse<unknown[]>(TEST_FLEXIBLE_COST_CSV, { dynamicTyping: false }).data as unknown[][];
    const flexDetected = detectHeaderRow(flexCostRows);
    expect(flexDetected.headerRow).toBe(1);
    const flexCostRes = runCostHistoryImport({
      rawRows: flexCostRows,
      headerRow: flexDetected.headerRow,
      skipDescriptionRows: 0,
      businessId: 'biz-test',
      filename: 'supplier_costs_04.12.2026.csv',
      products: [],
    });
    expect(flexCostRes.rowsOk).toBe(2);
    expect(flexCostRes.costRecords[0].sku).toBe('04103101461');
    expect(flexCostRes.costRecords[0].effectiveDate).toBe('2026-12-04');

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

  it('auto-detects and parses Takealot Seller Portal sales summary reports (Row 2 descriptions, DC stock, warehouse SOH, listing statuses)', () => {
    const takealotSalesCsv = [
      [
        'TSIN',
        'SKU',
        'Takealot Barcode',
        'Product Title',
        'Status',
        'Page Views',
        'Conversion Rate',
        'Units Sold CPT',
        'Units Sold JHB',
        'Units Sold DBN',
        'Total units sold',
        'Sales CPT (Rand)',
        'Sales JHB (Rand)',
        'Sales DBN (Rand)',
        'Total sales (Rand)',
        'In Stock CPT',
        'In Stock JHB',
        'In Stock DBN',
        'Total In Stock at Takealot',
        'SOH My Warehouse',
        'Days since last sale',
        'In Stock Days Cover',
        'RRP',
        'Current Price',
        '% saving',
        'Leadtime',
      ],
      [
        'Takealot Product Id',
        'Seller Product Identifier',
        'Universal barcode of the item',
        'Product Title',
        'Current status of the offer',
        'Number of product page views',
        'Ratio between views and units',
        'Number of units shipped CPT',
        'Number of units shipped JHB',
        'Number of units shipped DBN',
        'Total units shipped',
        'Value of units shipped CPT',
        'Value of units shipped JHB',
        'Value of units shipped DBN',
        'Value of units shipped',
        'Total number of available CPT',
        'Total number of available JHB',
        'Total number of available DBN',
        'Total number of available units',
        'Number of leadtime units',
        'Number of days since last sale',
        'In Stock Days Cover',
        'Suggested retail price',
        'Price the product is sold at',
        '% difference between RRP',
        'Leadtime days as reflected on Seller Portal',
      ],
      [
        '49968375',
        'SNGBK',
        '6.12521E+11',
        "Squat 'n Go 7-Inch",
        'Disabled by Seller',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '2472',
        'No sales in last 30 days',
        '0',
        '299',
        '199',
        '33',
        'n/a',
      ],
      [
        '49968376',
        '9.90068E+12',
        '6.12521E+11',
        "Squat 'n Go 7-Inch White",
        'Not Buyable',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '0',
        '2023',
        'No sales in last 30 days',
        '0',
        '315',
        '225',
        '29',
        'n/a',
      ],
      [
        '51234567',
        '04103101461',
        '4008496609314',
        'Longlife AAA Blister 10',
        'Buyable',
        '120',
        '5.5',
        '4',
        '6',
        '0',
        '10',
        '200',
        '300',
        '0',
        '500',
        '12',
        '18',
        '3',
        '33',
        '150',
        '1',
        '22',
        '60',
        '50',
        '17',
        '3',
      ],
    ]
      .map((r) => r.join(','))
      .join('\n');

    const rawRows = Papa.parse<unknown[]>(takealotSalesCsv, { dynamicTyping: false }).data as unknown[][];
    const detected = detectHeaderRow(rawRows);
    expect(detected.headerRow).toBe(1);
    expect(detected.skipDescriptionRows).toBe(1);

    const headers = extractHeaders(rawRows, detected.headerRow);
    expect(detectImportModule(headers, 'takealot_sales_report_04.12.2026.csv')).toEqual({
      module: 'sales',
      confidence: 'high',
    });

    const mapping = autoGuessMapping(headers, null);
    const result = runMarketplaceSalesImport({
      rawRows,
      headerRow: detected.headerRow,
      skipDescriptionRows: detected.skipDescriptionRows,
      columnMapping: mapping,
      channel: TEST_CHANNEL,
      brands: TEST_BRANDS,
      categories: TEST_CATEGORIES,
      products: [],
      listings: [],
      locations: [],
      filename: 'takealot_sales_report_04.12.2026.csv',
    });

    expect(result.rowsRead).toBe(3);
    expect(result.rowsOk).toBe(3);
    expect(result.rowsRejected).toBe(0);

    // Only the row with sales > 0 generates a SalesOrder
    expect(result.ordersToUpsert).toHaveLength(1);
    expect(result.ordersToUpsert[0].productId).toBe('04103101461');
    expect(result.ordersToUpsert[0].qty).toBe(10);
    expect(result.ordersToUpsert[0].grossSales).toBe(500);
    expect(result.ordersToUpsert[0].orderDate).toBe('2026-12-04');
    expect(result.ordersToUpsert[0].saleStatus).toBe('Delivered');

    // All 3 rows preserve listings, TSIN, statuses, current price, RRP, and leadtime
    expect(result.listingsToUpsert).toHaveLength(3);
    expect(result.listingsToUpsert?.[0].status).toBe('Disabled by Seller');
    expect(result.listingsToUpsert?.[0].externalId).toBe('49968375');
    expect(result.listingsToUpsert?.[0].sellingPrice).toBe(199);
    expect(result.listingsToUpsert?.[0].rrp).toBe(299);
    expect(result.listingsToUpsert?.[0].leadTimeDays).toBe(5);
    expect(result.listingsToUpsert?.[1].status).toBe('Not Buyable');
    expect(result.listingsToUpsert?.[2].status).toBe('Buyable');
    expect(result.listingsToUpsert?.[2].leadTimeDays).toBe(3);

    // Dynamic DC & Warehouse discovery (CPT, JHB, DBN, MAIN-WH) + stock snapshots
    const locCodes = (result.locationsToCreate ?? []).map((l) => l.code);
    expect(locCodes).toContain('MAIN-WH');
    expect(locCodes).toContain('CPT');
    expect(locCodes).toContain('JHB');
    expect(locCodes).toContain('DBN');
    const jhbLoc = result.locationsToCreate?.find((l) => l.code === 'JHB');
    expect(jhbLoc?.demandSharePct).toBe(60);
    expect(result.stockSnapshotsToUpsert?.find((s) => s.productId === 'SNGBK' && s.locationId === 'loc-main-wh')?.onHand).toBe(2472);
    expect(result.stockSnapshotsToUpsert?.find((s) => s.productId === '04103101461' && s.locationId === jhbLoc?.id)?.onHand).toBe(18);
  });
});
