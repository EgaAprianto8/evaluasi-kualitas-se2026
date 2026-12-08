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

export async function exportKonfirmasiBuffer(srcBuffer, drafts, listUbSet, listUmkmSet, options = {}) {
  const mode = String(options?.mode || "PLAIN").toUpperCase();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(srcBuffer);
  stripExtraExportSheets(wb);
  const meta = await parseKonfirmasiWorkbook(srcBuffer);
  const seenKeys = new Set(meta.existing_keys || []);

  const writtenBySheet = {};
  const skipped = [];
  const writtenDrafts = [];

  for (const d of drafts || []) {
    if (d.status === "SKIPPED") continue;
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
    if (c1.value === null || c1.value === undefined) {
      c1.value = { formula: `IF(COUNTA(B${targetRow}:P${targetRow})=0,"",ROW()-2)` };
    }

    const writeTextCell = (col, val) => {
      const cell = ws.getCell(targetRow, col);
      cell.value = val;
      if (val !== null) cell.numFmt = "@";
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
    if (typeof nilai === "string") {
      cNilai.numFmt = "@";
    }

    writeTextCell(15, String(d.tindak_lanjut || "Belum"));
    // Kolom P diperuntukkan bagi penjelasan tindak lanjut dari PJK Pusat/Provinsi (bukan catatan daerah)
    if (d.keterangan_pjk) writeTextCell(16, String(d.keterangan_pjk));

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
