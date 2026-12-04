import * as XLSX from 'xlsx';
import Papa from 'papaparse';

export function exportRowsToCsv<T extends Record<string, unknown>>(
  filename: string,
  rows: T[],
  columns?: Array<{ key: keyof T; header: string }>
): void {
  const formatted = columns
    ? rows.map((row) => {
        const obj: Record<string, unknown> = {};
        for (const col of columns) {
          obj[col.header] = row[col.key];
        }
        return obj;
      })
    : rows;

  const csv = Papa.unparse(formatted);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportRowsToXlsx<T extends Record<string, unknown>>(
  filename: string,
  sheetName: string,
  rows: T[],
  columns?: Array<{ key: keyof T; header: string }>
): void {
  const formatted = columns
    ? rows.map((row) => {
        const obj: Record<string, unknown> = {};
        for (const col of columns) {
          obj[col.header] = row[col.key];
        }
        return obj;
      })
    : rows;

  const worksheet = XLSX.utils.json_to_sheet(formatted);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
