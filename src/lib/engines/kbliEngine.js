/** Browser-side KBLI 3206.xlsx parser, multi-field analyzer, and ExcelJS exporter. */

import ExcelJS from "exceljs";
import { SATKER_NAME } from "./constants.js";
import { normalizeCategory, normalizeKbli, routeKbliToPjkSheet, unwrapCell } from "./common.js";
import { collectCurrentExportItems, resolveCheckMarkerOptions } from "../exportBatchUtils.js";
import {
  appendKbliHistorySheet,
  appendSetorMarkerAndSummarySheets,
  applyCheckWatermarkSheet,
  stripExtraExportSheets,
} from "./exportExcelMarkers.js";
import {
  getKeywordHint,
  getMasterKbliItem,
  searchMasterKbliMulti,
} from "./kbliMaster.js";

function parseRule13bAllowed(ketError) {
  const txt = String(ketError || "");
  const m = txt.match(/pilih salah satu:\s*([A-V/]+)/i);
  if (m) return m[1].split("/").map((c) => c.trim().toUpperCase()).filter(Boolean);
  const m2 = txt.match(/GANTI\s+[A-V]\s*->\s*([A-V])\b/i);
  if (m2) return [m2[1].toUpperCase()];
  return [];
}

const GENAI_RANK_PRIORS = [1400, 480, 320, 220, 150];
export const KBLI_ENGINE_VERSION = 4;

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sanitizes Excel-corrupted Assignment UUIDs (e.g. accidental Find/Replace "ab2" -> "AB181") automatically. */
export function sanitizeKbliAssignmentId(rawId) {
  const cleaned = String(rawId ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!cleaned) return { aid: "", repaired: false };
  if (UUID_LIKE_RE.test(cleaned)) {
    return { aid: cleaned.toLowerCase(), repaired: false };
  }
  if (cleaned.includes("AB181")) {
    const candidate = cleaned.replaceAll("AB181", "ab2");
    if (UUID_LIKE_RE.test(candidate)) {
      return { aid: candidate.toLowerCase(), repaired: true };
    }
  }
  return { aid: cleaned, repaired: false };
}

/** Rewrites Sheet1 Column A in-place when corrupted Assignment IDs are recoverable, returning a clean Excel buffer. */
export async function repairKbliWorkbookBufferIfNeeded(srcBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(srcBuffer);
  const ws = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);
  if (!ws) return { buffer: srcBuffer, repairedCount: 0 };

  let repairedCount = 0;
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = row.getCell(1);
    const { aid, repaired } = sanitizeKbliAssignmentId(unwrapCell(cell.value));
    if (repaired) {
      cell.value = aid;
      cell.numFmt = "@";
      repairedCount += 1;
    }
  });

  if (repairedCount === 0) return { buffer: srcBuffer, repairedCount: 0 };
  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, repairedCount };
}

export async function parseKbliWorkbook(arrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);

  const records = [];
  const summary = {
    engine_version: KBLI_ENGINE_VERSION,
    total: 0,
    layer_1: 0,
    layer_3: 0,
    flag_sesuai: 0,
    flag_tidak_sesuai: 0,
    flag_ambigu: 0,
    belum_verifikasi: 0,
    sudah_verifikasi_excel: 0,
    invalid_asal: 0,
    repaired_uuid_count: 0,
  };

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = [];
    for (let c = 1; c <= 28; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    if (!vals.some((v) => v !== null && String(v).trim() !== "")) return;

    const { aid, repaired: aidRepaired } = sanitizeKbliAssignmentId(vals[0]);
    if (aidRepaired) summary.repaired_uuid_count += 1;
    const idx1 = String(vals[1] ?? "").trim();
    const rowKey = `${aid}|${idx1}`;
    const namaUsaha = String(vals[2] ?? "").trim();
    const namaKomersial = String(vals[3] ?? "").trim();
    const katAsal = normalizeCategory(vals[6]);
    const kbliAsalRaw = String(vals[7] ?? "").trim();
    const kbliAsal = normalizeKbli(vals[7]);
    const judulAsal = String(vals[8] ?? "").trim();
    const jenisError = String(vals[9] ?? "").trim();
    const ketError = String(vals[10] ?? "").trim();
    const kegiatan = String(vals[11] ?? "").trim();
    const produk = String(vals[12] ?? "").trim();

    const saranList = [];
    for (let sIdx = 0; sIdx < 5; sIdx += 1) {
      const sc = normalizeKbli(vals[13 + sIdx * 2]);
      const sj = String(vals[14 + sIdx * 2] ?? "").trim();
      if (sc) {
        const mItem = getMasterKbliItem(sc);
        saranList.push({
          rank: sIdx + 1,
          kode: sc,
          kategori: mItem ? mItem.kategori : "",
          judul: sj || (mItem ? mItem.judul : ""),
        });
      }
    }

    const flagGenai = String(vals[23] ?? "").trim();
    const statusExcel = String(vals[24] ?? "").trim();
    const katFinalExcel = normalizeCategory(vals[26]);
    const kbliFinalExcel = normalizeKbli(vals[27]);

    const asalMaster = getMasterKbliItem(kbliAsal);
    const isInvalidAsal = !kbliAsal || kbliAsal === "99999" || !asalMaster;
    const allowedCats = parseRule13bAllowed(ketError);
    const combinedText = `${namaUsaha} ${namaKomersial} ${kegiatan} ${produk}`;
    const rawKwHint = getKeywordHint(combinedText, allowedCats, { nama: `${namaUsaha} ${namaKomersial}`, kegiatan, produk });
    const s1 = saranList[0] || null;
    const islamicKeepSet = new Set(["85103", "85203", "85313", "85317", "85323", "85541", "85542", "85549"]);
    const hasExplicitMadrasahCue =
      /\b(MADRASAH|PESANTREN|PONDOK)\b/i.test(combinedText) &&
      new Set(["85103", "85203", "85313", "85317", "85323", "85541", "85542"]).has(kbliAsal) &&
      (s1?.kode === "85549" || s1?.kode === "85599");
    const keepIslamicEduAsal =
      (allowedCats.length === 0 || allowedCats.includes(katAsal)) &&
      !/\bRA\b/i.test(`${namaUsaha} ${namaKomersial}`) &&
      (hasExplicitMadrasahCue ||
        ((rawKwHint?.kode === "85542" || rawKwHint?.kode === "85102") && islamicKeepSet.has(kbliAsal)));
    const kwHint = keepIslamicEduAsal ? null : rawKwHint;

    let recTier = "NEEDS_REVIEW";
    let recKbli = "";
    let recKat = "";
    let recReason = "";

    if (flagGenai === "SESUAI" && !isInvalidAsal && (allowedCats.length === 0 || allowedCats.includes(katAsal))) {
      recTier = "AUTO_KEEP";
      recKbli = kbliAsal;
      recKat = katAsal || (asalMaster ? asalMaster.kategori : "");
      recReason = "KBLI awal dinilai sesuai dan selaras dengan kategori kuesioner.";
    } else if (keepIslamicEduAsal) {
      recTier = "AUTO_KEEP";
      recKbli = kbliAsal;
      recKat = katAsal || (asalMaster ? asalMaster.kategori : "");
      recReason = `Kode awal ${kbliAsal} sudah selaras untuk lembaga pendidikan/dakwah keagamaan Islam.`;
    } else if (kwHint && (allowedCats.length === 0 || allowedCats.includes(kwHint.kategori))) {
      recTier = kwHint.kode === kbliAsal ? "AUTO_KEEP" : "RULE_KEYWORD";
      recKbli = kwHint.kode;
      recKat = kwHint.kategori;
      recReason =
        kwHint.kode === kbliAsal
          ? `Kode awal ${kbliAsal} sesuai pola kegiatan (${kwHint.reason}).`
          : `Cocok uraian kegiatan usaha (${kwHint.reason}).`;
    } else {
      const rankPriors = new Map();
      const extraBonuses = new Map();
      const extraCodes = [];
      saranList.forEach((s, idx) => {
        if (!s.kode) return;
        extraCodes.push(s.kode);
        rankPriors.set(s.kode, GENAI_RANK_PRIORS[idx] ?? 2);
      });
      const isCatchAllAsal =
        !asalMaster ||
        /ytdl/i.test(asalMaster.judul || "") ||
        new Set(["96900", "47192", "47799", "85699", "74999", "82990", "47909"]).has(kbliAsal);
      const canConsiderAsal = !isInvalidAsal && !isCatchAllAsal && (allowedCats.length === 0 || allowedCats.includes(katAsal));
      if (canConsiderAsal) {
        extraCodes.push(kbliAsal);
        extraBonuses.set(kbliAsal, 620);
      }

      const fieldInput = { nama: `${namaUsaha} ${namaKomersial}`, kegiatan, produk };
      // Stage 2: Score Provinsi Top-5 GenAI candidates (Rank #1 strongly prioritized) + valid KBLI Awal
      const saranHits = searchMasterKbliMulti(fieldInput, {
        allowedCats,
        extraCodes,
        rankPriors,
        extraBonuses,
        candidateCodesOnly: true,
        limit: 3,
      });
      let best = saranHits[0] || null;
      let fromExternalMaster = false;

      // Stage 3: Full Master KBLI 2025 fallback ONLY when NO valid GenAI / asal candidate matched
      // (prevents out-of-context words from overriding valid GenAI Rank #1 recommendations)
      const genAiVerifiedAsalForConflict =
        allowedCats.length > 0 && saranHits.length === 0 && (flagGenai === "SESUAI" || (s1 && s1.kode === kbliAsal));
      if (!best && !genAiVerifiedAsalForConflict) {
        const masterHits = searchMasterKbliMulti(fieldInput, {
          allowedCats,
          extraCodes,
          rankPriors,
          extraBonuses,
          candidateCodesOnly: false,
          limit: 3,
        });
        const masterBest = masterHits[0] || null;
        const strongExternal =
          masterBest &&
          ((masterBest.fieldsCovered >= 2 && masterBest.kegHits >= 1 && masterBest.prodHits >= 1 && masterBest.score >= 380) ||
            (masterBest.kegHits >= 1 && masterBest.totalTopicHits >= 2 && masterBest.score >= 420));

        if (strongExternal) {
          best = masterBest;
          fromExternalMaster = true;
        }
      }

      if (best) {
        recKbli = best.kode;
        recKat = best.kategori;
        const matchedGenAi = saranList.find((s) => s.kode === best.kode);
        const genAiRank = matchedGenAi?.rank || 0;
        const strongMatch = (best.fieldsCovered >= 2 && best.kegHits >= 1 && best.score >= 420) || genAiRank === 1;

        if (isInvalidAsal) {
          recTier = "INVALID_ASAL";
        } else if (best.kode === kbliAsal) {
          recTier = "AUTO_KEEP";
        } else if (allowedCats.length > 0 && allowedCats.includes(best.kategori)) {
          recTier = genAiRank === 1 || (strongMatch && !fromExternalMaster) ? "HIGH_SUGGEST" : "SUGGEST_13B";
        } else if (allowedCats.length === 0 && (genAiRank === 1 || strongMatch || (best.totalTopicHits >= 2 && best.score >= 380))) {
          recTier = "HIGH_SUGGEST";
        } else {
          recTier = "NEEDS_REVIEW";
        }

        const matchedSnippet = (best.matchedTerms || []).slice(0, 4).join(", ");
        if (best.kode === kbliAsal) {
          recReason = `Kode awal ${kbliAsal} sudah selaras dengan kegiatan & rincian usaha (${matchedSnippet || best.judul}). Disarankan Tetap.`;
        } else if (genAiRank === 1) {
          recReason = matchedSnippet
            ? `Prioritas GenAI Pusat #1 (${matchedSnippet}) — ${best.judul}`
            : `Prioritas GenAI Pusat #1 — ${best.judul}`;
        } else if (genAiRank >= 2) {
          recReason = matchedSnippet
            ? `Kandidat GenAI Pusat #${genAiRank} (cocok ${matchedSnippet}) pada ${best.judul}`
            : `Kandidat GenAI Pusat #${genAiRank} — ${best.judul}`;
        } else if (matchedSnippet) {
          recReason = `Cocok rincian (${matchedSnippet}) pada ${best.judul}`;
        } else if (allowedCats.length > 0) {
          recReason = `Usulan ${best.kode} selaras dengan kategori diperbolehkan (${allowedCats.join("/")}).`;
        } else {
          recReason = best.judul || "";
        }
      } else {
        recTier = isInvalidAsal ? "INVALID_ASAL" : "NEEDS_REVIEW";
        if (genAiVerifiedAsalForConflict) {
          recReason = `Kode awal ${kbliAsal} sesuai kegiatan menurut GenAI, namun bentrok kategori R13b (${allowedCats.join("/")}). Cek ulang R13b di FASIH.`;
        } else if (allowedCats.length > 0) {
          recReason = `Belum ada saran tepat di kategori ${allowedCats.join("/")}; cek kesesuaian kegiatan/R13b di Detail.`;
        } else if (isInvalidAsal) {
          recReason = `Kode awal tidak valid (${kbliAsalRaw || "kosong"}), pilih kode KBLI yang sesuai.`;
        } else {
          recReason = "Perlu pengecekan manual terhadap uraian kegiatan dan Master KBLI 2025.";
        }
      }
    }

    const recMaster = recKbli ? getMasterKbliItem(recKbli) : null;
    const recJudul = recMaster ? recMaster.judul : s1 && s1.kode === recKbli ? s1.judul : "";
    const recDeskripsi = recMaster ? recMaster.deskripsi : "";

    // Activity-based advisory suggestion for manual/R13b-conflict rows (does not mutate rec_kbli or bypass R13b)
    let altKbli = "";
    let altKat = "";
    let altJudul = "";
    let altReason = "";
    if (!recKbli) {
      const pureKw = getKeywordHint(combinedText, [], { nama: `${namaUsaha} ${namaKomersial}`, kegiatan, produk });
      if (pureKw) {
        altKbli = pureKw.kode;
        altKat = pureKw.kategori;
        altJudul = getMasterKbliItem(pureKw.kode)?.judul || pureKw.reason || "";
        altReason = `Pola kegiatan cocok: ${pureKw.reason}`;
      } else {
        const candPriors = new Map();
        const candBonuses = new Map();
        const candCodes = [];
        saranList.forEach((s, idx) => {
          if (!s.kode) return;
          candCodes.push(s.kode);
          candPriors.set(s.kode, GENAI_RANK_PRIORS[idx] ?? 2);
        });
        if (!isInvalidAsal) {
          candCodes.push(kbliAsal);
          candBonuses.set(kbliAsal, flagGenai === "SESUAI" ? 1500 : 620);
        }
        const candHits = searchMasterKbliMulti(
          { nama: `${namaUsaha} ${namaKomersial}`, kegiatan, produk },
          {
            allowedCats: [],
            extraCodes: candCodes,
            rankPriors: candPriors,
            extraBonuses: candBonuses,
            candidateCodesOnly: true,
            limit: 2,
          }
        );
        const topAlt = candHits[0] || s1 || null;
        if (topAlt?.kode) {
          altKbli = topAlt.kode;
          altKat = topAlt.kategori || getMasterKbliItem(topAlt.kode)?.kategori || "";
          altJudul = topAlt.judul || getMasterKbliItem(topAlt.kode)?.judul || "";
          altReason =
            topAlt.matchedTerms?.length > 0
              ? `Cocok uraian (${topAlt.matchedTerms.slice(0, 4).join(", ")}) — cek bentrok R13b di FASIH`
              : "Saran berbasis kegiatan/GenAI (R13b di kuesioner berbeda)";
        }
      }
    }

    const routing = routeKbliToPjkSheet(recKat || katAsal, recKbli || kbliAsal);

    summary.total += 1;
    if (jenisError === "LAYER_1") summary.layer_1 += 1;
    else if (jenisError === "LAYER_3") summary.layer_3 += 1;
    if (flagGenai === "SESUAI") summary.flag_sesuai += 1;
    else if (flagGenai === "TIDAK_SESUAI") summary.flag_tidak_sesuai += 1;
    else if (flagGenai === "AMBIGU") summary.flag_ambigu += 1;
    if (isInvalidAsal) summary.invalid_asal += 1;
    if (kbliFinalExcel || (statusExcel && statusExcel !== "Belum Verifikasi")) {
      summary.sudah_verifikasi_excel += 1;
    } else {
      summary.belum_verifikasi += 1;
    }

    records.push({
      row_key: rowKey,
      excel_row: rowNumber,
      assignment_id: aid,
      index1: idx1,
      nama_usaha: namaUsaha,
      nama_komersial: namaKomersial,
      kab_kota: SATKER_NAME,
      kategori_asal: katAsal,
      kbli_asal: kbliAsal,
      kbli_asal_raw: kbliAsalRaw,
      judul_asal: judulAsal || (asalMaster ? asalMaster.judul : ""),
      is_invalid_asal: isInvalidAsal,
      jenis_error: jenisError,
      ket_error: ketError,
      allowed_cats: allowedCats,
      kegiatan,
      produk,
      saran: saranList,
      flag_genai: flagGenai,
      status_excel: statusExcel,
      kategori_final_excel: katFinalExcel,
      kbli_final_excel: kbliFinalExcel,
      rec_tier: recTier,
      rec_kategori: recKat,
      rec_kbli: recKbli,
      rec_judul: recJudul,
      rec_deskripsi: recDeskripsi,
      rec_reason: recReason,
      alt_kbli: altKbli,
      alt_kategori: altKat,
      alt_judul: altJudul,
      alt_reason: altReason,
      suggested_pjk_sheet: routing.sheet,
      routing_warning: routing.warning,
      kecamatan: "",
      desa: "",
      ub_umkm: "UMKM",
      link_fasih: aid ? `https://fasih-sm.bps.go.id/app/assignment-detail/${aid}` : "",
    });
  });

  return { summary, records };
}

export async function exportVerifiedKbliBuffer(srcBuffer, records, decisions, options = {}) {
  const mode = String(options?.mode || "PLAIN").toUpperCase();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(srcBuffer);

  stripExtraExportSheets(wb);
  const existingSheet2 = wb.getWorksheet("Sudah Diperiksa");
  if (existingSheet2) {
    wb.removeWorksheet(existingSheet2.id);
  }

  const ws = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);

  let updatedCount = 0;
  for (const rec of records) {
    const dec = decisions?.[rec.row_key];
    if (!dec || dec.settled_in_excel) continue;
    const rIdx = rec.excel_row;
    const status = dec.status_verifikasi || "Sudah Verifikasi";
    const katFinal = normalizeCategory(dec.kategori_final || rec.kategori_asal);
    const kbliFinal = normalizeKbli(dec.kbli_final || rec.kbli_asal);

    const { aid: cleanAid, repaired } = sanitizeKbliAssignmentId(unwrapCell(ws.getCell(rIdx, 1).value));
    if (repaired) {
      const cAid = ws.getCell(rIdx, 1);
      cAid.value = cleanAid;
      cAid.numFmt = "@";
    }
    const cStatus = ws.getCell(rIdx, 25);
    cStatus.value = status;
    cStatus.numFmt = "@";
    const cKat = ws.getCell(rIdx, 27);
    cKat.value = katFinal;
    cKat.numFmt = "@";
    const cKbli = ws.getCell(rIdx, 28);
    cKbli.value = kbliFinal;
    cKbli.numFmt = "@";
    updatedCount += 1;
  }

  // Sheet 2: Hanya baris yang sudah diperiksa, tepat mengikuti struktur kolom bawaan (1..28)
  const reviewedWs = wb.addWorksheet("Sudah Diperiksa");
  for (let c = 1; c <= 28; c += 1) {
    const colW = ws.getColumn(c)?.width;
    if (colW) reviewedWs.getColumn(c).width = colW;
  }

  const headerSrc = ws.getRow(1);
  const headerDst = reviewedWs.getRow(1);
  for (let c = 1; c <= 28; c += 1) {
    const srcCell = headerSrc.getCell(c);
    const dstCell = headerDst.getCell(c);
    dstCell.value = srcCell.value;
    if (srcCell.font) dstCell.font = { ...srcCell.font };
    if (srcCell.fill) dstCell.fill = { ...srcCell.fill };
    if (srcCell.alignment) dstCell.alignment = { ...srcCell.alignment };
    if (srcCell.border) dstCell.border = { ...srcCell.border };
  }
  if (headerSrc.height) headerDst.height = headerSrc.height;

  let outRowIdx = 2;
  for (const rec of records) {
    const dec = decisions?.[rec.row_key];
    if (!dec || dec.settled_in_excel) continue;
    const srcRow = ws.getRow(rec.excel_row);
    const dstRow = reviewedWs.getRow(outRowIdx);

    for (let c = 1; c <= 28; c += 1) {
      const val = srcRow.getCell(c).value;
      const dstCell = dstRow.getCell(c);
      dstCell.value = val;
      if (typeof val === "string") dstCell.numFmt = "@";
    }
    dstRow.getCell(28).numFmt = "@";
    outRowIdx += 1;
  }

  if (mode === "CEK") {
    const checkOpts = resolveCheckMarkerOptions({
      fileKind: "kbli",
      rawItems: collectCurrentExportItems({ fileKind: "kbli", kbliRecords: records, kbliDecisions: decisions }),
      options,
    });
    applyCheckWatermarkSheet(wb, "kbli", checkOpts);
  } else if (mode === "SETOR") {
    appendSetorMarkerAndSummarySheets(wb, {
      fileKind: "kbli",
      batch: options.batch || {},
      markerItems: options.markerItems || [],
      counts: options.counts || null,
      byActor: options.byActor || [],
    });
    appendKbliHistorySheet(wb, options.historyRows || []);
  }

  const out = await wb.xlsx.writeBuffer();
  return { buffer: out, updated_count: updatedCount, total_rows: records.length };
}
