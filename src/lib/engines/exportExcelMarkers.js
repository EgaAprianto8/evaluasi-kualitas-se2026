/** Shared ExcelJS helpers for _CEK and Setor mode Penanda Baris, Ringkasan, and Riwayat sheets. */

import { EXPORT_KIND_LABELS } from "./constants.js";
import { fmtWib } from "../formatters.js";

const EXTRA_SHEET_NAMES = ["BACA DULU", "Penanda Baris", "Ringkasan", "Ringkasan Ekspor", "Riwayat Perubahan KBLI"];

const MARKER_STYLES = {
  BARU: {
    fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } },
    font: { bold: true, color: { argb: "FF166534" }, size: 10 },
  },
  LAMA: {
    fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } },
    font: { bold: true, color: { argb: "FF334155" }, size: 10 },
  },
  REVISI: {
    fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } },
    font: { bold: true, color: { argb: "FF991B1B" }, size: 10 },
  },
};

function setText(cell, val) {
  const s = val === null || val === undefined ? "" : String(val);
  cell.value = s;
  cell.numFmt = "@";
  return cell;
}

function styleHeaderRow(row, count) {
  row.height = 22;
  for (let c = 1; c <= count; c += 1) {
    const cell = row.getCell(c);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  }
}

function computeCountsSummary(markerItems = [], counts = null) {
  if (counts) return counts;
  return {
    BARU: markerItems.filter((x) => x.marker_status === "BARU").length,
    LAMA: markerItems.filter((x) => x.marker_status === "LAMA").length,
    REVISI: markerItems.filter((x) => x.marker_status === "REVISI").length,
  };
}

function writePenandaBarisSheet(
  wb,
  { markerItems = [], defaultTglEkspor = "", defaultBatchLabel = "", blankNewMetadata = false }
) {
  const penandaWs = wb.addWorksheet("Penanda Baris");
  const pHeaders = [
    "No",
    "id_assignment",
    "index_1",
    "Identitas / Ringkasan Baris",
    "Pemeriksa",
    "Status",
    "Tgl Ekspor",
    "Batch",
  ];
  penandaWs.addRow(pHeaders);
  styleHeaderRow(penandaWs.getRow(1), pHeaders.length);
  [7, 38, 10, 44, 18, 14, 22, 14].forEach((w, i) => {
    penandaWs.getColumn(i + 1).width = w;
  });

  markerItems.forEach((item, idx) => {
    const rIdx = idx + 2;
    const row = penandaWs.getRow(rIdx);
    row.getCell(1).value = idx + 1;
    setText(row.getCell(2), item.id_assignment || item.snapshot_json?.id_assignment || "-");
    setText(row.getCell(3), item.index_1 || item.snapshot_json?.index_1 || "-");
    setText(row.getCell(4), item.label || item.snapshot_json?.label || item.item_key || "-");
    setText(row.getCell(5), item.actor_name || "-");

    const marker = String(item.marker_status || "BARU").toUpperCase();
    const st = MARKER_STYLES[marker] || MARKER_STYLES.BARU;
    const isBaruBlank = blankNewMetadata && marker === "BARU";
    const tglText = isBaruBlank ? "" : defaultTglEkspor;
    const batchText = isBaruBlank ? "" : defaultBatchLabel;

    const cStatus = setText(row.getCell(6), marker);
    const cTgl = setText(row.getCell(7), tglText);
    const cBatch = setText(row.getCell(8), batchText);

    cStatus.fill = st.fill;
    cStatus.font = st.font;
    cStatus.alignment = { horizontal: "center", vertical: "middle" };
    cTgl.fill = st.fill;
    cBatch.fill = st.fill;
    cBatch.alignment = { horizontal: "center", vertical: "middle" };
  });
}

function writeRingkasanSheet(
  wb,
  {
    sheetName = "Ringkasan Ekspor",
    title = "",
    bannerArgb = "FFEA580C",
    metaRows = [],
    rowSummaryTitle = "Ringkasan Per Batch",
    rowSummaryLabel = "-",
    markerItems = [],
    counts = null,
    byActor = [],
  }
) {
  const computedCounts = computeCountsSummary(markerItems, counts);
  const sumWs = wb.addWorksheet(sheetName);
  [28, 16, 16, 16, 16].forEach((w, i) => {
    sumWs.getColumn(i + 1).width = w;
  });

  sumWs.mergeCells("A1:E1");
  const titleCell = setText(sumWs.getCell("A1"), title);
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bannerArgb } };
  titleCell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sumWs.getRow(1).height = 24;

  metaRows.forEach(([k, v], idx) => {
    const r = idx + 3;
    const c1 = setText(sumWs.getCell(r, 1), k);
    c1.font = { bold: true, color: { argb: "FF334155" }, size: 10 };
    setText(sumWs.getCell(r, 2), v);
  });

  const batchHdrRowIdx = 8;
  sumWs.getRow(batchHdrRowIdx).values = [rowSummaryTitle, "BARU", "LAMA", "REVISI", "Total"];
  styleHeaderRow(sumWs.getRow(batchHdrRowIdx), 5);
  const bDataRow = sumWs.getRow(batchHdrRowIdx + 1);
  setText(bDataRow.getCell(1), rowSummaryLabel);
  bDataRow.getCell(2).value = Number(computedCounts.BARU || 0);
  bDataRow.getCell(3).value = Number(computedCounts.LAMA || 0);
  bDataRow.getCell(4).value = Number(computedCounts.REVISI || 0);
  bDataRow.getCell(5).value = markerItems.length;
  bDataRow.getCell(2).fill = MARKER_STYLES.BARU.fill;
  bDataRow.getCell(3).fill = MARKER_STYLES.LAMA.fill;
  bDataRow.getCell(4).fill = MARKER_STYLES.REVISI.fill;

  const actorHdrRowIdx = 12;
  sumWs.getRow(actorHdrRowIdx).values = ["Ringkasan Per Akun", "BARU", "LAMA", "REVISI", "Total"];
  styleHeaderRow(sumWs.getRow(actorHdrRowIdx), 5);
  (byActor || []).forEach((a, idx) => {
    const row = sumWs.getRow(actorHdrRowIdx + 1 + idx);
    setText(row.getCell(1), a.actor_name || "-");
    row.getCell(2).value = Number(a.BARU || 0);
    row.getCell(3).value = Number(a.LAMA || 0);
    row.getCell(4).value = Number(a.REVISI || 0);
    row.getCell(5).value = Number(a.total || 0);
  });
}

export function stripExtraExportSheets(wb) {
  for (const name of EXTRA_SHEET_NAMES) {
    const ws = wb.getWorksheet(name);
    if (ws) wb.removeWorksheet(ws.id);
  }
}

/**
 * Inserts "BACA DULU" as the very first tab without altering template sheet row indices,
 * and appends read-only "Penanda Baris" & "Ringkasan" sheets derived from the latest DISETOR batch.
 */
export function applyCheckWatermarkSheet(
  wb,
  fileKind,
  { markerItems = [], counts = null, byActor = [], lastDisetorBatch = null } = {}
) {
  const existing = wb.getWorksheet("BACA DULU");
  if (existing) wb.removeWorksheet(existing.id);

  const infoWs = wb.addWorksheet("BACA DULU");
  infoWs.orderNo = 0;
  wb.worksheets.forEach((ws, idx) => {
    if (ws !== infoWs) ws.orderNo = idx + 1;
  });

  const lastDisetorNo = lastDisetorBatch?.batch_number ? Number(lastDisetorBatch.batch_number) : null;
  const lastDisetorDateRaw = lastDisetorBatch?.confirmed_at || lastDisetorBatch?.downloaded_at || null;
  const lastDisetorDateText = lastDisetorDateRaw ? fmtWib(lastDisetorDateRaw) : "";
  const lastDisetorBatchLabel = lastDisetorNo ? `Batch #${lastDisetorNo}` : "";
  const basisNote = lastDisetorNo
    ? `Penanda Baris dihitung dari batch Disetor terakhir (#${lastDisetorNo}, ${lastDisetorDateText || "-"}). Jika belum ada batch Disetor, semua baris berstatus BARU.`
    : "Penanda Baris dihitung dari batch Disetor terakhir (belum ada batch Disetor). Jika belum ada batch Disetor, semua baris berstatus BARU.";

  infoWs.getColumn(1).width = 24;
  infoWs.getColumn(2).width = 88;
  infoWs.mergeCells("A1:B2");
  const banner = infoWs.getCell("A1");
  setText(banner, "DRAFT - BUKAN UNTUK DISETOR");
  banner.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDC2626" } };
  banner.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 16 };
  banner.alignment = { horizontal: "center", vertical: "middle" };
  infoWs.getRow(1).height = 24;
  infoWs.getRow(2).height = 24;

  const lines = [
    ["Jenis File", EXPORT_KIND_LABELS[fileKind] || fileKind || "-"],
    ["Mode Unduh", "Pengecekan Internal (_CEK)"],
    ["Waktu Unduh", fmtWib(new Date().toISOString())],
    ["Basis Penanda Baris", basisNote],
    ["Catatan Penting", "File ini hanya untuk pemeriksaan internal sebelum disetor ke Provinsi."],
    ["Jejak Riwayat", "Tidak memiliki nomor batch resmi dan TIDAK tercatat di Riwayat Unduh."],
    ["Cara Setor Resmi", "Pilih tombol Unduh lalu klik 'Setor pengerjaan' pada halaman Hasil & Export."],
  ];
  lines.forEach(([lbl, val], idx) => {
    const r = idx + 4;
    const c1 = setText(infoWs.getCell(r, 1), lbl);
    const c2 = setText(infoWs.getCell(r, 2), val);
    c1.font = { bold: true, color: { argb: "FF334155" }, size: 10 };
    c2.font = { color: { argb: "FF0F172A" }, size: 10 };
  });

  writePenandaBarisSheet(wb, {
    markerItems,
    defaultTglEkspor: lastDisetorDateText,
    defaultBatchLabel: lastDisetorBatchLabel,
    blankNewMetadata: true,
  });

  writeRingkasanSheet(wb, {
    sheetName: "Ringkasan",
    title: `RINGKASAN PENGECEKAN (_CEK) — ${(EXPORT_KIND_LABELS[fileKind] || fileKind || "").toUpperCase()}`,
    bannerArgb: "FFDC2626",
    metaRows: [
      ["Mode Unduh", "Pengecekan Internal (_CEK) — DRAFT"],
      [
        "Batch Disetor Terakhir",
        lastDisetorNo ? `${lastDisetorBatchLabel} (${lastDisetorDateText || "-"})` : "Belum ada batch Disetor",
      ],
      ["Waktu Unduh", fmtWib(new Date().toISOString())],
      ["Catatan", "Mode cek bersifat read-only & tidak tercatat di riwayat."],
    ],
    rowSummaryTitle: "Ringkasan Status Baris",
    rowSummaryLabel: lastDisetorNo ? `Dibandingkan ${lastDisetorBatchLabel}` : "Belum ada batch Disetor",
    markerItems,
    counts,
    byActor,
  });
}

/** Appends "Penanda Baris" and "Ringkasan Ekspor" sheets cleanly without touching template sheets. */
export function appendSetorMarkerAndSummarySheets(
  wb,
  { fileKind, batch = {}, markerItems = [], counts = null, byActor = [] }
) {
  const batchNo = Number(batch.batch_number || 1);
  const batchLabel = `Batch #${batchNo}`;
  const tglEkspor = fmtWib(batch.downloaded_at || new Date().toISOString());

  writePenandaBarisSheet(wb, {
    markerItems,
    defaultTglEkspor: tglEkspor,
    defaultBatchLabel: batchLabel,
    blankNewMetadata: false,
  });

  writeRingkasanSheet(wb, {
    sheetName: "Ringkasan Ekspor",
    title: `RINGKASAN EKSPOR — ${(EXPORT_KIND_LABELS[fileKind] || fileKind).toUpperCase()}`,
    bannerArgb: "FFEA580C",
    metaRows: [
      ["Nomor Batch", batchLabel],
      ["Pengunduh", batch.downloaded_by_name || "-"],
      ["Waktu Ekspor", tglEkspor],
      ["Status Saat Ini", "Menunggu disetor"],
    ],
    rowSummaryTitle: "Ringkasan Per Batch",
    rowSummaryLabel: batchLabel,
    markerItems,
    counts,
    byActor,
  });
}

/** Appends append-only "Riwayat Perubahan KBLI" sheet for KBLI Terverifikasi exports. */
export function appendKbliHistorySheet(wb, historyRows = []) {
  const ws = wb.addWorksheet("Riwayat Perubahan KBLI");
  const headers = [
    "No",
    "id_assignment",
    "index_1",
    "Nama Usaha",
    "KBLI Awal",
    "Kat. Awal",
    "KBLI Final",
    "Kat. Final",
    "Status",
    "Alasan",
    "Pengubah",
    "Tanggal",
  ];
  ws.addRow(headers);
  styleHeaderRow(ws.getRow(1), headers.length);
  [7, 38, 10, 32, 12, 10, 12, 10, 24, 38, 18, 22].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  (historyRows || []).forEach((h, idx) => {
    const row = ws.getRow(idx + 2);
    row.getCell(1).value = idx + 1;
    setText(row.getCell(2), h.assignment_id || "-");
    setText(row.getCell(3), h.index1 || "-");
    setText(row.getCell(4), h.nama_usaha || "-");
    setText(row.getCell(5), h.kbli_awal || "-");
    setText(row.getCell(6), h.kategori_awal || "-");
    setText(row.getCell(7), h.kbli_final || "-");
    setText(row.getCell(8), h.kategori_final || "-");
    setText(row.getCell(9), h.status_verifikasi || "-");
    setText(row.getCell(10), h.alasan || "-");
    setText(row.getCell(11), h.changed_by_name || "-");
    setText(row.getCell(12), h.changed_at ? fmtWib(h.changed_at) : "-");
  });
}
