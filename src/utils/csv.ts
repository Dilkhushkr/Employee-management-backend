// Builds CSV text that opens correctly in Excel / Google Sheets.
// A cell starting with = + - @ could run as a formula in Excel → prefix it with ' (CSV injection).
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toCsv = (headers: string[], rows: unknown[][]) =>
  [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
