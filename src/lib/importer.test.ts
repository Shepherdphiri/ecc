import { describe, it, expect } from 'vitest';
import Papa from 'papaparse';
import {
  buildSampleMarketplaceCsv,
  detectHeaderRow,
  extractHeaders,
  autoGuessMapping,
  parseSpreadsheetDate,
  runMarketplaceSalesImport,
} from './importer';
import { createDemoWorkspaceState } from './demo-seed';

describe('generic importer engine', () => {
  it('converts Excel serial dates and ZA DD/MM/YYYY dates accurately', () => {
    // 46357 -> 2026-12-01 in Excel 1900 date system
    expect(parseSpreadsheetDate(46357)).toBe('2026-12-01');
    expect(parseSpreadsheetDate('03/12/2026')).toBe('2026-12-03');
    expect(parseSpreadsheetDate('2026-12-04')).toBe('2026-12-04');
    expect(parseSpreadsheetDate('#N/A')).toBeNull();
  });

  it('detects header rows, cleans #N/A, preserves leading zeros, resolves brand aliases, flags negative stock, and detects section categories', () => {
    const seed = createDemoWorkspaceState();
    const csv = buildSampleMarketplaceCsv();
    const parsed = Papa.parse<unknown[]>(csv, { dynamicTyping: false });
    const rawRows = parsed.data as unknown[][];

    const detected = detectHeaderRow(rawRows);
    expect(detected.headerRow).toBe(2);

    const headers = extractHeaders(rawRows, detected.headerRow);
    const mapping = autoGuessMapping(headers, seed.importTemplates[0]);

    const result = runMarketplaceSalesImport({
      rawRows,
      headerRow: detected.headerRow,
      skipDescriptionRows: detected.skipDescriptionRows,
      columnMapping: mapping,
      channel: seed.channels[0],
      brands: seed.brands,
      categories: seed.categories,
      products: seed.products,
      listings: seed.listings,
    });

    expect(result.rowsRead).toBe(5);
    expect(result.rowsOk).toBe(5);
    expect(result.rowsRejected).toBe(0);

    // Leading zeros preserved on SKU & barcode
    expect(result.ordersToUpsert[0].productId).toBe('00841-KTL');
    expect(result.ordersToUpsert[0].orderDate).toBe('2026-12-01');
    expect(result.ordersToUpsert[0].grossSales).toBe(2097);

    // Section header "." -> "Small Appliances" detected
    expect(result.detectedCategories).toContain('Small Appliances');

    // Unknown brand "Solstice Living" queued for approval/merge
    expect(result.suggestedBrands).toContain('Solstice Living');

    // Brand alias "KESTREL HOME" and "kestrel" resolved to "Kestrel Home"
    expect(result.previewRows[0].brandResolved).toBe('Kestrel Home');
    expect(result.previewRows[1].brandResolved).toBe('Kestrel Home');

    // #N/A and negative stock warnings surfaced
    expect(result.warnings.some((w) => w.code === 'NA_VALUE')).toBe(true);
    expect(result.warnings.some((w) => w.code === 'NEGATIVE_STOCK')).toBe(true);

    // Unmatched ID reported for "00999-FLK"
    expect(result.unmatchedIds.some((u) => u.channelSku === '00999-FLK')).toBe(true);
  });
});
