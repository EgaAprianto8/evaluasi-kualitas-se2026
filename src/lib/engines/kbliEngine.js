/** Browser-side KBLI 3206.xlsx parser, multi-field analyzer, and ExcelJS exporter. */

import ExcelJS from "exceljs";
import { SATKER_NAME } from "./constants.js";
import { normalizeCategory, normalizeKbli, routeKbliToPjkSheet, unwrapCell } from "./common.js";
import {
  getKeywordHint,
  getMasterKbliItem,
  searchMasterKbli,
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

const GENAI_RANK_PRIORS = [260, 140, 95, 65, 45];

export async function parseKbliWorkbook(arrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);

  const records = [];
  const summary = {
    total: 0,
    layer_1: 0,
    layer_3: 0,
    flag_sesuai: 0,
    flag_tidak_sesuai: 0,
    flag_ambigu: 0,
    belum_verifikasi: 0,
    sudah_verifikasi_excel: 0,
    invalid_asal: 0,
  };

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = [];
    for (let c = 1; c <= 28; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    if (!vals.some((v) => v !== null && String(v).trim() !== "")) return;

    const aid = String(vals[0] ?? "").trim();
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
    const kwHint = getKeywordHint(combinedText, allowedCats);
    const s1 = saranList[0] || null;

    let recTier = "NEEDS_REVIEW";
    let recKbli = "";
    let recKat = "";
    let recReason = "";

    if (flagGenai === "SESUAI" && !isInvalidAsal && (allowedCats.length === 0 || allowedCats.includes(katAsal))) {
      recTier = "AUTO_KEEP";
      recKbli = kbliAsal;
      recKat = katAsal || (asalMaster ? asalMaster.kategori : "");
      recReason = "KBLI awal dinilai sesuai dan selaras dengan kategori kuesioner.";
    } else if (kwHint && (allowedCats.length === 0 || allowedCats.includes(kwHint.kategori))) {
      recTier = "RULE_KEYWORD";
      recKbli = kwHint.kode;
      recKat = kwHint.kategori;
      recReason = `Cocok kata kunci usaha (${kwHint.reason}).`;
    } else {
      const rankPriors = new Map();
      const extraCodes = [];
      saranList.forEach((s, idx) => {
        if (!s.kode) return;
        extraCodes.push(s.kode);
        rankPriors.set(s.kode, GENAI_RANK_PRIORS[idx] ?? 2);
      });
      if (!isInvalidAsal && jenisError !== "LAYER_3" && (allowedCats.length === 0 || allowedCats.includes(katAsal))) {
        extraCodes.push(kbliAsal);
      }

      const fieldInput = { nama: `${namaUsaha} ${namaKomersial}`, kegiatan, produk };
      // Stage 2: Score Provinsi Top-5 candidates across Judul/Nama, Kegiatan & Rincian/Produk (filtered by allowedCats)
      const saranHits = searchMasterKbliMulti(fieldInput, {
        allowedCats,
        extraCodes,
        rankPriors,
        candidateCodesOnly: true,
        limit: 3,
      });
      let best = saranHits[0] || null;

      // Stage 3: Full Master KBLI 2025 fallback when all GenAI candidates violate allowedCats or miss kegiatan/nama
      const weakBest = !best || (best.kegHits === 0 && best.namaHits === 0);
      if (weakBest) {
        const masterHits = searchMasterKbliMulti(fieldInput, {
          allowedCats,
          extraCodes,
          rankPriors,
          candidateCodesOnly: false,
          limit: 3,
        });
        const masterBest = masterHits[0] || null;
        if (!best && masterBest) {
          best = masterBest;
        } else if (
          masterBest &&
          best &&
          masterBest.kode !== best.kode &&
          masterBest.score > best.score &&
          (masterBest.fieldsCovered >= 2 || (masterBest.kegHits >= 1 && masterBest.score > best.score + 120))
        ) {
          best = masterBest;
        }
      }

      if (best) {
        recKbli = best.kode;
        recKat = best.kategori;
        const strongMatch = best.fieldsCovered >= 2 || (best.kegHits >= 1 && best.prodHits >= 1) || best.score >= 420;

        if (isInvalidAsal) {
          recTier = "INVALID_ASAL";
        } else if (allowedCats.length > 0 && allowedCats.includes(best.kategori)) {
          recTier = strongMatch || best.totalTopicHits >= 1 ? "HIGH_SUGGEST" : "SUGGEST_13B";
        } else if (allowedCats.length === 0 && strongMatch) {
          recTier = "HIGH_SUGGEST";
        } else {
          recTier = "NEEDS_REVIEW";
        }

        if (best.matchedTerms?.length > 0) {
          recReason = `Cocok rincian (${best.matchedTerms.slice(0, 4).join(", ")}) pada ${best.judul}`;
        } else if (allowedCats.length > 0) {
          recReason = `Usulan ${best.kode} selaras dengan kategori diperbolehkan (${allowedCats.join("/")}).`;
        } else {
          recReason = best.judul || "";
        }
      } else {
        const fallbackHits = searchMasterKbli("", allowedCats.length === 1 ? allowedCats[0] : "", 1, allowedCats);
        if (fallbackHits.length > 0) {
          recTier = isInvalidAsal ? "INVALID_ASAL" : "NEEDS_REVIEW";
          recKbli = fallbackHits[0].kode;
          recKat = fallbackHits[0].kategori;
          recReason = fallbackHits[0].judul || "";
        } else if (isInvalidAsal) {
          recTier = "INVALID_ASAL";
          recReason = `Kode awal tidak valid (${kbliAsalRaw || "kosong"}), pilih kode KBLI yang sesuai.`;
        }
      }
    }

    const recMaster = recKbli ? getMasterKbliItem(recKbli) : null;
    const recJudul = recMaster ? recMaster.judul : s1 && s1.kode === recKbli ? s1.judul : "";
    const recDeskripsi = recMaster ? recMaster.deskripsi : "";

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

export async function exportVerifiedKbliBuffer(srcBuffer, records, decisions) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(srcBuffer);
  const ws = wb.getWorksheet("Sheet1") || wb.getWorksheet(1);

  let updatedCount = 0;
  for (const rec of records) {
    const dec = decisions?.[rec.row_key];
    if (!dec) continue;
    const rIdx = rec.excel_row;
    const status = dec.status_verifikasi || "Sudah Verifikasi";
    const katFinal = normalizeCategory(dec.kategori_final || rec.kategori_asal);
    const kbliFinal = normalizeKbli(dec.kbli_final || rec.kbli_asal);

    ws.getCell(rIdx, 25).value = status;
    ws.getCell(rIdx, 27).value = katFinal;
    const cKbli = ws.getCell(rIdx, 28);
    cKbli.value = kbliFinal;
    cKbli.numFmt = "@";
    updatedCount += 1;
  }

  const out = await wb.xlsx.writeBuffer();
  return { buffer: out, updated_count: updatedCount };
}
