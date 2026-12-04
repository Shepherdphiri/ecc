import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import {
  Brand,
  Category,
  Channel,
  ChannelListing,
  ImportTemplate,
  ImportWarning,
  Product,
  SalesOrder,
} from './types';
import { calculateNetSales } from './business-rules';

export interface ParsedSheetData {
  filename: string;
  sheetNames: string[];
  selectedSheet: string;
  rawRows: unknown[][];
  detectedHeaderRow: number; // 1-indexed
  headers: string[];
  suggestedSkipDescriptionRows: number;
}

export const MARKETPLACE_SALES_FIELDS = [
  { key: 'orderDate', label: 'Order Date', required: true },
  { key: 'saleStatus', label: 'Sale Status', required: true },
  { key: 'orderId', label: 'Order ID', required: true },
  { key: 'productTitle', label: 'Product Title', required: false },
  { key: 'channelSku', label: 'Channel SKU / Std Code', required: true },
  { key: 'externalId', label: 'Channel ID (TSIN / ASIN / Offer)', required: false },
  { key: 'brandName', label: 'Brand Name', required: false },
  { key: 'categoryName', label: 'Category', required: false },
  { key: 'barcode', label: 'Barcode', required: false },
  { key: 'qty', label: 'Quantity', required: true },
  { key: 'grossSales', label: 'Gross Sales (Inc VAT)', required: true },
  { key: 'commissionFee', label: 'Commission Fee', required: false },
  { key: 'fulfilmentFee', label: 'Fulfilment / Courier Fee', required: false },
  { key: 'otherFees', label: 'Other Fees', required: false },
  { key: 'netSales', label: 'Net Sales', required: false },
  { key: 'promoName', label: 'Promotion Name', required: false },
  { key: 'stockOnHand', label: 'Stock Snapshot (Optional)', required: false },
] as const;

const NA_LITERALS = new Set(['#N/A', 'N/A', '#NA', 'NA', '#REF!', '#VALUE!', '#DIV/0!', '#NAME?']);

export function cleanCellString(val: unknown): { value: string | null; isNa: boolean } {
  if (val === null || val === undefined) return { value: null, isNa: false };
  const str = String(val).trim();
  if (str === '') return { value: null, isNa: false };
  if (NA_LITERALS.has(str.toUpperCase())) {
    return { value: null, isNa: true };
  }
  return { value: str, isNa: false };
}

/**
 * Keeps SKUs and barcodes as exact strings (preserving leading zeros).
 */
export function cleanSkuOrBarcode(val: unknown): { value: string | null; isNa: boolean } {
  const cleaned = cleanCellString(val);
  if (cleaned.isNa || cleaned.value === null) return cleaned;
  // Remove accidental whitespace inside or around, keep leading zeros intact
  return { value: cleaned.value, isNa: false };
}

export function cleanNumber(val: unknown): { value: number | null; isNa: boolean; invalid: boolean } {
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return { value: null, isNa: true, invalid: false };
    return { value: val, isNa: false, invalid: false };
  }
  const cleaned = cleanCellString(val);
  if (cleaned.isNa) return { value: null, isNa: true, invalid: false };
  if (cleaned.value === null) return { value: null, isNa: false, invalid: false };

  // Strip currency symbols like "R", "ZAR", spaces, and thousand commas
  const normalized = cleaned.value
    .replace(/ZAR/gi, '')
    .replace(/^R\s*/i, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  const parsed = Number(normalized);
  if (Number.isNaN(parsed)) {
    return { value: null, isNa: false, invalid: true };
  }
  return { value: parsed, isNa: false, invalid: false };
}

/**
 * Converts Excel serial date (1900 date system), ISO string, or DD/MM/YYYY to YYYY-MM-DD.
 */
export function parseSpreadsheetDate(val: unknown): string | null {
  if (val === null || val === undefined) return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }

  if (typeof val === 'number' && val > 20000 && val < 90000) {
    // Excel serial date epoch: 1899-12-30 UTC
    const utcMillis = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMillis);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

  const str = String(val).trim();
  if (!str || NA_LITERALS.has(str.toUpperCase())) return null;

  // Numeric string representing Excel serial
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    return parseSpreadsheetDate(Number(str));
  }

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY (standard South African format)
  const zaMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (zaMatch) {
    const [, d, m, y] = zaMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const fallback = new Date(str);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString().slice(0, 10);
  }
  return null;
}

const HEADER_KEYWORDS = [
  'order',
  'date',
  'sku',
  'tsin',
  'asin',
  'product',
  'title',
  'qty',
  'quantity',
  'gross',
  'net',
  'sales',
  'status',
  'brand',
  'fee',
  'commission',
  'barcode',
];

export function detectHeaderRow(rawRows: unknown[][]): {
  headerRow: number;
  skipDescriptionRows: number;
} {
  let bestIndex = 0;
  let bestScore = -1;

  const limit = Math.min(rawRows.length, 15);
  for (let i = 0; i < limit; i++) {
    const row = rawRows[i] || [];
    const nonEmpty = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmpty.length < 3) continue;

    let score = nonEmpty.length * 0.5;
    for (const cell of nonEmpty) {
      const lower = cell.toLowerCase();
      if (HEADER_KEYWORDS.some((kw) => lower.includes(kw))) {
        score += 3;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  // Check if the row immediately below the header looks like a note/description row
  let skipDescriptionRows = 0;
  const nextRow = rawRows[bestIndex + 1];
  if (nextRow) {
    const nextTexts = nextRow.map((c) => String(c ?? '').trim()).filter(Boolean);
    const noteSignals = nextTexts.filter(
      (t) =>
        t.length > 35 ||
        /^(note|description|e\.g\.|required|optional|format|do not)/i.test(t)
    );
    if (noteSignals.length >= 2) {
      skipDescriptionRows = 1;
    }
  }

  return {
    headerRow: bestIndex + 1,
    skipDescriptionRows,
  };
}

export function extractHeaders(rawRows: unknown[][], headerRow: number): string[] {
  const row = rawRows[headerRow - 1] || [];
  return row.map((cell, idx) => {
    const s = String(cell ?? '').trim();
    return s || `Column ${idx + 1}`;
  });
}

export function autoGuessMapping(
  headers: string[],
  existingTemplate?: ImportTemplate | null
): Record<string, string> {
  if (existingTemplate) {
    const matched: Record<string, string> = {};
    for (const [targetField, sourceHeader] of Object.entries(existingTemplate.columnMapping)) {
      if (headers.includes(sourceHeader)) {
        matched[targetField] = sourceHeader;
      }
    }
    if (Object.keys(matched).length >= 3) return matched;
  }

  const guessRules: Record<string, RegExp[]> = {
    orderDate: [/order\s*date/i, /^date$/i, /sale\s*date/i],
    saleStatus: [/sale\s*status/i, /^status$/i, /order\s*status/i],
    orderId: [/order\s*id/i, /order\s*#/i, /order\s*number/i],
    productTitle: [/product\s*title/i, /^product$/i, /item\s*name/i, /title/i],
    channelSku: [/channel\s*sku/i, /offer\s*sku/i, /std\s*code/i, /^sku$/i],
    externalId: [/tsin/i, /asin/i, /fsn/i, /channel\s*id/i, /external\s*id/i],
    brandName: [/^brand$/i, /brand\s*name/i],
    categoryName: [/category/i, /department/i],
    barcode: [/barcode/i, /ean/i, /gtin/i, /upc/i],
    qty: [/^qty$/i, /quantity/i, /units/i],
    grossSales: [/gross\s*sales/i, /gross/i, /total\s*sales/i, /revenue/i],
    commissionFee: [/commission/i, /referral\s*fee/i],
    fulfilmentFee: [/fulfilment/i, /fulfillment/i, /courier/i, /shipping\s*fee/i],
    otherFees: [/other\s*fee/i, /admin\s*fee/i],
    netSales: [/net\s*sales/i, /payout/i, /^net$/i],
    promoName: [/promo/i, /campaign/i],
    stockOnHand: [/stock/i, /on\s*hand/i, /inventory/i],
  };

  const result: Record<string, string> = {};
  for (const [target, patterns] of Object.entries(guessRules)) {
    for (const pattern of patterns) {
      const found = headers.find((h) => pattern.test(h));
      if (found) {
        result[target] = found;
        break;
      }
    }
  }
  return result;
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedSheetData> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const text = await file.text();
    const parsed = Papa.parse<unknown[]>(text, {
      skipEmptyLines: false,
      dynamicTyping: false, // Keep SKUs & barcodes as strings (leading zeros preserved)
    });
    const rawRows = (parsed.data || []) as unknown[][];
    const detected = detectHeaderRow(rawRows);
    return {
      filename: file.name,
      sheetNames: ['CSV'],
      selectedSheet: 'CSV',
      rawRows,
      detectedHeaderRow: detected.headerRow,
      headers: extractHeaders(rawRows, detected.headerRow),
      suggestedSkipDescriptionRows: detected.skipDescriptionRows,
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    raw: false, // Preserve formatted strings for leading-zero SKUs/barcodes when possible
    cellDates: false,
  });
  const selectedSheet = workbook.SheetNames[0];
  const sheet = workbook.Sheets[selectedSheet];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });
  const detected = detectHeaderRow(rawRows);
  return {
    filename: file.name,
    sheetNames: workbook.SheetNames,
    selectedSheet,
    rawRows,
    detectedHeaderRow: detected.headerRow,
    headers: extractHeaders(rawRows, detected.headerRow),
    suggestedSkipDescriptionRows: detected.skipDescriptionRows,
  };
}

export function isSectionHeaderRow(cells: unknown[]): string | null {
  const nonEmpty = cells
    .map((c) => String(c ?? '').trim())
    .filter((s) => s !== '');
  if (nonEmpty.length === 0) return null;

  // Pattern 1: Row starts with "." or "•" followed by a category title (e.g. [".", "Small Appliances"] or [". Small Appliances"])
  if (nonEmpty[0] === '.' && nonEmpty.length >= 2) {
    return nonEmpty[1];
  }
  if (/^\.\s+.+/.test(nonEmpty[0]) && nonEmpty.length <= 2) {
    return nonEmpty[0].replace(/^\.\s+/, '').trim();
  }
  // Pattern 2: Title-only section row (1 populated cell, no numbers, not an #N/A marker)
  if (
    nonEmpty.length === 1 &&
    !NA_LITERALS.has(nonEmpty[0].toUpperCase()) &&
    !/^\d+$/.test(nonEmpty[0]) &&
    nonEmpty[0].length >= 3 &&
    nonEmpty[0].length <= 60
  ) {
    return nonEmpty[0];
  }
  return null;
}

export function resolveBrandByNameOrAlias(
  rawBrand: string,
  brands: Brand[]
): Brand | null {
  const needle = rawBrand.trim().toLowerCase();
  if (!needle) return null;
  for (const brand of brands) {
    if (brand.approvalStatus === 'merged' && brand.mergedIntoId) continue;
    if (brand.name.trim().toLowerCase() === needle) return brand;
    if (brand.aliases.some((a) => a.trim().toLowerCase() === needle)) {
      return brand;
    }
  }
  return null;
}

export interface ImporterDryRunResult {
  rowsRead: number;
  rowsOk: number;
  rowsRejected: number;
  warnings: ImportWarning[];
  ordersToUpsert: SalesOrder[];
  suggestedBrands: string[];
  detectedCategories: string[];
  unmatchedIds: Array<{
    channelSku: string;
    externalId: string | null;
    productTitle: string;
  }>;
  previewRows: Array<{
    rowNumber: number;
    orderId: string;
    orderDate: string;
    channelSku: string;
    externalId: string | null;
    brandResolved: string;
    brandIsSuggested: boolean;
    categoryName: string | null;
    qty: number;
    grossSales: number;
    netSales: number;
    saleStatus: string;
    valid: boolean;
    notes: string[];
  }>;
}

export function runMarketplaceSalesImport(params: {
  rawRows: unknown[][];
  headerRow: number;
  skipDescriptionRows: number;
  columnMapping: Record<string, string>;
  channel: Channel;
  brands: Brand[];
  categories: Category[];
  products: Product[];
  listings: ChannelListing[];
}): ImporterDryRunResult {
  const {
    rawRows,
    headerRow,
    skipDescriptionRows,
    columnMapping,
    channel,
    brands,
    products,
    listings,
  } = params;

  const headers = extractHeaders(rawRows, headerRow);
  const colIndex = (targetKey: string): number => {
    const mapped = columnMapping[targetKey];
    if (!mapped) return -1;
    return headers.indexOf(mapped);
  };

  const dataStartIndex = headerRow - 1 + 1 + skipDescriptionRows;
  const warnings: ImportWarning[] = [];
  const ordersToUpsert: SalesOrder[] = [];
  const suggestedBrandSet = new Set<string>();
  const detectedCategorySet = new Set<string>();
  const unmatchedMap = new Map<
    string,
    { channelSku: string; externalId: string | null; productTitle: string }
  >();
  const previewRows: ImporterDryRunResult['previewRows'] = [];

  let currentSectionCategory: string | null = null;
  let rowsRead = 0;
  let rowsOk = 0;
  let rowsRejected = 0;

  for (let i = dataStartIndex; i < rawRows.length; i++) {
    const row = rawRows[i] || [];
    const rowNumber = i + 1;
    const isEmpty = row.every((c) => String(c ?? '').trim() === '');
    if (isEmpty) continue;

    // Detect category section-header rows automatically
    const sectionTitle = isSectionHeaderRow(row);
    if (sectionTitle) {
      currentSectionCategory = sectionTitle;
      detectedCategorySet.add(sectionTitle);
      warnings.push({
        row: rowNumber,
        code: 'SECTION_CATEGORY',
        message: `Detected category section header "${sectionTitle}"`,
        rawValue: sectionTitle,
      });
      continue;
    }

    rowsRead++;
    const rowNotes: string[] = [];

    const getCell = (field: string) => {
      const idx = colIndex(field);
      return idx >= 0 ? row[idx] : undefined;
    };

    const rawDate = getCell('orderDate');
    const parsedDate = parseSpreadsheetDate(rawDate);
    const statusCell = cleanCellString(getCell('saleStatus'));
    const orderIdCell = cleanSkuOrBarcode(getCell('orderId'));
    const skuCell = cleanSkuOrBarcode(getCell('channelSku'));
    const extIdCell = cleanSkuOrBarcode(getCell('externalId'));
    const titleCell = cleanCellString(getCell('productTitle'));
    const brandCell = cleanCellString(getCell('brandName'));
    const categoryCell = cleanCellString(getCell('categoryName'));
    const barcodeCell = cleanSkuOrBarcode(getCell('barcode'));
    const qtyCell = cleanNumber(getCell('qty'));
    const grossCell = cleanNumber(getCell('grossSales'));
    const commCell = cleanNumber(getCell('commissionFee'));
    const fulfCell = cleanNumber(getCell('fulfilmentFee'));
    const otherCell = cleanNumber(getCell('otherFees'));
    const netCell = cleanNumber(getCell('netSales'));
    const promoCell = cleanCellString(getCell('promoName'));
    const stockCell = cleanNumber(getCell('stockOnHand'));

    // Track #N/A values across mapped columns
    const naChecks: Array<[string, boolean]> = [
      ['Sale Status', statusCell.isNa],
      ['Order ID', orderIdCell.isNa],
      ['Channel SKU', skuCell.isNa],
      ['Channel ID', extIdCell.isNa],
      ['Brand', brandCell.isNa],
      ['Barcode', barcodeCell.isNa],
      ['Qty', qtyCell.isNa],
      ['Gross Sales', grossCell.isNa],
      ['Commission Fee', commCell.isNa],
    ];
    for (const [colLabel, isNa] of naChecks) {
      if (isNa) {
        warnings.push({
          row: rowNumber,
          column: colLabel,
          code: 'NA_VALUE',
          message: `Converted #N/A in "${colLabel}" to null`,
        });
        rowNotes.push(`#N/A in ${colLabel} -> null`);
      }
    }

    // Flag negative stock if present
    if (stockCell.value !== null && stockCell.value < 0) {
      warnings.push({
        row: rowNumber,
        column: 'Stock Snapshot',
        code: 'NEGATIVE_STOCK',
        message: `Negative stock (${stockCell.value}) flagged for SKU ${skuCell.value ?? 'unknown'}`,
        rawValue: String(stockCell.value),
      });
      rowNotes.push(`Negative stock (${stockCell.value})`);
    }

    // Brand alias resolution & auto-suggestion
    let resolvedBrandName = 'Unassigned';
    let brandIsSuggested = false;
    if (brandCell.value) {
      const foundBrand = resolveBrandByNameOrAlias(brandCell.value, brands);
      if (foundBrand) {
        resolvedBrandName = foundBrand.name;
      } else {
        resolvedBrandName = brandCell.value;
        brandIsSuggested = true;
        suggestedBrandSet.add(brandCell.value);
        warnings.push({
          row: rowNumber,
          column: 'Brand',
          code: 'UNKNOWN_BRAND',
          message: `Unknown brand "${brandCell.value}" queued for approval/merge`,
          rawValue: brandCell.value,
        });
        rowNotes.push(`Suggested brand: ${brandCell.value}`);
      }
    }

    const effectiveCategory = categoryCell.value ?? currentSectionCategory;
    if (effectiveCategory) {
      detectedCategorySet.add(effectiveCategory);
    }

    // Validation checks
    const errorsForRow: string[] = [];
    if (!parsedDate) errorsForRow.push('Invalid or missing Order Date');
    if (!orderIdCell.value) errorsForRow.push('Missing Order ID');
    if (!skuCell.value && !extIdCell.value) errorsForRow.push('Missing Channel SKU and Channel ID');
    if (qtyCell.value === null || qtyCell.invalid) errorsForRow.push('Invalid or missing Qty');
    if (grossCell.value === null || grossCell.invalid) errorsForRow.push('Invalid or missing Gross Sales');

    if (errorsForRow.length > 0) {
      rowsRejected++;
      warnings.push({
        row: rowNumber,
        code: 'VALIDATION_ERROR',
        message: errorsForRow.join('; '),
      });
      previewRows.push({
        rowNumber,
        orderId: orderIdCell.value ?? '—',
        orderDate: parsedDate ?? 'Invalid',
        channelSku: skuCell.value ?? '—',
        externalId: extIdCell.value,
        brandResolved: resolvedBrandName,
        brandIsSuggested,
        categoryName: effectiveCategory,
        qty: qtyCell.value ?? 0,
        grossSales: grossCell.value ?? 0,
        netSales: 0,
        saleStatus: statusCell.value ?? 'Unknown',
        valid: false,
        notes: errorsForRow,
      });
      continue;
    }

    // Match listing or product stdCode
    const skuStr = skuCell.value ?? extIdCell.value ?? '';
    const listingMatch = listings.find(
      (l) =>
        l.channelId === channel.id &&
        (l.channelSku === skuStr || (extIdCell.value && l.externalId === extIdCell.value))
    );
    const productMatch =
      products.find((p) => p.stdCode === skuStr) ??
      (listingMatch ? products.find((p) => p.stdCode === listingMatch.productId) : undefined);

    if (!productMatch && !listingMatch) {
      const key = `${channel.id}:${skuStr}:${extIdCell.value ?? ''}`;
      if (!unmatchedMap.has(key)) {
        unmatchedMap.set(key, {
          channelSku: skuStr,
          externalId: extIdCell.value,
          productTitle: titleCell.value ?? `Unmapped SKU ${skuStr}`,
        });
      }
      warnings.push({
        row: rowNumber,
        column: 'Channel SKU',
        code: 'UNMATCHED_ID',
        message: `Unmatched ${channel.idFieldName || 'ID'} "${extIdCell.value || skuStr}" sent to mapping editor`,
        rawValue: extIdCell.value || skuStr,
      });
      rowNotes.push('Unmatched ID');
    }

    const fees: Record<string, number> = {
      commission: commCell.value ?? Number(((grossCell.value! * channel.commissionPct) / 100).toFixed(2)),
      fulfilment: fulfCell.value ?? (channel.feeModel.fulfilmentFeePerUnit * qtyCell.value!),
      other: otherCell.value ?? 0,
    };

    const computedNet =
      netCell.value !== null
        ? netCell.value
        : calculateNetSales(grossCell.value!, fees);

    const productId = productMatch ? productMatch.stdCode : skuStr;

    rowsOk++;
    ordersToUpsert.push({
      id: `ord-${channel.code.toLowerCase()}-${orderIdCell.value}-${productId}`,
      orderId: orderIdCell.value!,
      orderDate: parsedDate!,
      channelId: channel.id,
      productId,
      qty: Math.round(qtyCell.value!),
      grossSales: grossCell.value!,
      promoName: promoCell.value,
      fees,
      netSales: computedNet,
      saleStatus: statusCell.value ?? 'Delivered',
      fulfilmentLocationId: null,
      customerLocationId: null,
    });

    previewRows.push({
      rowNumber,
      orderId: orderIdCell.value!,
      orderDate: parsedDate!,
      channelSku: skuStr,
      externalId: extIdCell.value,
      brandResolved: resolvedBrandName,
      brandIsSuggested,
      categoryName: effectiveCategory,
      qty: Math.round(qtyCell.value!),
      grossSales: grossCell.value!,
      netSales: computedNet,
      saleStatus: statusCell.value ?? 'Delivered',
      valid: true,
      notes: rowNotes,
    });
  }

  return {
    rowsRead,
    rowsOk,
    rowsRejected,
    warnings,
    ordersToUpsert,
    suggestedBrands: Array.from(suggestedBrandSet),
    detectedCategories: Array.from(detectedCategorySet),
    unmatchedIds: Array.from(unmatchedMap.values()),
    previewRows,
  };
}

/**
 * Generates a realistic sample marketplace CSV with messy real-world quirks
 * (leading-zero SKUs, Excel serial dates, #N/A cells, brand aliases, section headers,
 * negative stock flag, and an unknown brand) so users can test the importer immediately.
 */
export function buildSampleMarketplaceCsv(): string {
  const rows = [
    ['Marketplace Sales & Settlement Export - Demo Batch', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['Order Date', 'Order Status', 'Order ID', 'Product Title', 'Channel SKU', 'TSIN', 'Brand', 'Barcode', 'Qty', 'Gross Sales', 'Commission', 'Fulfilment Fee', 'Stock On Hand'],
    ['.', 'Small Appliances', '', '', '', '', '', '', '', '', '', '', ''],
    ['46357', 'Delivered', 'ORD-99041', '1.7L Stainless Kettle', '00841-KTL', '91004421', 'KESTREL HOME', '0600987654321', '3', 'R 2,097.00', '251.64', '105.00', '42'],
    ['2026-12-02', 'Shipped', 'ORD-99042', '2-Slice Matte Toaster', '00842-TST', '91004422', 'kestrel', '0600987654322', '2', '1198.00', '#N/A', '70.00', '18'],
    ['03/12/2026', 'Delivered', 'ORD-99043', 'Ceramic Oil Heater 11-Fin', '00910-HTR', '91009911', 'Veld Appliances', '0600987654880', '1', '1899.00', '227.88', '95.00', '-2'],
    ['2026-12-03', 'Cancelled', 'ORD-99044', '45L Soft-Close Pedal Bin', '00715-BIN', '91007715', 'Karoo Living', '0600987654111', '1', '849.00', '101.88', '45.00', '25'],
    ['2026-12-04', 'Delivered', 'ORD-99045', 'Insulated Travel Flask 750ml', '00999-FLK', '91009999', 'Solstice Living', '0600112233445', '4', '1596.00', '191.52', '140.00', '12'],
  ];
  return Papa.unparse(rows);
}
