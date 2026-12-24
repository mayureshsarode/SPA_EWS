/**
 * Quotes a value for CSV output. Doubles embedded quotes, and prefixes text that a
 * spreadsheet would run as a formula (=, +, -, @) with an apostrophe.
 */
export function csvCell(value: unknown): string {
  if (typeof value === "number") return String(value);
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(",");
}
