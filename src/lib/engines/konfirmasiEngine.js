/** Browser-side Konfirmasi Data validator, router, and ExcelJS template exporter. */

import ExcelJS from "exceljs";
import { PJK_SHEETS, SATKER_NAME } from "./constants.js";
import { normalizeCategory, normalizeKbli, routeKbliToPjkSheet, unwrapCell } from "./common.js";
import { collectCurrentExportItems, resolveCheckMarkerOptions } from "../exportBatchUtils.js";
import {
  appendSetorMarkerAndSummarySheets,
  applyCheckWatermarkSheet,
  stripExtraExportSheets,
} from "./exportExcelMarkers.js";

export async function parseKonfirmasiWorkbook(arrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);

  const listUb = [];
  const listUmkm = [];
  const wsRef = wb.getWorksheet("Daftar Rincian L dan L.UB");
  if (wsRef) {
    wsRef.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber < 4) return;
      const ubVal = unwrapCell(row.getCell(2).value);
      const umVal = unwrapCell(row.getCell(5).value);
      if (ubVal) listUb.push(String(ubVal).trim());
      if (umVal) listUmkm.push(String(umVal).trim());
    });
  }

  const existingBySheet = {};
  const existingKeys = new Set();
  let tasikCount = 0;

  for (const sn of PJK_SHEETS) {
    const ws = wb.getWorksheet(sn);
    if (!ws) continue;
    const sheetRows = [];

    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber <= 2) return;
      const vals = [];
      for (let c = 1; c <= 16; c += 1) vals.push(unwrapCell(row.getCell(c).value));
      if (!vals.slice(1).some((v) => v !== null && String(v).trim() !== "")) return;

      const kab = String(vals[1] ?? "").trim();
      const aid = String(vals[6] ?? "").trim();
      const nama = String(vals[9] ?? "").trim();
      const ubUmkm = String(vals[10] ?? "").trim();
      const variabel = String(vals[11] ?? "").trim();
      const deskripsi = String(vals[12] ?? "").trim();
      const nilaiUsulan = vals[13];
      const tindakLanjut = String(vals[14] ?? "").trim();
      const is3206 =
        kab.toLowerCase().includes("tasik") ||
        kab.toLowerCase().includes("3206") ||
        String(vals[8] ?? "").toLowerCase().includes("3206");

      if (is3206) tasikCount += 1;
      if (aid && variabel) existingKeys.add(`${aid}|${variabel}`.toLowerCase());

      sheetRows.push({
        excel_row: rowNumber,
        kab_kota: kab,
        id_assignment: aid,
        nama_usaha: nama,
        ub_umkm: ubUmkm,
        variabel,
        deskripsi,
        nilai_usulan: nilaiUsulan,
        tindak_lanjut: tindakLanjut,
        is_3206: is3206,
      });
    });
    existingBySheet[sn] = sheetRows;
  }

  return {
    sheets: PJK_SHEETS,
    list_ub: listUb,
    list_umkm: listUmkm,
    existing_by_sheet: existingBySheet,
    existing_keys: Array.from(existingKeys).sort(),
    total_existing_rows: Object.values(existingBySheet).reduce((acc, arr) => acc + arr.length, 0),
    tasik_existing_rows: tasikCount,
  };
}

export function validateKonfirmasiDraft(draft, listUbSet, listUmkmSet, existingKeysSet) {
  const errors = [];
  const warnings = [];

  const ubUmkm = String(draft.ub_umkm || "UMKM").trim().toUpperCase();
  if (ubUmkm !== "UB" && ubUmkm !== "UMKM") {
    errors.push("Kolom UB/UMKM harus bernilai 'UB' atau 'UMKM'.");
  }

  const variabel = String(draft.variabel || "").trim();
  const allowedVars = ubUmkm === "UB" ? listUbSet : listUmkmSet;
  if (variabel && allowedVars.size > 0 && !allowedVars.has(variabel)) {
    errors.push(`Variabel '${variabel}' tidak ada di daftar resmi ${ubUmkm}.`);
  }

  let targetSheet = String(draft.target_sheet || "").trim();
  if (!targetSheet) {
    const routed = routeKbliToPjkSheet(normalizeCategory(draft.kategori), normalizeKbli(draft.kbli));
    targetSheet = routed.sheet;
    if (routed.warning) warnings.push(routed.warning);
  } else if (!PJK_SHEETS.includes(targetSheet)) {
    errors.push(`Sheet tujuan '${targetSheet}' bukan bagian dari 9 sheet PJK resmi.`);
  }

  const aid = String(draft.id_assignment || "").trim();
  if (aid && variabel && existingKeysSet.has(`${aid}|${variabel}`.toLowerCase())) {
    warnings.push("Kombinasi ID + Variabel ini sudah ada di template Konfirmasi Data.");
  }

  if (!String(draft.deskripsi || "").trim()) {
    errors.push("Deskripsi Usulan tidak boleh kosong.");
  }

  return {
    valid: errors.length === 0,
    target_sheet: targetSheet,
    errors,
    warnings,
  };
}

const KONFIRMASI_FONT = { name: "Arial", size: 10 };
const KONFIRMASI_BORDER = {
  left: { style: "thin", color: { argb: "FFA6A6A6" } },
  right: { style: "thin", color: { argb: "FFA6A6A6" } },
  top: { style: "thin", color: { argb: "FFA6A6A6" } },
  bottom: { style: "thin", color: { argb: "FFA6A6A6" } },
};
const KONFIRMASI_NONE_FILL = { type: "pattern", pattern: "none" };
const KONFIRMASI_CENTER_COLS = new Set([1, 5, 6, 7, 8, 9, 11, 15]);
const KONFIRMASI_DROPDOWN_COLS = new Set([11, 12, 15]);
const KONFIRMASI_MIN_WIDTHS = {
  2: 23, // Kabupaten Tasikmalaya
  3: 18,
  4: 20,
  7: 25, // id_assignment UUID
};

function isKonfirmasiRowEmpty(ws, rowIdx) {
  for (let c = 2; c <= 16; c += 1) {
    const val = unwrapCell(ws.getCell(rowIdx, c).value);
    if (val !== null && String(val).trim() !== "") return false;
  }
  return true;
}

/** Normalizes cols A..P of a PJK data row to the clean official template style (matches Sheet F / V). */
export function applyCanonicalKonfirmasiRowStyle(ws, rowIdx, { col14IsString = false } = {}) {
  const row = ws.getRow(rowIdx);
  for (let c = 1; c <= 16; c += 1) {
    const cell = row.getCell(c);
    let numFmt = "General";
    if (c === 14) {
      numFmt = col14IsString ? "@" : "General";
    } else if (c >= 2 && c <= 16) {
      numFmt = "@";
    }

    // Assign a fresh style object so shared template styles cannot bleed across columns or rows.
    cell.style = {
      font: { ...KONFIRMASI_FONT },
      border: {
        left: { ...KONFIRMASI_BORDER.left },
        right: { ...KONFIRMASI_BORDER.right },
        top: { ...KONFIRMASI_BORDER.top },
        bottom: { ...KONFIRMASI_BORDER.bottom },
      },
      fill: KONFIRMASI_DROPDOWN_COLS.has(c)
        ? { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF2FA" } }
        : { ...KONFIRMASI_NONE_FILL },
      alignment: {
        horizontal: KONFIRMASI_CENTER_COLS.has(c) ? "center" : "left",
        vertical: "middle",
        wrapText: true,
      },
      numFmt,
    };
  }
}

function normalizeKonfirmasiSheetMetadata(ws) {
  for (const [colIdxStr, minWidth] of Object.entries(KONFIRMASI_MIN_WIDTHS)) {
    const col = ws.getColumn(Number(colIdxStr));
    if ((col.width || 0) < minWidth) col.width = minWidth;
  }

  const r1 = ws.getRow(1);
  if ((r1.height || 0) < 24) r1.height = 24;
  const r2 = ws.getRow(2);
  if ((r2.height || 0) < 32.25) r2.height = 32.25;

  const maxRow = Math.max(ws.rowCount, 1002);

  // Clear stray styles/cells outside columns A..P (e.g. stray Q3 fill on B,D,E).
  const colLimit = Math.max(ws.columnCount, 17);
  for (let r = 1; r <= ws.rowCount; r += 1) {
    for (let c = 17; c <= colLimit; c += 1) {
      const cell = ws.getCell(r, c);
      if (cell.value === null || cell.value === undefined || String(cell.value).trim() === "") {
        cell.value = null;
        cell.style = {};
      }
    }
  }

  // Repair broken data validations (#REF!, shifted $K5, stray P3/Q3, or truncated ranges).
  const nextDvs = {};
  const dvK = {
    type: "list",
    formulae: ["List_Jenis"],
    allowBlank: true,
    showInputMessage: true,
    showErrorMessage: true,
    promptTitle: "UB/UMKM",
    prompt: "Pilih UB (kuesioner L.UB) atau UMKM (kuesioner L).",
    errorTitle: "Pilihan tidak valid",
    error: "Pilih UB atau UMKM dari daftar.",
  };
  const dvL = {
    type: "list",
    formulae: ['INDIRECT("List_"&$K3)'],
    allowBlank: true,
    showErrorMessage: true,
    errorTitle: "Rincian tidak valid",
    error: "Isi kolom K (UB/UMKM) terlebih dahulu, lalu pilih rincian dari daftar.",
  };
  const dvO = {
    type: "list",
    formulae: ["List_TL"],
    allowBlank: true,
    showErrorMessage: true,
    errorTitle: "Pilihan tidak valid",
    error: "Pilih Sudah atau Belum.",
  };
  for (let r = 3; r <= maxRow; r += 1) {
    nextDvs[`K${r}`] = { ...dvK };
    nextDvs[`L${r}`] = { ...dvL };
    nextDvs[`O${r}`] = { ...dvO };
  }
  if (ws.dataValidations) {
    ws.dataValidations.model = nextDvs;
  }

  // Replace fragmented/shifted conditional formatting (e.g. B,D,E L4->$K5, A L3:L7, G,H fragments).
  ws.conditionalFormattings = [
    {
      ref: `L3:L${maxRow}`,
      rules: [
        {
          type: "expression",
          priority: 1,
          formulae: ['AND($L3<>"",ISERROR(MATCH($L3,INDIRECT("List_"&$K3),0)))'],
          style: {
            fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8CBAD" } },
            font: { color: { argb: "FF9C0006" } },
          },
        },
      ],
    },
    {
      ref: `O3:O${maxRow}`,
      rules: [
        {
          type: "cellIs",
          operator: "equal",
          priority: 2,
          formulae: ['"Sudah"'],
          style: {
            fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFC6EFCE" } },
            font: { color: { argb: "FF006100" } },
          },
        },
        {
          type: "cellIs",
          operator: "equal",
          priority: 3,
          formulae: ['"Belum"'],
          style: {
            fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEB9C" } },
            font: { color: { argb: "FF9C5700" } },
          },
        },
      ],
    },
  ];
}

function normalizeKonfirmasiPjkSheets(wb) {
  for (const sn of PJK_SHEETS) {
    const ws = wb.getWorksheet(sn);
    if (!ws) continue;
    normalizeKonfirmasiSheetMetadata(ws);

    for (let r = 3; r <= ws.rowCount; r += 1) {
      // Replace fragmented template shared formulas in Col A with clean individual formulas.
      ws.getCell(r, 1).value = { formula: `IF(COUNTA(B${r}:P${r})=0,"",ROW()-2)` };
      if (isKonfirmasiRowEmpty(ws, r)) {
        applyCanonicalKonfirmasiRowStyle(ws, r);
      }
    }
  }
}

export async function exportKonfirmasiBuffer(srcBuffer, drafts, listUbSet, listUmkmSet, options = {}) {
  const mode = String(options?.mode || "PLAIN").toUpperCase();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(srcBuffer);
  stripExtraExportSheets(wb);
  normalizeKonfirmasiPjkSheets(wb);
  const meta = await parseKonfirmasiWorkbook(srcBuffer);
  const seenKeys = new Set(meta.existing_keys || []);

  const writtenBySheet = {};
  const skipped = [];
  const writtenDrafts = [];

  for (const d of drafts || []) {
    if (d.status === "SKIPPED" || d.settled_in_excel) continue;
    const check = validateKonfirmasiDraft(d, listUbSet, listUmkmSet, seenKeys);
    if (!check.valid) {
      skipped.push({ id: d.id, reasons: check.errors });
      continue;
    }

    const aid = String(d.id_assignment || "").trim();
    const variabel = String(d.variabel || "").trim();
    const dedupKey = aid && variabel ? `${aid}|${variabel}`.toLowerCase() : "";
    if (dedupKey && seenKeys.has(dedupKey)) {
      skipped.push({ id: d.id, reasons: ["Duplikat ID + Variabel sudah ada."] });
      continue;
    }

    const sn = check.target_sheet;
    const ws = wb.getWorksheet(sn);
    if (!ws) {
      skipped.push({ id: d.id, reasons: [`Sheet '${sn}' tidak ditemukan.`] });
      continue;
    }

    let targetRow = null;
    const searchLimit = Math.max(ws.rowCount + 2, 10);
    for (let rIdx = 3; rIdx <= searchLimit; rIdx += 1) {
      let hasData = false;
      for (let c = 2; c <= 16; c += 1) {
        const val = unwrapCell(ws.getCell(rIdx, c).value);
        if (val !== null && String(val).trim() !== "") {
          hasData = true;
          break;
        }
      }
      if (!hasData) {
        targetRow = rIdx;
        break;
      }
    }
    if (!targetRow) targetRow = ws.rowCount + 1;

    const c1 = ws.getCell(targetRow, 1);
    c1.value = { formula: `IF(COUNTA(B${targetRow}:P${targetRow})=0,"",ROW()-2)` };

    const writeTextCell = (col, val) => {
      const cell = ws.getCell(targetRow, col);
      cell.value = val;
      return cell;
    };

    writeTextCell(2, String(d.kab_kota || SATKER_NAME));
    writeTextCell(3, String(d.kecamatan || "") || null);
    writeTextCell(4, String(d.desa || "") || null);
    writeTextCell(5, String(d.sls || "") || null);
    writeTextCell(6, String(d.sub_sls || "") || null);
    writeTextCell(7, aid || null);
    writeTextCell(8, String(d.index_1 || "") || null);
    writeTextCell(9, String(d.code_identity || "") || null);
    writeTextCell(10, String(d.nama_usaha || "") || null);
    writeTextCell(11, String(d.ub_umkm || "UMKM").toUpperCase());
    writeTextCell(12, variabel || null);
    writeTextCell(13, String(d.deskripsi || "").trim());

    const nilai = d.nilai_usulan;
    const cNilai = ws.getCell(targetRow, 14);
    cNilai.value = nilai;

    writeTextCell(15, String(d.tindak_lanjut || "Belum"));
    // Kolom P diperuntukkan bagi penjelasan tindak lanjut dari PJK Pusat/Provinsi (bukan catatan daerah)
    if (d.keterangan_pjk) writeTextCell(16, String(d.keterangan_pjk));

    applyCanonicalKonfirmasiRowStyle(ws, targetRow, {
      col14IsString: typeof nilai === "string",
    });

    if (dedupKey) seenKeys.add(dedupKey);
    writtenBySheet[sn] = (writtenBySheet[sn] || 0) + 1;
    writtenDrafts.push(d);
  }

  if (mode === "CEK") {
    const checkOpts = resolveCheckMarkerOptions({
      fileKind: "konfirmasi",
      rawItems: collectCurrentExportItems({ fileKind: "konfirmasi", konfirmasiDrafts: writtenDrafts }),
      options,
    });
    applyCheckWatermarkSheet(wb, "konfirmasi", checkOpts);
  } else if (mode === "SETOR") {
    appendSetorMarkerAndSummarySheets(wb, {
      fileKind: "konfirmasi",
      batch: options.batch || {},
      markerItems: options.markerItems || [],
      counts: options.counts || null,
      byActor: options.byActor || [],
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  return {
    buffer,
    written_total: Object.values(writtenBySheet).reduce((a, b) => a + b, 0),
    written_by_sheet: writtenBySheet,
    skipped,
  };
}
