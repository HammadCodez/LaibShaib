/**
 * CSV output (RFC 4180). A cell starting with = + - @ would run as a formula in Excel, so text
 * like that gets a leading apostrophe.
 */
function cell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** columns: [{ label, value: (row) => any }]. Starts with a BOM so Excel reads it as UTF-8. */
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => cell(c.label)), ...rows.map((r) => columns.map((c) => cell(c.value(r))))];
  return `\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}\r\n`;
}
