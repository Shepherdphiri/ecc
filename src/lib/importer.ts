import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import {
  Brand,
  Category,
  Channel,
  ChannelListing,
  CostHistoryRecord,
  ImportTemplate,
  ImportWarning,
  Location,
  Product,
  ReturnRecord,
  SalesOrder,
} from './types';
import { calculateNetSales } from './business-rules';

export type ImportModuleKey = 'sales' | 'soh' | 'cost' | 'returns';

export interface ParsedSheetData {
  filename: string;
  sheetNames: string[];
  selectedSheet: string;
  sheetRowsByName: Record<string, unknown[][]>;
  rawRows: unknown[][];
  detectedHeaderRow: number; // 1-indexed
  headers: string[];
  suggestedSkipDescriptionRows: number;
}

export const MARKETPLACE_SALES_FIELDS = [
  { key: 'orderDate', label: 'Order Date (Optional for Summary)', required: false },
  { key: 'saleStatus', label: 'Sale / Listing Status', required: false },
  { key: 'orderId', label: 'Order ID (Optional for Summary)', required: false },
  { key: 'productTitle', label: 'Product Title', required: false },
  { key: 'channelSku', label: 'Channel SKU / Item No.', required: true },
  { key: 'externalId', label: 'Channel ID (TSIN / ASIN / Offer)', required: false },
  { key: 'brandName', label: 'Brand Name', required: false },
  { key: 'categoryName', label: 'Category', required: false },
  { key: 'barcode', label: 'Barcode', required: false },
  { key: 'qty', label: 'Quantity / Total Units Sold', required: true },
  { key: 'grossSales', label: 'Gross / Total Sales (Inc VAT)', required: true },
  { key: 'sellingPrice', label: 'Current / Selling Price', required: false },
  { key: 'rrp', label: 'RRP', required: false },
  { key: 'leadTimeDays', label: 'Leadtime (Days)', required: false },
  { key: 'commissionFee', label: 'Commission Fee', required: false },
  { key: 'fulfilmentFee', label: 'Fulfilment / Courier Fee', required: false },
  { key: 'otherFees', label: 'Other Fees', required: false },
  { key: 'netSales', label: 'Net Sales', required: false },
  { key: 'promoName', label: 'Promotion Name', required: false },
  { key: 'stockOnHand', label: 'Warehouse SOH (Optional)', required: false },
] as const;

export const SOH_FIELDS = [
  { key: 'sku', label: 'SKU / Item No.', required: true },
  { key: 'stockOnHand', label: 'Stock On Hand / In Stock', required: true },
  { key: 'description', label: 'Description / Title', required: false },
  { key: 'barcode', label: 'Barcode / EAN / GTIN', required: false },
  { key: 'listPrice', label: 'List Price / RRP', required: false },
  { key: 'costPrice', label: 'Unit Cost (Optional)', required: false },
  { key: 'warehouse', label: 'Warehouse (Optional)', required: false },
  { key: 'location', label: 'Location / DC (Optional)', required: false },
] as const;

export const COST_FIELDS = [
  { key: 'sku', label: 'SKU / Item No.', required: true },
  { key: 'cost', label: 'Cost / Price', required: true },
  { key: 'effectiveDate', label: 'Effective Date (Optional)', required: false },
] as const;

export const RETURNS_FIELDS = [
  { key: 'sku', label: 'SKU / Item No.', required: true },
  { key: 'qty', label: 'Quantity Returned', required: true },
  { key: 'reason', label: 'Return Reason', required: false },
  { key: 'value', label: 'Value / Amount', required: false },
  { key: 'marketplace', label: 'Marketplace / Channel', required: false },
  { key: 'date', label: 'Return Date (Optional)', required: false },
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
 * Converts Excel serial date (1900 date system), ISO string, DD/MM/YYYY, or DD.MM.YYYY to YYYY-MM-DD.
 */
export function parseSpreadsheetDate(val: unknown): string | null {
  if (val === null || val === undefined) return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }

  if (typeof val === 'number' && val > 20000 && val < 90000) {
    const utcMillis = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMillis);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

  const str = String(val).trim();
  if (!str || NA_LITERALS.has(str.toUpperCase())) return null;

  if (/^\d{5}(\.\d+)?$/.test(str)) {
    return parseSpreadsheetDate(Number(str));
  }

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY (South African format)
  const zaMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (zaMatch) {
    const [, d, m, y] = zaMatch;
    const mNum = Number(m);
    const dNum = Number(d);
    if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  const fallback = new Date(str);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Extracts an embedded date (YYYY-MM-DD, DD.MM.YYYY, DD-MM-YYYY) from a filename if present.
 */
export function extractDateFromFilename(filename: string): string | null {
  const iso = filename.match(/(\d{4})[.\-_](\d{2})[.\-_](\d{2})/);
  if (iso) {
    const [, y, m, d] = iso;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  const za = filename.match(/(\d{2})[.\-_](\d{2})[.\-_](\d{4})/);
  if (za) {
    const [, d, m, y] = za;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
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
  'bar code',
  'item',
  'description',
  'in stock',
  'stock',
  'soh',
  'list price',
  'price',
  'cost',
  'rrp',
  'warehouse',
  'location',
  'reason',
  'return',
  'rrn',
  'marketplace',
  'channel',
  'code',
  'effective',
  'value',
  'amount',
];

export function detectHeaderRow(rawRows: unknown[][]): {
  headerRow: number;
  skipDescriptionRows: number;
  score: number;
} {
  let bestIndex = 0;
  let bestScore = -1;

  const limit = Math.min(rawRows.length, 20);
  for (let i = 0; i < limit; i++) {
    const row = rawRows[i] || [];
    const nonEmpty = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmpty.length < 2) continue;

    let score = nonEmpty.length * 0.5;
    for (const cell of nonEmpty) {
      const lower = cell.toLowerCase();
      if (HEADER_KEYWORDS.some((kw) => lower.includes(kw))) {
        score += 3;
      }
      // Penalize rows that look purely numeric (data rows rather than headers)
      if (/^\d+(\.\d+)?$/.test(lower)) {
        score -= 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  let skipDescriptionRows = 0;
  const nextRow = rawRows[bestIndex + 1];
  if (nextRow) {
    const nextTexts = nextRow.map((c) => String(c ?? '').trim()).filter(Boolean);
    const noteSignals = nextTexts.filter(
      (t) =>
        t.length > 35 ||
        /^(note|description|e\.g\.|required|optional|format|do not|takealot|seller|universal|current status|number of|ratio between|value of|total number|suggested retail|price the|leadtime days|% difference)/i.test(t)
    );
    if (noteSignals.length >= 2) {
      skipDescriptionRows = 1;
    }
  }

  return {
    headerRow: bestIndex + 1,
    skipDescriptionRows,
    score: bestScore,
  };
}

export function extractHeaders(rawRows: unknown[][], headerRow: number): string[] {
  const row = rawRows[headerRow - 1] || [];
  return row.map((cell, idx) => {
    const s = String(cell ?? '').trim();
    return s || `Column ${idx + 1}`;
  });
}

function matchHeadersByRules(
  headers: string[],
  rules: Record<string, RegExp[]>
): Record<string, string> {
  const result: Record<string, string> = {};
  const usedHeaders = new Set<string>();
  for (const [target, patterns] of Object.entries(rules)) {
    for (const pattern of patterns) {
      const found = headers.find((h) => !usedHeaders.has(h) && pattern.test(h));
      if (found) {
        result[target] = found;
        usedHeaders.add(found);
        break;
      }
    }
  }
  return result;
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

  return matchHeadersByRules(headers, {
    channelSku: [
      /channel\s*sku/i,
      /offer\s*sku/i,
      /std\s*code/i,
      /^sku$/i,
      /item\s*no\.?/i,
      /item\s*code/i,
      /product\s*code/i,
      /part\s*no\.?/i,
      /^code$/i,
    ],
    productTitle: [
      /product\s*title/i,
      /item\s*desc/i,
      /description/i,
      /product\s*name/i,
      /^product$/i,
      /item\s*name/i,
      /^title$/i,
    ],
    orderDate: [/order\s*date/i, /^date$/i, /sale\s*date/i, /transaction\s*date/i],
    saleStatus: [/sale\s*status/i, /^status$/i, /order\s*status/i],
    orderId: [/order\s*id/i, /order\s*#/i, /order\s*number/i, /invoice/i, /reference/i],
    externalId: [/^tsin$/i, /tsin/i, /asin/i, /fsn/i, /channel\s*id/i, /external\s*id/i, /offer\s*id/i],
    brandName: [/^brand$/i, /brand\s*name/i, /manufacturer/i],
    categoryName: [/category/i, /department/i, /group/i],
    barcode: [/takealot\s*barcode/i, /bar\s*code/i, /barcode/i, /ean/i, /gtin/i, /upc/i],
    qty: [/total\s*units\s*sold/i, /^qty$/i, /quantity/i, /units\s*sold/i, /^units$/i],
    grossSales: [/total\s*sales/i, /gross\s*sales/i, /gross/i, /revenue/i, /sales\s*\(?rand\)?/i, /sales\s*value/i, /^total$/i, /^amount$/i],
    sellingPrice: [/current\s*price/i, /selling\s*price/i, /^price$/i],
    rrp: [/\brrp\b/i, /suggested\s*retail/i],
    leadTimeDays: [/lead\s*time/i, /leadtime/i],
    commissionFee: [/commission/i, /referral\s*fee/i],
    fulfilmentFee: [/fulfilment/i, /fulfillment/i, /courier/i, /shipping\s*fee/i],
    otherFees: [/other\s*fee/i, /admin\s*fee/i],
    netSales: [/net\s*sales/i, /payout/i, /^net$/i],
    promoName: [/promo/i, /campaign/i],
    stockOnHand: [/soh\s*my\s*warehouse/i, /my\s*warehouse/i, /total\s*in\s*stock/i, /in\s*stock/i, /stock\s*on\s*hand/i, /on\s*hand/i, /\bsoh\b/i, /^stock$/i],
  });
}

export function autoGuessSohMapping(headers: string[]): Record<string, string> {
  return matchHeadersByRules(headers, {
    sku: [
      /^sku$/i,
      /std\s*code/i,
      /item\s*no\.?/i,
      /item\s*number/i,
      /item\s*code/i,
      /product\s*code/i,
      /part\s*no\.?/i,
      /stock\s*code/i,
      /article/i,
      /material/i,
      /^code$/i,
      /^item$/i,
    ],
    stockOnHand: [
      /stock\s*on\s*hand/i,
      /\bin\s*stock\b/i,
      /\bsoh\b/i,
      /on\s*hand/i,
      /available\s*stock/i,
      /stock\s*qty/i,
      /^available$/i,
      /^avail$/i,
      /^stock$/i,
      /qty/i,
      /quantity/i,
      /units/i,
      /balance/i,
      /inventory/i,
    ],
    description: [
      /item\s*desc/i,
      /description/i,
      /product\s*name/i,
      /product\s*title/i,
      /item\s*name/i,
      /^title$/i,
      /^name$/i,
      /^product$/i,
    ],
    barcode: [/bar\s*code/i, /ean/i, /gtin/i, /upc/i],
    listPrice: [
      /list\s*price/i,
      /selling\s*price/i,
      /retail\s*price/i,
      /\brrp\b/i,
      /unit\s*price/i,
      /^price$/i,
    ],
    costPrice: [/unit\s*cost/i, /cost\s*price/i, /landed\s*cost/i, /^cost$/i],
    warehouse: [/warehouse/i, /\bwh\b/i, /branch/i, /depot/i],
    location: [/location/i, /\bdc\b/i, /hub/i, /bin/i, /store/i],
  });
}

export function autoGuessCostMapping(headers: string[]): Record<string, string> {
  return matchHeadersByRules(headers, {
    sku: [
      /^sku$/i,
      /std\s*code/i,
      /item\s*no\.?/i,
      /item\s*code/i,
      /product\s*code/i,
      /part\s*no\.?/i,
      /^code$/i,
    ],
    cost: [/unit\s*cost/i, /landed\s*cost/i, /cost\s*price/i, /cost/i, /list\s*price/i, /price/i, /amount/i],
    effectiveDate: [/effective/i, /valid\s*from/i, /date/i],
  });
}

export function autoGuessReturnsMapping(headers: string[]): Record<string, string> {
  return matchHeadersByRules(headers, {
    sku: [
      /^sku$/i,
      /std\s*code/i,
      /item\s*no\.?/i,
      /item\s*code/i,
      /product\s*code/i,
      /^code$/i,
    ],
    qty: [/qty/i, /quantity/i, /units/i, /returned/i],
    reason: [/reason/i, /comment/i, /note/i, /issue/i],
    value: [/value/i, /amount/i, /credit/i, /refund/i, /total/i],
    marketplace: [/marketplace/i, /channel/i, /store/i, /platform/i],
    date: [/return\s*date/i, /request\s*date/i, /date/i],
  });
}

export function autoGuessModuleMapping(
  module: ImportModuleKey,
  headers: string[],
  existingTemplate?: ImportTemplate | null
): Record<string, string> {
  switch (module) {
    case 'soh':
      return autoGuessSohMapping(headers);
    case 'cost':
      return autoGuessCostMapping(headers);
    case 'returns':
      return autoGuessReturnsMapping(headers);
    case 'sales':
      return autoGuessMapping(headers, existingTemplate);
  }
}

/**
 * Infers which import module a spreadsheet belongs to based on filename and detected headers.
 */
export function detectImportModule(
  headers: string[],
  filename = ''
): { module: ImportModuleKey; confidence: 'high' | 'medium' } {
  const fn = filename.toLowerCase();
  const joined = headers.map((h) => h.toLowerCase()).join(' | ');

  if (/\breturn|\brrn\b|credit\s*note|rma/.test(fn) || (/reason/.test(joined) && /return|rrn/.test(joined))) {
    return { module: 'returns', confidence: 'high' };
  }
  if (/cost\s*hist|landed\s*cost|supplier\s*cost/.test(fn) || (/cost/.test(joined) && !/in\s*stock|on\s*hand|soh|gross\s*sales|units\s*sold|total\s*sales/.test(joined))) {
    return { module: 'cost', confidence: 'high' };
  }
  if (
    /sales|orders|settlement|takealot|amazon|makro|leroy/.test(fn) ||
    /total\s*units\s*sold|total\s*sales|units\s*sold|gross\s*sales/.test(joined) ||
    (/order/.test(joined) && /gross|sales|qty|units/.test(joined))
  ) {
    return { module: 'sales', confidence: 'high' };
  }
  if (/\bsoh\b|stock\s*on\s*hand|inventory/.test(fn) || /in\s*stock|stock\s*on\s*hand|\bsoh\b|on\s*hand/.test(joined)) {
    return { module: 'soh', confidence: 'high' };
  }

  // Fallback heuristic by header scores
  const sohMatch = autoGuessSohMapping(headers);
  const salesMatch = autoGuessMapping(headers);
  if (sohMatch.sku && sohMatch.stockOnHand && !salesMatch.orderDate) {
    return { module: 'soh', confidence: 'medium' };
  }
  if (salesMatch.channelSku && salesMatch.orderDate && salesMatch.grossSales) {
    return { module: 'sales', confidence: 'medium' };
  }
  const costMatch = autoGuessCostMapping(headers);
  if (costMatch.sku && costMatch.cost) {
    return { module: 'cost', confidence: 'medium' };
  }
  return { module: 'soh', confidence: 'medium' };
}

export function selectSheetFromParsed(
  parsed: ParsedSheetData,
  sheetName: string
): ParsedSheetData {
  const rawRows = parsed.sheetRowsByName[sheetName] ?? parsed.rawRows;
  const detected = detectHeaderRow(rawRows);
  return {
    ...parsed,
    selectedSheet: sheetName,
    rawRows,
    detectedHeaderRow: detected.headerRow,
    headers: extractHeaders(rawRows, detected.headerRow),
    suggestedSkipDescriptionRows: detected.skipDescriptionRows,
  };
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
      sheetRowsByName: { CSV: rawRows },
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

  const sheetRowsByName: Record<string, unknown[][]> = {};
  let bestSheet = workbook.SheetNames[0];
  let bestSheetTotalScore = -Infinity;
  let bestDetected = { headerRow: 1, skipDescriptionRows: 0, score: -1 };

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    sheetRowsByName[sheetName] = rows;

    const detected = detectHeaderRow(rows);
    const populatedRows = rows.filter((r) =>
      r.some((c) => String(c ?? '').trim() !== '')
    ).length;
    const sheetScore = detected.score + Math.min(populatedRows, 50) * 0.25;

    if (populatedRows >= 2 && sheetScore > bestSheetTotalScore) {
      bestSheetTotalScore = sheetScore;
      bestSheet = sheetName;
      bestDetected = detected;
    }
  }

  const selectedRows = sheetRowsByName[bestSheet] ?? [];
  return {
    filename: file.name,
    sheetNames: workbook.SheetNames,
    selectedSheet: bestSheet,
    sheetRowsByName,
    rawRows: selectedRows,
    detectedHeaderRow: bestDetected.headerRow,
    headers: extractHeaders(selectedRows, bestDetected.headerRow),
    suggestedSkipDescriptionRows: bestDetected.skipDescriptionRows,
  };
}

export function isSectionHeaderRow(cells: unknown[]): string | null {
  const nonEmpty = cells
    .map((c) => String(c ?? '').trim())
    .filter((s) => s !== '');
  if (nonEmpty.length === 0) return null;

  if (nonEmpty[0] === '.' && nonEmpty.length >= 2) {
    return nonEmpty[1];
  }
  if (/^\.\s+.+/.test(nonEmpty[0]) && nonEmpty.length <= 2) {
    return nonEmpty[0].replace(/^\.\s+/, '').trim();
  }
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
  productsToUpsert: Product[];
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
  locations?: Location[];
  filename?: string;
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
    locations = [],
    filename,
  } = params;

  const headers = extractHeaders(rawRows, headerRow);
  const colIndex = (targetKey: string): number => {
    const mapped = columnMapping[targetKey];
    if (!mapped) return -1;
    return headers.indexOf(mapped);
  };

  const hasOrderDateCol = colIndex('orderDate') >= 0;
  const hasOrderIdCol = colIndex('orderId') >= 0;
  const isSummaryReport = !hasOrderDateCol;
  const fallbackReportDate =
    (filename ? extractDateFromFilename(filename) : null) ?? new Date().toISOString().slice(0, 10);

  // Dynamically discover regional/DC "In Stock <DC>" and "Units Sold <DC>" columns without hardcoding DC names
  const dcStockCols: Array<{ dcCode: string; colIdx: number }> = [];
  const dcUnitsCols: Array<{ dcCode: string; colIdx: number }> = [];
  let ownWarehouseSohIdx = -1;

  headers.forEach((hdr, idx) => {
    const trimmed = hdr.trim();
    if (/soh\s*my\s*warehouse|my\s*warehouse|warehouse\s*soh/i.test(trimmed)) {
      ownWarehouseSohIdx = idx;
      return;
    }
    const stockMatch = trimmed.match(/^in\s*stock\s+([a-z0-9_-]{2,15})$/i);
    if (stockMatch) {
      const code = stockMatch[1].toUpperCase();
      if (code !== 'DAYS' && code !== 'TOTAL' && code !== 'AT') {
        dcStockCols.push({ dcCode: code, colIdx: idx });
      }
      return;
    }
    const unitsMatch = trimmed.match(/^units\s*sold\s+([a-z0-9_-]{2,15})$/i);
    if (unitsMatch) {
      dcUnitsCols.push({ dcCode: unitsMatch[1].toUpperCase(), colIdx: idx });
    }
  });

  const dataStartIndex = headerRow - 1 + 1 + skipDescriptionRows;
  const warnings: ImportWarning[] = [];
  const ordersToUpsert: SalesOrder[] = [];
  const productsToUpsertMap = new Map<string, Product>();
  const listingsToUpsertMap = new Map<string, ChannelListing>();
  const stockPatchesRaw: Array<{ productId: string; locKey: string; isWh: boolean; onHand: number }> = [];
  const dcSalesTotals = new Map<string, number>();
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
    const parsedDate = hasOrderDateCol ? parseSpreadsheetDate(rawDate) : fallbackReportDate;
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
    const sellingPriceCell = cleanNumber(getCell('sellingPrice'));
    const rrpCell = cleanNumber(getCell('rrp'));
    const leadTimeCell = cleanNumber(getCell('leadTimeDays'));
    const commCell = cleanNumber(getCell('commissionFee'));
    const fulfCell = cleanNumber(getCell('fulfilmentFee'));
    const otherCell = cleanNumber(getCell('otherFees'));
    const netCell = cleanNumber(getCell('netSales'));
    const promoCell = cleanCellString(getCell('promoName'));
    const stockCell = cleanNumber(getCell('stockOnHand'));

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

    const skuStr = skuCell.value ?? extIdCell.value ?? '';
    const effectiveOrderId =
      orderIdCell.value ??
      (!hasOrderIdCol && skuStr ? `AUTO-R${rowNumber}-${skuStr}` : null);

    const effectiveQty =
      qtyCell.value !== null ? qtyCell.value : isSummaryReport ? 0 : null;
    const effectiveGross =
      grossCell.value !== null
        ? grossCell.value
        : isSummaryReport
        ? effectiveQty && sellingPriceCell.value
          ? Number((effectiveQty * sellingPriceCell.value).toFixed(2))
          : 0
        : null;

    const errorsForRow: string[] = [];
    if (hasOrderDateCol && !parsedDate) errorsForRow.push('Invalid or missing Order Date');
    if (hasOrderIdCol && !effectiveOrderId) errorsForRow.push('Missing Order ID');
    if (!skuCell.value && !extIdCell.value) errorsForRow.push('Missing Channel SKU and Channel ID');
    if (effectiveQty === null || qtyCell.invalid) errorsForRow.push('Invalid or missing Qty');
    if (effectiveGross === null || grossCell.invalid) errorsForRow.push('Invalid or missing Gross Sales');

    if (errorsForRow.length > 0) {
      rowsRejected++;
      warnings.push({
        row: rowNumber,
        code: 'VALIDATION_ERROR',
        message: errorsForRow.join('; '),
      });
      previewRows.push({
        rowNumber,
        orderId: effectiveOrderId ?? '—',
        orderDate: parsedDate ?? 'Invalid',
        channelSku: skuCell.value ?? '—',
        externalId: extIdCell.value,
        brandResolved: resolvedBrandName,
        brandIsSuggested,
        categoryName: effectiveCategory,
        qty: effectiveQty ?? 0,
        grossSales: effectiveGross ?? 0,
        netSales: 0,
        saleStatus: statusCell.value ?? 'Unknown',
        valid: false,
        notes: errorsForRow,
      });
      continue;
    }

    const listingMatch = listings.find(
      (l) =>
        l.channelId === channel.id &&
        (l.channelSku === skuStr || (extIdCell.value && l.externalId === extIdCell.value))
    );
    const productMatch =
      products.find((p) => p.stdCode === skuStr) ??
      (listingMatch ? products.find((p) => p.stdCode === listingMatch.productId) : undefined);

    if (!isSummaryReport && !productMatch && !listingMatch) {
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

    const qtyNum = Math.round(effectiveQty!);
    const grossNum = effectiveGross!;
    const fees: Record<string, number> = {
      commission: commCell.value ?? Number(((grossNum * channel.commissionPct) / 100).toFixed(2)),
      fulfilment: fulfCell.value ?? (channel.feeModel.fulfilmentFeePerUnit * qtyNum),
      other: otherCell.value ?? 0,
    };

    const computedNet =
      netCell.value !== null
        ? netCell.value
        : calculateNetSales(grossNum, fees);

    const productId = productMatch ? productMatch.stdCode : skuStr;

    const unitSellingPrice =
      sellingPriceCell.value !== null && sellingPriceCell.value > 0
        ? Number(sellingPriceCell.value.toFixed(2))
        : qtyNum > 0
        ? Number((grossNum / qtyNum).toFixed(2))
        : rrpCell.value ?? 0;
    const rrpValue =
      rrpCell.value !== null && rrpCell.value > 0 ? Number(rrpCell.value.toFixed(2)) : unitSellingPrice;

    if (skuStr && !productsToUpsertMap.has(skuStr)) {
      productsToUpsertMap.set(skuStr, {
        stdCode: skuStr,
        title: titleCell.value ?? productMatch?.title ?? skuStr,
        brandId: productMatch?.brandId ?? '',
        categoryId: productMatch?.categoryId ?? '',
        status: statusCell.value ?? productMatch?.status ?? 'Active',
        cost: productMatch?.cost ?? 0,
        rrpIncVat: rrpValue || productMatch?.rrpIncVat || 0,
        packSize: productMatch?.packSize ?? 1,
        barcode: barcodeCell.value ?? productMatch?.barcode ?? null,
        attributes: productMatch?.attributes ?? {},
      });
    }

    // Upsert ChannelListing when channel ID, selling price, or listing status is present
    if (extIdCell.value || sellingPriceCell.value !== null || isSummaryReport) {
      listingsToUpsertMap.set(`${channel.id}::${productId}`, {
        id: listingMatch?.id ?? `lst-${channel.code.toLowerCase()}-${productId}`,
        productId,
        channelId: channel.id,
        channelSku: skuStr,
        externalId: extIdCell.value ?? listingMatch?.externalId ?? null,
        status: statusCell.value ?? listingMatch?.status ?? 'Active',
        sellingPrice: unitSellingPrice || listingMatch?.sellingPrice || 0,
        rrp: rrpCell.value ?? listingMatch?.rrp ?? null,
        leadTimeDays:
          leadTimeCell.value !== null && leadTimeCell.value >= 0
            ? Math.round(leadTimeCell.value)
            : listingMatch?.leadTimeDays ?? 5,
        listingQuality: listingMatch?.listingQuality ?? null,
        disabledReason: null,
      });
    }

    // Extract regional DC stock and Own Warehouse SOH when present in summary report
    dcStockCols.forEach(({ dcCode, colIdx }) => {
      const dcStock = cleanNumber(row[colIdx]);
      if (dcStock.value !== null && !dcStock.invalid) {
        stockPatchesRaw.push({
          productId,
          locKey: dcCode,
          isWh: false,
          onHand: Math.round(dcStock.value),
        });
      }
    });
    dcUnitsCols.forEach(({ dcCode, colIdx }) => {
      const dcUnits = cleanNumber(row[colIdx]);
      if (dcUnits.value !== null && dcUnits.value > 0) {
        dcSalesTotals.set(dcCode, (dcSalesTotals.get(dcCode) ?? 0) + dcUnits.value);
      }
    });
    if (ownWarehouseSohIdx >= 0) {
      const whStock = cleanNumber(row[ownWarehouseSohIdx]);
      if (whStock.value !== null && !whStock.invalid) {
        stockPatchesRaw.push({
          productId,
          locKey: 'MAIN-WH',
          isWh: true,
          onHand: Math.round(whStock.value),
        });
      }
    }

    rowsOk++;

    // For summary reports, emit SalesOrder records when units or revenue > 0 (keeps 0-sales items in catalog/stock without polluting sales transactions)
    if (!isSummaryReport || qtyNum > 0 || grossNum > 0) {
      ordersToUpsert.push({
        id: `ord-${channel.code.toLowerCase()}-${effectiveOrderId}-${productId}`,
        orderId: effectiveOrderId!,
        orderDate: parsedDate!,
        channelId: channel.id,
        productId,
        qty: qtyNum,
        grossSales: grossNum,
        promoName: promoCell.value,
        fees,
        netSales: computedNet,
        saleStatus: isSummaryReport ? 'Delivered' : statusCell.value ?? 'Delivered',
        fulfilmentLocationId: null,
        customerLocationId: null,
      });
    }

    previewRows.push({
      rowNumber,
      orderId: effectiveOrderId!,
      orderDate: parsedDate!,
      channelSku: skuStr,
      externalId: extIdCell.value,
      brandResolved: resolvedBrandName,
      brandIsSuggested,
      categoryName: effectiveCategory,
      qty: qtyNum,
      grossSales: grossNum,
      netSales: computedNet,
      saleStatus: statusCell.value ?? 'Delivered',
      valid: true,
      notes: rowNotes,
    });
  }

  // Build dynamic Location objects & stock snapshot patches for any discovered DCs / Warehouse SOH
  const locationsToCreateMap = new Map<string, Location>();
  const resolvedLocId = new Map<string, string>();
  const defaultWh = locations.find((l) => l.active && l.type === 'own-warehouse');
  const totalDcSales = Array.from(dcSalesTotals.values()).reduce((a, b) => a + b, 0);

  if (ownWarehouseSohIdx >= 0) {
    if (defaultWh) {
      resolvedLocId.set('WH:MAIN-WH', defaultWh.id);
    } else {
      const whLoc: Location = {
        id: 'loc-main-wh',
        code: 'MAIN-WH',
        name: 'My Warehouse',
        type: 'own-warehouse',
        parentChannelId: null,
        demandSharePct: 0,
        active: true,
      };
      locationsToCreateMap.set(whLoc.id, whLoc);
      resolvedLocId.set('WH:MAIN-WH', whLoc.id);
    }
  }

  dcStockCols.forEach(({ dcCode }) => {
    const existingDc = locations.find(
      (l) =>
        l.type !== 'own-warehouse' &&
        l.code.toUpperCase() === dcCode &&
        (l.parentChannelId === channel.id || l.parentChannelId === null)
    );
    if (existingDc) {
      resolvedLocId.set(`DC:${dcCode}`, existingDc.id);
    } else {
      const dcUnits = dcSalesTotals.get(dcCode) ?? 0;
      const demandSharePct =
        totalDcSales > 0
          ? Math.round((dcUnits / totalDcSales) * 100)
          : Math.round(100 / Math.max(1, dcStockCols.length));
      const dcLoc: Location = {
        id: `loc-${channel.code.toLowerCase()}-${dcCode.toLowerCase()}`,
        code: dcCode,
        name: `${channel.name} ${dcCode}`,
        type: 'channel-DC',
        parentChannelId: channel.id,
        demandSharePct,
        active: true,
      };
      locationsToCreateMap.set(dcLoc.id, dcLoc);
      resolvedLocId.set(`DC:${dcCode}`, dcLoc.id);
    }
  });

  const stockSnapshotsToUpsert = stockPatchesRaw
    .map((p) => {
      const locId = resolvedLocId.get(p.isWh ? `WH:${p.locKey}` : `DC:${p.locKey}`);
      if (!locId) return null;
      return {
        productId: p.productId,
        locationId: locId,
        onHand: p.onHand,
        snapshotDate: fallbackReportDate,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    rowsRead,
    rowsOk,
    rowsRejected,
    warnings,
    ordersToUpsert,
    productsToUpsert: Array.from(productsToUpsertMap.values()),
    listingsToUpsert: Array.from(listingsToUpsertMap.values()),
    locationsToCreate: Array.from(locationsToCreateMap.values()),
    stockSnapshotsToUpsert,
    suggestedBrands: Array.from(suggestedBrandSet),
    detectedCategories: Array.from(detectedCategorySet),
    unmatchedIds: Array.from(unmatchedMap.values()),
    previewRows,
  };
}

/**
 * Generates header-only CSV templates (0 data rows) so users know expected column names
 * without injecting any sample/mock business records.
 */
export function buildBlankCsvTemplate(
  module: ImportModuleKey
): string {
  switch (module) {
    case 'sales':
      return Papa.unparse([
        ['Order Date', 'Order Status', 'Order ID', 'Product Title', 'Channel SKU', 'Channel ID', 'Brand', 'Category', 'Barcode', 'Qty', 'Gross Sales', 'Commission', 'Fulfilment Fee'],
      ]);
    case 'soh':
      return Papa.unparse([
        ['Item No.', 'Item Description', 'Bar Code', 'In Stock', 'List Price', 'Warehouse', 'Location'],
      ]);
    case 'cost':
      return Papa.unparse([
        ['SKU', 'Cost', 'Effective Date'],
      ]);
    case 'returns':
      return Papa.unparse([
        ['SKU', 'Reason', 'Quantity', 'Value', 'Marketplace', 'Date'],
      ]);
  }
}

export interface ImportErrorRow extends Record<string, unknown> {
  rowNumber: number;
  sku: string;
  field: string;
  reason: string;
}

export interface SohImportResult {
  rowsRead: number;
  rowsOk: number;
  rowsRejected: number;
  detectedMapping: Record<string, string>;
  snapshotDate?: string;
  productsToUpsert: Product[];
  locationsToCreate: Location[];
  snapshotPatches: Array<{
    productId: string;
    locationId: string;
    onHand: number;
    description: string;
  }>;
  errorRows: ImportErrorRow[];
  previewRows: Array<{
    rowNumber: number;
    sku: string;
    description: string;
    barcode: string | null;
    listPrice: number | null;
    warehouse: string;
    location: string;
    stockOnHand: number;
    valid: boolean;
    reason: string;
  }>;
}

export function runSohImport(params: {
  rawRows: unknown[][];
  headerRow: number;
  skipDescriptionRows: number;
  columnMapping?: Record<string, string>;
  filename?: string;
  products: Product[];
  locations: Location[];
}): SohImportResult {
  const { rawRows, headerRow, skipDescriptionRows, columnMapping, filename, products, locations } = params;
  const headers = extractHeaders(rawRows, headerRow);
  const effectiveMapping =
    columnMapping && Object.values(columnMapping).some(Boolean)
      ? columnMapping
      : autoGuessSohMapping(headers);

  const colIdx = (key: string) => {
    const mapped = effectiveMapping[key];
    return mapped ? headers.indexOf(mapped) : -1;
  };

  const skuIdx = colIdx('sku');
  const descIdx = colIdx('description');
  const qtyIdx = colIdx('stockOnHand');
  const barcodeIdx = colIdx('barcode');
  const priceIdx = colIdx('listPrice');
  const costIdx = colIdx('costPrice');
  const whIdx = colIdx('warehouse');
  const locIdx = colIdx('location');

  const defaultOwnWh =
    locations.find((l) => l.active && l.type === 'own-warehouse') ?? null;
  const fallbackWhCode = defaultOwnWh?.code ?? 'MAIN-WH';
  const snapshotDate = filename ? extractDateFromFilename(filename) ?? undefined : undefined;

  const existingProductMap = new Map(products.map((p) => [p.stdCode, p]));
  const productsToUpsertMap = new Map<string, Product>();
  const newLocationsMap = new Map<string, Location>();
  const dataStartIndex = headerRow - 1 + 1 + skipDescriptionRows;

  let rowsRead = 0;
  let rowsOk = 0;
  let rowsRejected = 0;
  const snapshotPatches: SohImportResult['snapshotPatches'] = [];
  const errorRows: ImportErrorRow[] = [];
  const previewRows: SohImportResult['previewRows'] = [];

  for (let i = dataStartIndex; i < rawRows.length; i++) {
    const row = rawRows[i] || [];
    if (row.every((c) => String(c ?? '').trim() === '')) continue;
    rowsRead++;
    const rowNumber = i + 1;

    const sku = cleanSkuOrBarcode(skuIdx >= 0 ? row[skuIdx] : undefined).value ?? '';
    const desc = cleanCellString(descIdx >= 0 ? row[descIdx] : undefined).value ?? '';
    const soh = cleanNumber(qtyIdx >= 0 ? row[qtyIdx] : undefined);
    const barcode = cleanSkuOrBarcode(barcodeIdx >= 0 ? row[barcodeIdx] : undefined).value;
    const listPrice = cleanNumber(priceIdx >= 0 ? row[priceIdx] : undefined);
    const costPrice = cleanNumber(costIdx >= 0 ? row[costIdx] : undefined);
    const wh = cleanCellString(whIdx >= 0 ? row[whIdx] : undefined).value ?? fallbackWhCode;
    const loc = cleanCellString(locIdx >= 0 ? row[locIdx] : undefined).value ?? wh;

    const reasons: string[] = [];
    if (!sku) reasons.push(skuIdx < 0 ? 'SKU / Item No. column not detected' : 'Missing SKU');
    if (soh.value === null || soh.invalid) {
      reasons.push(qtyIdx < 0 ? 'Stock On Hand / In Stock column not detected' : 'Invalid Stock On Hand quantity');
    }

    if (reasons.length > 0) {
      rowsRejected++;
      const reason = reasons.join('; ');
      errorRows.push({ rowNumber, sku: sku || '—', field: 'SKU / SOH', reason });
      previewRows.push({
        rowNumber,
        sku: sku || '—',
        description: desc,
        barcode,
        listPrice: listPrice.value,
        warehouse: wh,
        location: loc,
        stockOnHand: soh.value ?? 0,
        valid: false,
        reason,
      });
      continue;
    }

    // Resolve or auto-create location from SOH file
    let matchedLoc =
      locations.find(
        (l) =>
          l.code.toLowerCase() === loc.toLowerCase() ||
          l.name.toLowerCase() === loc.toLowerCase() ||
          l.code.toLowerCase() === wh.toLowerCase()
      ) ?? newLocationsMap.get(loc.toLowerCase());

    if (!matchedLoc) {
      const locCode = loc.trim().toUpperCase();
      const isWarehouse =
        locCode.includes('WH') ||
        locCode.includes('SOH') ||
        locCode === wh.trim().toUpperCase();
      matchedLoc = {
        id: `loc-${locCode.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
        code: locCode,
        name: loc.trim() === 'MAIN-WH' ? 'Main Warehouse' : loc.trim(),
        type: isWarehouse ? 'own-warehouse' : 'channel-DC',
        parentChannelId: null,
        demandSharePct: isWarehouse ? 0 : 100,
        active: true,
      };
      newLocationsMap.set(loc.toLowerCase(), matchedLoc);
    }

    // Bootstrap or enrich product record from SOH (title, barcode, list price, cost)
    const existingProd = existingProductMap.get(sku);
    const parsedPrice = listPrice.value !== null && listPrice.value >= 0 ? Number(listPrice.value.toFixed(2)) : null;
    const parsedCost = costPrice.value !== null && costPrice.value >= 0 ? Number(costPrice.value.toFixed(2)) : null;

    if (!existingProd) {
      if (!productsToUpsertMap.has(sku)) {
        productsToUpsertMap.set(sku, {
          stdCode: sku,
          title: desc || sku,
          brandId: '',
          categoryId: '',
          status: 'Active',
          cost: parsedCost ?? 0,
          rrpIncVat: parsedPrice ?? 0,
          packSize: 1,
          barcode: barcode ?? null,
          attributes: {},
        });
      }
    } else {
      const nextTitle = existingProd.title === existingProd.stdCode && desc ? desc : existingProd.title;
      const nextBarcode = existingProd.barcode || barcode || null;
      const nextRrp = parsedPrice !== null && parsedPrice > 0 ? parsedPrice : existingProd.rrpIncVat;
      const nextCost = parsedCost !== null && parsedCost > 0 && existingProd.cost === 0 ? parsedCost : existingProd.cost;
      if (
        nextTitle !== existingProd.title ||
        nextBarcode !== existingProd.barcode ||
        nextRrp !== existingProd.rrpIncVat ||
        nextCost !== existingProd.cost
      ) {
        productsToUpsertMap.set(sku, {
          ...existingProd,
          title: nextTitle,
          barcode: nextBarcode,
          rrpIncVat: nextRrp,
          cost: nextCost,
        });
      }
    }

    rowsOk++;
    snapshotPatches.push({
      productId: sku,
      locationId: matchedLoc.id,
      onHand: Math.round(soh.value!),
      description: desc || sku,
    });
    previewRows.push({
      rowNumber,
      sku,
      description: desc || sku,
      barcode,
      listPrice: parsedPrice,
      warehouse: wh,
      location: matchedLoc.code,
      stockOnHand: Math.round(soh.value!),
      valid: true,
      reason: soh.value! < 0 ? 'Negative stock flagged' : 'OK',
    });
  }

  return {
    rowsRead,
    rowsOk,
    rowsRejected,
    detectedMapping: effectiveMapping,
    snapshotDate,
    productsToUpsert: Array.from(productsToUpsertMap.values()),
    locationsToCreate: Array.from(newLocationsMap.values()),
    snapshotPatches,
    errorRows,
    previewRows,
  };
}

export interface CostImportResult {
  rowsRead: number;
  rowsOk: number;
  rowsRejected: number;
  detectedMapping: Record<string, string>;
  costRecords: CostHistoryRecord[];
  errorRows: ImportErrorRow[];
}

export function runCostHistoryImport(params: {
  rawRows: unknown[][];
  headerRow: number;
  skipDescriptionRows: number;
  columnMapping?: Record<string, string>;
  businessId: string;
  filename: string;
  products: Product[];
}): CostImportResult {
  const { rawRows, headerRow, skipDescriptionRows, columnMapping, businessId, filename } = params;
  const headers = extractHeaders(rawRows, headerRow);
  const effectiveMapping =
    columnMapping && Object.values(columnMapping).some(Boolean)
      ? columnMapping
      : autoGuessCostMapping(headers);

  const colIdx = (key: string) => {
    const mapped = effectiveMapping[key];
    return mapped ? headers.indexOf(mapped) : -1;
  };

  const skuIdx = colIdx('sku');
  const costIdx = colIdx('cost');
  const dateIdx = colIdx('effectiveDate');

  const fallbackDate = extractDateFromFilename(filename) ?? new Date().toISOString().slice(0, 10);
  const dataStartIndex = headerRow - 1 + 1 + skipDescriptionRows;

  let rowsRead = 0;
  let rowsOk = 0;
  let rowsRejected = 0;
  const costRecords: CostHistoryRecord[] = [];
  const errorRows: ImportErrorRow[] = [];

  for (let i = dataStartIndex; i < rawRows.length; i++) {
    const row = rawRows[i] || [];
    if (row.every((c) => String(c ?? '').trim() === '')) continue;
    rowsRead++;
    const rowNumber = i + 1;

    const sku = cleanSkuOrBarcode(skuIdx >= 0 ? row[skuIdx] : undefined).value ?? '';
    const cost = cleanNumber(costIdx >= 0 ? row[costIdx] : undefined);
    const rawDateCell = dateIdx >= 0 ? cleanCellString(row[dateIdx]).value : null;
    const effDate =
      dateIdx >= 0
        ? rawDateCell
          ? parseSpreadsheetDate(rawDateCell)
          : fallbackDate
        : fallbackDate;

    const reasons: string[] = [];
    if (!sku) reasons.push(skuIdx < 0 ? 'SKU / Item No. column not detected' : 'Missing SKU');
    if (cost.value === null || cost.invalid || cost.value < 0) reasons.push('Cost must be >= 0');
    if (!effDate) reasons.push('Invalid Effective Date');

    if (reasons.length > 0) {
      rowsRejected++;
      errorRows.push({
        rowNumber,
        sku: sku || '—',
        field: 'Cost History',
        reason: reasons.join('; '),
      });
      continue;
    }

    rowsOk++;
    costRecords.push({
      id: `cost-imp-${sku}-${effDate}`,
      businessId,
      sku,
      cost: Number(cost.value!.toFixed(2)),
      effectiveDate: effDate!,
      sourceFilename: filename,
    });
  }

  return { rowsRead, rowsOk, rowsRejected, detectedMapping: effectiveMapping, costRecords, errorRows };
}

export interface ReturnsImportResult {
  rowsRead: number;
  rowsOk: number;
  rowsRejected: number;
  detectedMapping: Record<string, string>;
  returnsToUpsert: ReturnRecord[];
  errorRows: ImportErrorRow[];
}

export function runReturnsImport(params: {
  rawRows: unknown[][];
  headerRow: number;
  skipDescriptionRows: number;
  columnMapping?: Record<string, string>;
  filename?: string;
  products: Product[];
  channels: Channel[];
}): ReturnsImportResult {
  const { rawRows, headerRow, skipDescriptionRows, columnMapping, filename, products, channels } = params;
  const headers = extractHeaders(rawRows, headerRow);
  const effectiveMapping =
    columnMapping && Object.values(columnMapping).some(Boolean)
      ? columnMapping
      : autoGuessReturnsMapping(headers);

  const colIdx = (key: string) => {
    const mapped = effectiveMapping[key];
    return mapped ? headers.indexOf(mapped) : -1;
  };

  const skuIdx = colIdx('sku');
  const reasonIdx = colIdx('reason');
  const qtyIdx = colIdx('qty');
  const valIdx = colIdx('value');
  const mktIdx = colIdx('marketplace');
  const dateIdx = colIdx('date');

  const fallbackDate = (filename ? extractDateFromFilename(filename) : null) ?? new Date().toISOString().slice(0, 10);
  const dataStartIndex = headerRow - 1 + 1 + skipDescriptionRows;

  let rowsRead = 0;
  let rowsOk = 0;
  let rowsRejected = 0;
  const returnsToUpsert: ReturnRecord[] = [];
  const errorRows: ImportErrorRow[] = [];

  for (let i = dataStartIndex; i < rawRows.length; i++) {
    const row = rawRows[i] || [];
    if (row.every((c) => String(c ?? '').trim() === '')) continue;
    rowsRead++;
    const rowNumber = i + 1;

    const sku = cleanSkuOrBarcode(skuIdx >= 0 ? row[skuIdx] : undefined).value ?? '';
    const reason = cleanCellString(reasonIdx >= 0 ? row[reasonIdx] : undefined).value ?? 'Unspecified';
    const qty = cleanNumber(qtyIdx >= 0 ? row[qtyIdx] : undefined);
    const val = cleanNumber(valIdx >= 0 ? row[valIdx] : undefined);
    const mkt = cleanCellString(mktIdx >= 0 ? row[mktIdx] : undefined).value ?? '';
    const rawDateCell = dateIdx >= 0 ? cleanCellString(row[dateIdx]).value : null;
    const retDate =
      dateIdx >= 0
        ? rawDateCell
          ? parseSpreadsheetDate(rawDateCell)
          : fallbackDate
        : fallbackDate;

    const matchedChannel =
      channels.find(
        (c) =>
          c.code.toLowerCase() === mkt.toLowerCase() ||
          c.name.toLowerCase() === mkt.toLowerCase()
      ) ?? channels[0];

    const reasons: string[] = [];
    if (!sku) reasons.push(skuIdx < 0 ? 'SKU / Item No. column not detected' : 'Missing SKU');
    if (qty.value === null || qty.invalid || qty.value <= 0) reasons.push('Quantity must be > 0');
    if (!retDate) reasons.push('Invalid Return Date');

    if (reasons.length > 0) {
      rowsRejected++;
      errorRows.push({
        rowNumber,
        sku: sku || '—',
        field: 'Returns',
        reason: reasons.join('; '),
      });
      continue;
    }

    const qNum = Math.round(qty.value!);
    const unitPrice = products.find((p) => p.stdCode === sku)?.rrpIncVat ?? 0;
    const totalVal = val.value !== null && !val.invalid ? val.value : qNum * unitPrice;

    rowsOk++;
    returnsToUpsert.push({
      rrn: `RRN-IMP-${rowNumber}-${sku}`,
      orderId: `RET-${retDate}-${sku}`,
      requestDate: retDate!,
      productId: sku,
      channelId: matchedChannel?.id ?? (mkt || 'UNASSIGNED'),
      reason,
      status: 'Accepted',
      qtyRequested: qNum,
      qtyAccepted: qNum,
      description: `Imported return value R ${totalVal.toFixed(2)}`,
    });
  }

  return { rowsRead, rowsOk, rowsRejected, detectedMapping: effectiveMapping, returnsToUpsert, errorRows };
}
