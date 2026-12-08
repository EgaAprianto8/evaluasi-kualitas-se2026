/** Browser-side Permintaan Eksplorasi data IPAS parser & ExcelJS exporter. */

import ExcelJS from "exceljs";
import { SATKER_CODE } from "./constants.js";
import { unwrapCell } from "./common.js";
import { collectCurrentExportItems, resolveCheckMarkerOptions } from "../exportBatchUtils.js";
import {
  appendSetorMarkerAndSummarySheets,
  applyCheckWatermarkSheet,
  stripExtraExportSheets,
} from "./exportExcelMarkers.js";

export async function parseIpasWorkbook(arrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws1 = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);

  const existing = [];
  ws1.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = [];
    for (let c = 1; c <= 8; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    if (!vals.some((v) => v !== null && String(v).trim() !== "")) return;
    existing.push({
      excel_row: rowNumber,
      no: String(vals[0] ?? "").trim(),
      nama: String(vals[1] ?? "").trim(),
      satker: String(vals[2] ?? "").trim(),
      deskripsi: String(vals[3] ?? "").trim(),
      variabel: String(vals[4] ?? "").trim(),
      rule: String(vals[5] ?? "").trim(),
      link_data: String(vals[6] ?? "").trim(),
      tim_eksplorasi: String(vals[7] ?? "").trim(),
    });
  });

  const varsUb = [];
  const varsUmkm = [];
  const ws2 = wb.getWorksheet("Daftar Variabel");
  if (ws2) {
    ws2.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const ub = unwrapCell(row.getCell(1).value);
      const um = unwrapCell(row.getCell(4).value);
      if (ub) varsUb.push(String(ub).trim());
      if (um) varsUmkm.push(String(um).trim());
    });
  }

  return {
    existing,
    count_3206: existing.filter((x) => x.satker === SATKER_CODE).length,
    vars_ub: varsUb,
    vars_umkm: varsUmkm,
  };
}

export async function exportIpasBuffer(srcBuffer, drafts, options = {}) {
  const mode = String(options?.mode || "PLAIN").toUpperCase();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(srcBuffer);
  stripExtraExportSheets(wb);
  const ws = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);

  let lastNum = 0;
  let nextRow = 2;
  const existingRules = new Set();

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = [];
    for (let c = 1; c <= 8; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    if (vals.some((v) => v !== null && String(v).trim() !== "")) {
      nextRow = Math.max(nextRow, rowNumber + 1);
      const noStr = String(vals[0] ?? "").trim();
      if (/^\d+$/.test(noStr)) lastNum = Math.max(lastNum, Number(noStr));
      if (vals[5]) existingRules.add(`${String(vals[2] ?? "").trim()}|${String(vals[5]).trim()}`);
    }
  });

  let appended = 0;
  for (const d of drafts || []) {
    const satker = String(d.satker || SATKER_CODE).trim();
    const rule = String(d.rule || "").trim();
    if (!rule || existingRules.has(`${satker}|${rule}`)) continue;

    lastNum += 1;
    ws.getCell(nextRow, 1).value = lastNum;

    const setTextCell = (col, textVal) => {
      const cell = ws.getCell(nextRow, col);
      cell.value = textVal;
      cell.numFmt = "@";
      return cell;
    };

    setTextCell(2, String(d.nama || "Tim 3206").trim());
    ws.getCell(nextRow, 3).value = /^\d+$/.test(satker) ? Number(satker) : satker;
    setTextCell(4, String(d.deskripsi || "").trim());
    setTextCell(5, String(d.variabel || "semua variabel").trim());
    const ruleCell = setTextCell(6, rule);
    ruleCell.alignment = { ...(ruleCell.alignment || {}), wrapText: true, vertical: "top" };
    existingRules.add(`${satker}|${rule}`);
    nextRow += 1;
    appended += 1;
  }

  if (mode === "CEK") {
    const checkOpts = resolveCheckMarkerOptions({
      fileKind: "ipas",
      rawItems: collectCurrentExportItems({ fileKind: "ipas", ipasDrafts: drafts }),
      options,
    });
    applyCheckWatermarkSheet(wb, "ipas", checkOpts);
  } else if (mode === "SETOR") {
    appendSetorMarkerAndSummarySheets(wb, {
      fileKind: "ipas",
      batch: options.batch || {},
      markerItems: options.markerItems || [],
      counts: options.counts || null,
      byActor: options.byActor || [],
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, appended };
}
