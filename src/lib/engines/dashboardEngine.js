/** Browser-side Dashboard Monitoring parser focused on Satker 3206 vs 3278. */

import ExcelJS from "exceljs";
import { SATKER_CODE } from "./constants.js";
import { parseNum, unwrapCell } from "./common.js";

function buildCombinedHeaders(rows) {
  const width = Math.max(...rows.map((r) => r.length), 0);
  const filled = rows.map((r) => {
    let last = "";
    return Array.from({ length: width }, (_, c) => {
      const v = String(r[c] ?? "").trim();
      if (v) last = v;
      return v || last;
    });
  });

  const headers = [];
  for (let c = 0; c < width; c += 1) {
    const parts = [];
    for (const r of filled) {
      const val = r[c];
      if (val && (parts.length === 0 || parts[parts.length - 1] !== val)) parts.push(val);
    }
    headers.push(parts.length > 0 ? parts.join(" | ") : `Col_${c + 1}`);
  }
  return headers;
}

export async function parseDashboardWorkbook(arrayBuffer, fileName = "Dashboard.xlsx") {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws = wb.getWorksheet(1);

  const rawRows = [];
  const colWidth = Math.max(ws.columnCount || 0, ws.actualColumnCount || 0, 1);
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const vals = [];
    for (let c = 1; c <= colWidth; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    rawRows.push({ rowNumber, vals });
  });

  const title = String(rawRows[0]?.vals?.[0] || fileName).trim();
  const subtitle = String(rawRows[1]?.vals?.[0] || "").trim();

  let hdrEnd = 2;
  for (let idx = 0; idx < Math.min(12, rawRows.length); idx += 1) {
    const first = String(rawRows[idx]?.vals?.[0] ?? "").trim();
    if (first === "(1)") {
      hdrEnd = Math.max(0, idx - 1);
      break;
    }
    if (["kode", "baris"].includes(first.toLowerCase())) hdrEnd = idx;
  }

  let headerStart = rawRows.length > 3 && !rawRows[2].vals.some((v) => v !== null && v !== "") ? 2 : 1;
  if (hdrEnd < headerStart) headerStart = hdrEnd;

  const hdrSlice = rawRows.slice(headerStart, hdrEnd + 1).map((x) => x.vals);
  const headers = hdrSlice.length > 0 ? buildCombinedHeaders(hdrSlice) : [];

  let row3206 = null;
  let rowProv = null;
  let row3278 = null;
  const anomalies = [];

  for (let idx = hdrEnd + 1; idx < rawRows.length; idx += 1) {
    const r = rawRows[idx].vals;
    if (!r || !r.some((c) => c !== null && c !== "")) continue;
    const first = String(r[0] ?? "").trim();
    if (first === "(1)") continue;
    const second = String(r[1] ?? "").trim();

    const packRow = () => ({
      excel_row: rawRows[idx].rowNumber,
      kode: first,
      nama: second,
      cells: headers.map((h, ci) => ({
        header: h,
        value: r[ci] ?? null,
        num: ci >= 2 ? parseNum(r[ci]) : null,
      })),
    });

    if (first === SATKER_CODE) row3206 = packRow();
    else if (first === "32") rowProv = packRow();
    else if (first === "3278") row3278 = packRow();
  }

  if (row3206) {
    const zeroTerbaru = row3206.cells.filter((c) => c.header.toLowerCase().includes("terbaru") && c.num === 0);
    const zeroSe2026 = row3206.cells.filter((c) => c.header.toLowerCase().includes("se 2026") && c.num === 0);
    const negDelta = row3206.cells.filter(
      (c) => (c.header.toLowerCase().includes("perubahan") || c.header.includes("Δ")) && (c.num || 0) < 0
    );
    if (zeroTerbaru.length > 0) anomalies.push(`${zeroTerbaru.length} kolom 'Terbaru' bernilai 0 pada snapshot ini.`);
    if (zeroSe2026.length > 0) anomalies.push(`${zeroSe2026.length} kolom 'SE 2026' bernilai 0 pada snapshot ini.`);
    if (negDelta.length > 0) anomalies.push(`${negDelta.length} kolom Perubahan (Δ) bernilai negatif.`);
  } else {
    anomalies.push("Baris kode 3206 tidak ditemukan (kemungkinan rekap Provinsi/Nasional).");
  }

  return {
    file_name: fileName,
    title,
    subtitle,
    headers,
    row_3206: row3206,
    row_prov_32: rowProv,
    row_3278_kota: row3278,
    anomalies,
  };
}
