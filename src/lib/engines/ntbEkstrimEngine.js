/** Browser-side NTB Tabulation, Data Ekstrim parser, and Healthy Value Simulator. */

import ExcelJS from "exceljs";
import { NTB_RATIO_RANGES, SATKER_CODE, SPECIAL_NTB_CATEGORIES } from "./constants.js";
import {
  computeNtbValues,
  detectUbUmkm,
  isSpam9,
  normalizeCategory,
  normalizeKbli,
  parseNum,
  routeKbliToPjkSheet,
  unwrapCell,
} from "./common.js";
import { getMasterKbliItem } from "./kbliMaster.js";

export const NTB_ENGINE_VERSION = 2;
export const EKSTRIM_ENGINE_VERSION = 2;

function roundTo50k(val) {
  const num = Math.round(Number(val || 0));
  return num <= 0 ? 0 : Math.round(num / 50000) * 50000;
}

function suggestRealisticWorkers({ tkLaki = 0, tkPr = 0, totalTk = 0, skalaUsaha = "", upah = 0 }) {
  const isMikro = String(skalaUsaha || "").toLowerCase() === "mikro";
  const rawTotal = Math.max(0, Math.trunc(parseNum(totalTk || tkLaki + tkPr)));
  const rawLaki = Math.max(0, Math.trunc(parseNum(tkLaki)));
  const rawPr = Math.max(0, Math.trunc(parseNum(tkPr)));
  const isExtreme = rawTotal >= 10000 || (isMikro && rawTotal >= 100);

  if (!isExtreme) {
    return {
      changed: false,
      tk_laki: rawLaki,
      tk_pr: rawPr,
      total_tk_jk: rawTotal,
    };
  }

  // Strip trailing accidental zeroes (e.g. 4.000.000 -> 4) or estimate modest count from wages/scale
  const stripTrailingZeros = (n) => {
    let cur = Math.trunc(Math.abs(Number(n || 0)));
    if (cur <= 0) return 0;
    while (cur >= 10 && cur % 10 === 0) cur = Math.trunc(cur / 10);
    return cur;
  };

  let sugLaki = rawLaki >= 100 ? stripTrailingZeros(rawLaki) : rawLaki;
  let sugPr = rawPr >= 100 ? stripTrailingZeros(rawPr) : rawPr;
  if (isMikro && sugLaki > 15) sugLaki = Math.max(1, Math.min(9, Number(String(rawLaki)[0]) || 1));
  if (isMikro && sugPr > 15) sugPr = Math.max(0, Math.min(9, Number(String(rawPr)[0]) || 0));

  let sugTotal = sugLaki + sugPr;
  if (sugTotal <= 0 || sugTotal >= 10000 || (isMikro && sugTotal >= 100)) {
    const stripped = stripTrailingZeros(rawTotal);
    const estFromWage = upah > 0 ? Math.max(1, Math.min(25, Math.round(upah / 24000000))) : 1;
    sugTotal = stripped >= 1 && stripped <= (isMikro ? 15 : 200) ? stripped : estFromWage;
    sugLaki = rawPr > 0 && rawLaki === 0 ? 0 : sugTotal;
    sugPr = sugTotal - sugLaki;
  }

  return {
    changed: true,
    tk_laki: Math.max(0, Math.trunc(sugLaki)),
    tk_pr: Math.max(0, Math.trunc(sugPr)),
    total_tk_jk: Math.max(1, Math.trunc(sugTotal)),
  };
}

export function buildDefaultIpasRule({ kbli, kat, nUsaha, ntb, beli, flags = [] }) {
  if (!kbli) {
    return `Kab. Tasikmalaya (${SATKER_CODE})\n- usaha yang kode KBLI-nya masih kosong/null`;
  }

  const header = `Kab. Tasikmalaya (${SATKER_CODE}), KBLI ${kbli}`;
  const clauses = [];

  if (nUsaha > 0 && nUsaha <= 15) {
    clauses.push(`- semua usaha pada KBLI ini (${nUsaha} usaha)`);
    return `${header}\n${clauses.join("\n")}`;
  }

  if (ntb < 0 || flags.includes("NTB_MINUS")) {
    clauses.push("- total biaya > pendapatan (NTB minus)");
  }
  if (kat && kat !== "G" && (beli > 0 || flags.includes("NON_G_ADA_PEMBELIAN") || flags.includes("KEMBAR_PROD_BELI"))) {
    clauses.push("- usaha non-perdagangan yang mengisi biaya pembelian barang (R26c > 0)");
  }
  if (flags.includes("ASET_NOL")) {
    clauses.push("- nilai total aset = 0 padahal usaha berpendapatan");
  }
  if (flags.includes("TK_NOL")) {
    clauses.push("- jumlah tenaga kerja = 0 padahal usaha aktif");
  }
  if (flags.includes("BIAYA_ANTARA_GT_TOTAL_PENG")) {
    clauses.push("- rincian komponen biaya > total pengeluaran");
  }
  if (flags.includes("MBG_RASIO_LUAR_1.15_1.20") && String(kbli) === "56290") {
    clauses.push("- pendapatan/total biaya < 115% atau > 120% (khusus MBG 56290)");
  }
  if (flags.includes("RASIO_NTB_LUAR_RENTANG") && clauses.length === 0) {
    clauses.push("- rasio NTB/output di luar kewajaran sektor");
  }
  if (clauses.length === 0) {
    clauses.push("- semua usaha pada KBLI ini");
  }

  return `${header}\n${clauses.join("\n")}`;
}

export async function parseNtbWorkbook(arrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws = wb.getWorksheet(1);

  const items = [];
  const summary = {
    engine_version: NTB_ENGINE_VERSION,
    total_kbli: 0,
    ntb_minus_count: 0,
    small_usaha_minus_count: 0,
    double_count_count: 0,
    zero_tk_count: 0,
    zero_aset_count: 0,
    empty_kbli_count: 0,
    out_of_range_count: 0,
    total_ntb_minus_value: 0,
  };

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = [];
    for (let c = 1; c <= 17; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    if (!vals.some((v) => v !== null && String(v).trim() !== "")) return;

    const kbli = normalizeKbli(vals[0]);
    const mInfo = getMasterKbliItem(kbli);
    const kat = mInfo ? mInfo.kategori : "";
    const judul = mInfo ? mInfo.judul : "";

    const nUsaha = Math.trunc(parseNum(vals[2]));
    const gaji = parseNum(vals[3]);
    const prod = parseNum(vals[4]);
    const beli = parseNum(vals[5]);
    const ops = parseNum(vals[6]);
    const nonOps = parseNum(vals[7]);
    const totPeng = parseNum(vals[8]);
    const pendUtama = parseNum(vals[9]);
    const pendLain = parseNum(vals[10]);
    const totPend = parseNum(vals[11]);
    const ntb = parseNum(vals[12]);
    const asetTanah = parseNum(vals[13]);
    const asetLain = parseNum(vals[14]);
    const totAset = parseNum(vals[15]);
    const totTk = Math.trunc(parseNum(vals[16]));

    const calc = computeNtbValues(kat || "G", pendUtama, pendLain, prod, beli, ops);
    const outVal = calc.output_val;
    const ntbRatio = outVal > 0 ? ntb / outVal : ntb < 0 ? -1 : 0;
    const ref = NTB_RATIO_RANGES[kat];

    const flags = [];
    if (ntb < 0) {
      flags.push("NTB_MINUS");
      summary.ntb_minus_count += 1;
      summary.total_ntb_minus_value += ntb;
      if (nUsaha <= 5) summary.small_usaha_minus_count += 1;
    }

    if (prod > 0 && beli > 0) {
      const diffRatio = Math.abs(prod - beli) / Math.max(prod, beli);
      if (diffRatio <= 0.05) {
        flags.push("KEMBAR_PROD_BELI");
        summary.double_count_count += 1;
      } else if (kat !== "G") {
        flags.push("NON_G_ADA_PEMBELIAN");
      }
    }

    if (prod + beli + ops > totPeng + 1 && totPeng > 0) {
      flags.push("BIAYA_ANTARA_GT_TOTAL_PENG");
    }
    if (totTk === 0 && (totPend > 0 || totPeng > 0)) {
      flags.push("TK_NOL");
      summary.zero_tk_count += 1;
    }
    if (totAset === 0 && totPend > 0) {
      flags.push("ASET_NOL");
      summary.zero_aset_count += 1;
    }
    if (!kbli) {
      flags.push("KBLI_KOSONG");
      summary.empty_kbli_count += 1;
    }
    if (kbli === "56290" && totPeng > 0) {
      const mbg = totPend / totPeng;
      if (mbg < 1.15 || mbg > 1.2) flags.push("MBG_RASIO_LUAR_1.15_1.20");
    }
    if (ref && outVal > 0 && (ntbRatio < ref.min - 0.05 || ntbRatio > ref.max + 0.05)) {
      flags.push("RASIO_NTB_LUAR_RENTANG");
      summary.out_of_range_count += 1;
    }

    const routing = routeKbliToPjkSheet(kat, kbli);
    summary.total_kbli += 1;
    const suggestion = kbli
      ? simulateHealthyFix({
          kategori: kat,
          kbli_akhir: kbli,
          is_macro_tabulasi: true,
          total_tk_jk: totTk,
          pendapatan_utama_tahun: pendUtama,
          pendapatan_lain_tahun: pendLain,
          biaya_upah_tahun: gaji,
          biaya_produksi_tahun: prod,
          biaya_pembelian_tahun: beli,
          biaya_operasional_tahun: ops,
          biaya_non_operasional_tahun: nonOps,
          total_aset_tahun: totAset,
        })
      : null;

    items.push({
      row_key: kbli || `ROW_${rowNumber}`,
      kbli,
      kategori: kat,
      judul,
      n_usaha: nUsaha,
      gaji,
      biaya_produksi: prod,
      biaya_pembelian: beli,
      operasional: ops,
      non_operasional: nonOps,
      total_pengeluaran: totPeng,
      pendapatan_utama: pendUtama,
      pendapatan_lain: pendLain,
      total_pendapatan: totPend,
      ntb,
      aset_tanah: asetTanah,
      aset_lain: asetLain,
      total_aset: totAset,
      total_tk: totTk,
      ntb_per_tk: totTk > 0 ? Math.round((ntb / totTk) * 100) / 100 : 0,
      flags,
      suggestion,
      suggested_pjk_sheet: routing.sheet,
      ipas_rule: buildDefaultIpasRule({ kbli, kat, nUsaha, ntb, beli, flags }),
    });
  });

  items.sort((a, b) => (a.ntb < 0 ? 0 : 1) - (b.ntb < 0 ? 0 : 1) || a.ntb - b.ntb);
  return { summary, items };
}

function classifyEntityScope(rec = {}) {
  const kat = normalizeCategory(rec.kategori) || "G";
  const kbli = normalizeKbli(rec.kbli_akhir);
  const isMbg = kbli === "56290";
  const isSpecial = SPECIAL_NTB_CATEGORIES.has(kat) || (kat === "C" && kbli.startsWith("16"));

  const skalaLower = String(rec.skala_usaha || "").toLowerCase();
  const badanUsaha = String(rec.badan_usaha_value || "").trim().toLowerCase();
  const namaPad = ` ${String(rec.nama_usaha || "").toLowerCase()} `;
  const ubUmkm = String(rec.ub_umkm || detectUbUmkm(rec.code_identity, rec.skala_usaha, rec.sumber_data) || "").toUpperCase();

  const isCommercialName =
    /\b(warung|toko|kios|kedai|kantin|bakso|sate|gorengan|penjual|pedagang|bengkel|pangkas|jahit|laundry|salon|cell|pulsa|agen|fotocopy|mebel|sawmill|penginapan)\b/i.test(
      namaPad
    );
  const isGovernmentOrNonProfit =
    badanUsaha === "02" ||
    badanUsaha === "2" ||
    badanUsaha === "04" ||
    badanUsaha === "4" ||
    badanUsaha === "12" ||
    (!isCommercialName &&
      /\b(rsud|rumah\s+sakit|puskesmas|sdn|smpn|sman|smkn|sekolah\s+negeri|kantor\s+desa|kelurahan|yayasan|madrasah|diniyah|pesantren|dkm|masjid|paud|panti|nirlaba)\b/i.test(
        namaPad
      ));
  const isPtCorporation =
    badanUsaha === "1" ||
    badanUsaha === "01" ||
    badanUsaha === "01a" ||
    /(?:^|[\s,])pt\.?(?:[\s,]|$)|\btbk\b|\bpersero\b|\bbumd\b|\bbumn\b/i.test(namaPad);
  const isLargeOrCorporate =
    Boolean(rec.is_macro_tabulasi) ||
    /\b(besar|menengah)\b/i.test(skalaLower) ||
    (ubUmkm === "UB" && !/\b(mikro|umk)\b/i.test(skalaLower)) ||
    isPtCorporation ||
    isGovernmentOrNonProfit;

  return {
    kat,
    kbli,
    isMbg,
    isSpecial,
    isGovernmentOrNonProfit,
    isLargeOrCorporate,
  };
}

function cleanSimValue(rawVal) {
  if (isSpam9(rawVal)) return 0;
  return parseNum(rawVal);
}

function rebalanceAssets(finalOut, curAset, skipAssetRule) {
  const cleanAset = Math.max(0, Math.round(Number(curAset || 0)));
  if (skipAssetRule) return cleanAset;
  const safeOut = Math.max(50000, finalOut);
  const existingRatio = cleanAset > 0 ? safeOut / cleanAset : 0;
  if (cleanAset > 0 && existingRatio >= 0.2 && existingRatio <= 0.4) {
    return cleanAset;
  }
  // Cegah penggelembungan aset tidak masuk akal (>10x lipat dari aset terlapor yang sudah positif)
  if (cleanAset > 0 && existingRatio > 3.5) {
    return cleanAset;
  }
  let targetAset = roundTo50k(safeOut / 0.3);
  if (targetAset <= 0) targetAset = Math.round(safeOut / 0.3);
  let ratioAset = safeOut / Math.max(1, targetAset);
  if (ratioAset < 0.2) {
    targetAset = Math.max(50000, Math.floor(safeOut / 0.28 / 50000) * 50000);
    ratioAset = safeOut / Math.max(1, targetAset);
  } else if (ratioAset > 0.4) {
    targetAset = Math.ceil(safeOut / 0.32 / 50000) * 50000;
    ratioAset = safeOut / Math.max(1, targetAset);
  }
  if (ratioAset < 0.2 || ratioAset > 0.4) {
    targetAset = Math.max(1, Math.round(safeOut / 0.3));
  }
  return Math.round(targetAset);
}

export function auditBusinessMetrics(rec, options = {}) {
  const { kat, kbli, isMbg, isSpecial, isLargeOrCorporate } = classifyEntityScope(rec);
  const forceFull = Boolean(options?.forceFull);
  const effectiveLarge = forceFull ? false : isLargeOrCorporate;
  const hasExplicitTk =
    (rec.total_tk_jk !== undefined && rec.total_tk_jk !== null && rec.total_tk_jk !== "") ||
    (rec.tk_laki !== undefined && rec.tk_laki !== null && rec.tk_laki !== "") ||
    (rec.tk_pr !== undefined && rec.tk_pr !== null && rec.tk_pr !== "");
  const tk = Number(rec.total_tk_jk ?? Number(rec.tk_laki || 0) + Number(rec.tk_pr || 0));
  const explicitZeroWorkers = hasExplicitTk && tk === 0;
  const upah = parseNum(rec.biaya_upah_tahun);
  const prod = parseNum(rec.biaya_produksi_tahun);
  const beli = parseNum(rec.biaya_pembelian_tahun);
  const ops = parseNum(rec.biaya_operasional_tahun);
  const nonOps = parseNum(rec.biaya_non_operasional_tahun);
  const subPeng = upah + prod + beli + ops + nonOps;
  const totPeng = subPeng > 0 ? subPeng : parseNum(rec.total_pengeluaran_tahun);
  const pendUtama = parseNum(rec.pendapatan_utama_tahun);
  const pendLain = parseNum(rec.pendapatan_lain_tahun);
  const subPend = pendUtama + pendLain;
  const totPend = subPend > 0 ? subPend : parseNum(rec.total_pendapatan_tahun);
  const totAset = parseNum(rec.total_aset_tahun);

  const calc = computeNtbValues(kat, pendUtama, pendLain, prod, beli, ops);
  const outputVal = calc.output_val;
  const ntbVal = calc.ntb_val;
  const ref = NTB_RATIO_RANGES[kat] || NTB_RATIO_RANGES.G;
  const skipMikroRatio = isSpecial || isMbg || effectiveLarge;

  const ratioNtb = outputVal > 0 ? ntbVal / outputVal : -1;
  const ratioAset = totAset > 0 ? outputVal / totAset : 0;
  const skipAssetRatio = skipMikroRatio || (!forceFull && totAset > 0 && ratioAset > 3.5);
  const ratioUpah = ntbVal > 0 ? upah / ntbVal : 0;
  const ratioCogs = kat === "G" && pendUtama > 0 ? beli / pendUtama : 0;
  const ratioMbg = totPeng > 0 ? totPend / totPeng : 0;

  const issues = [];
  if (tk >= 10000 || (String(rec.skala_usaha || "").toLowerCase() === "mikro" && tk >= 100)) {
    issues.push(`Jumlah pekerja tidak wajar (${new Intl.NumberFormat("id-ID").format(tk)} orang)`);
  }
  if (totPend <= totPeng && (totPend > 0 || totPeng > 0)) {
    issues.push("Total pengeluaran melebihi total pendapatan");
  }

  if (isMbg) {
    if (totPeng > 0 && (ratioMbg < 1.15 || ratioMbg > 1.2)) {
      issues.push("Perbandingan pendapatan dan biaya usaha katering perlu dicek (115%–120%)");
    }
  } else {
    if (ntbVal < 0 || (kat === "G" && calc.ntb_ipas < 0)) {
      issues.push("Nilai tambah (NTB) negatif");
    }
    if (kat === "G" && prod > beli && prod > 0) {
      issues.push("Pos biaya produksi lebih besar daripada pembelian barang dagangan");
    }
    if (kat === "G" && pendUtama > 0 && (ratioCogs < 0.55 || ratioCogs > 0.9)) {
      issues.push("Porsi pembelian barang dagangan perlu diperiksa");
    }
    if (!isSpecial && outputVal > 0 && (ratioNtb < ref.min - 0.05 || ratioNtb > ref.max + 0.05)) {
      issues.push("Proporsi nilai tambah berada di luar kebiasaan sektor");
    }
    if (!skipAssetRatio && totAset > 0 && (ratioAset < 0.2 || ratioAset > 0.4)) {
      issues.push("Proporsi nilai aset perlu disesuaikan dengan omzet");
    }
    if (explicitZeroWorkers && upah > 0) {
      issues.push("Biaya upah terisi padahal jumlah pekerja bernilai 0");
    } else if (!skipMikroRatio && ntbVal > 0 && upah > 0 && (ratioUpah < 0.4 || ratioUpah > 0.6)) {
      issues.push("Proporsi biaya upah berada di luar kewajaran");
    }
  }

  const spamFields = ["pendapatan_utama_tahun", "biaya_produksi_tahun", "biaya_pembelian_tahun", "biaya_upah_tahun", "total_aset_tahun"]
    .filter((k) => isSpam9(rec[k]));
  if (spamFields.length > 0) issues.push("Terdapat pengisian angka 9 berulang yang tidak valid");

  return {
    output_fasih: outputVal,
    ntb_fasih: ntbVal,
    ntb_ipas: calc.ntb_ipas,
    ratio_ntb: Math.round(ratioNtb * 10000) / 10000,
    ratio_cogs: Math.round(ratioCogs * 10000) / 10000,
    ratio_aset: Math.round(ratioAset * 10000) / 10000,
    ratio_upah: Math.round(ratioUpah * 10000) / 10000,
    ratio_mbg: Math.round(ratioMbg * 10000) / 10000,
    ref_min: ref.min,
    ref_max: ref.max,
    ref_label: ref.label,
    is_special: isSpecial,
    is_mbg: isMbg,
    is_large_corporate: isLargeOrCorporate,
    skip_mikro_ratio: skipMikroRatio,
    skip_asset_ratio: skipAssetRatio,
    issues,
  };
}

export function simulateHealthyFix(payload, options = {}) {
  const { kat, kbli, isMbg, isSpecial, isLargeOrCorporate } = classifyEntityScope(payload);
  const forceFull = Boolean(options?.forceFull);
  const effectiveLarge = forceFull ? false : isLargeOrCorporate;
  const skipMikroRatio = isSpecial || isMbg || effectiveLarge;
  const hasExplicitTk =
    (payload.total_tk_jk !== undefined && payload.total_tk_jk !== null && payload.total_tk_jk !== "") ||
    (payload.total_tk !== undefined && payload.total_tk !== null && payload.total_tk !== "") ||
    (payload.tk_laki !== undefined && payload.tk_laki !== null && payload.tk_laki !== "") ||
    (payload.tk_pr !== undefined && payload.tk_pr !== null && payload.tk_pr !== "");
  const hasSpam9 = [
    payload.pendapatan_utama_tahun,
    payload.pendapatan_lain_tahun,
    payload.biaya_upah_tahun,
    payload.biaya_produksi_tahun,
    payload.biaya_pembelian_tahun,
    payload.biaya_operasional_tahun,
    payload.biaya_non_operasional_tahun,
    payload.total_aset_tahun,
  ].some((v) => isSpam9(v));

  let omzet = cleanSimValue(payload.pendapatan_utama_tahun);
  let pendLain = cleanSimValue(payload.pendapatan_lain_tahun);
  let upah = cleanSimValue(payload.biaya_upah_tahun);
  let prod = cleanSimValue(payload.biaya_produksi_tahun);
  let beli = cleanSimValue(payload.biaya_pembelian_tahun);
  let ops = cleanSimValue(payload.biaya_operasional_tahun);
  let nonOps = cleanSimValue(payload.biaya_non_operasional_tahun);
  let totAset = cleanSimValue(payload.total_aset_tahun);
  const tkSug = suggestRealisticWorkers({
    tkLaki: payload.tk_laki,
    tkPr: payload.tk_pr,
    totalTk: payload.total_tk_jk ?? payload.total_tk,
    skalaUsaha: payload.skala_usaha,
    upah,
  });
  const explicitZeroWorkers = hasExplicitTk && tkSug.total_tk_jk === 0;
  const workers = Math.max(1, Math.min(tkSug.total_tk_jk > 0 ? tkSug.total_tk_jk : 1, 50));

  const notes = [];
  const noteByVar = {};
  const setVarNotes = (keys, text) => {
    for (const k of keys) {
      if (text) noteByVar[k] = text;
    }
  };
  const fmtIntId = (v) => new Intl.NumberFormat("id-ID").format(Math.trunc(Number(v || 0)));

  if (tkSug.changed) {
    const rawTotalTk = Math.trunc(parseNum(payload.total_tk_jk ?? payload.total_tk ?? 0));
    const totalMsg = `Jumlah pekerja tidak wajar (${fmtIntId(rawTotalTk)} orang) disarankan menjadi ${fmtIntId(
      tkSug.total_tk_jk
    )} orang.`;
    notes.push(totalMsg);
    noteByVar.tk_total = totalMsg;
    noteByVar.tk_laki = `Jumlah pekerja laki-laki disesuaikan (dari ${fmtIntId(
      payload.tk_laki
    )} orang menjadi ${fmtIntId(tkSug.tk_laki)} orang) agar wajar sesuai skala usaha.`;
    noteByVar.tk_pr = `Jumlah pekerja perempuan disesuaikan (dari ${fmtIntId(
      payload.tk_pr
    )} orang menjadi ${fmtIntId(tkSug.tk_pr)} orang) agar wajar sesuai skala usaha.`;
  }
  if (hasSpam9) {
    notes.push("Nilai tidak valid (angka 9 berulang) dibersihkan ke 0 sebelum penghitungan.");
    const spamVarMap = {
      pendapatan_utama_tahun: "pendapatan_utama",
      pendapatan_lain_tahun: "pendapatan_lain",
      biaya_upah_tahun: "upah",
      biaya_produksi_tahun: "biaya_produksi",
      biaya_pembelian_tahun: "biaya_pembelian",
      biaya_operasional_tahun: "operasional",
      biaya_non_operasional_tahun: "non_operasional",
      total_aset_tahun: "total_aset",
    };
    for (const [field, vk] of Object.entries(spamVarMap)) {
      if (isSpam9(payload[field])) {
        noteByVar[vk] = "Nilai tidak valid (angka 9 berulang) dibersihkan dan disesuaikan ke nilai wajar usaha.";
      }
    }
  }

  if (isMbg) {
    // Aturan Anomali #4 (MBG/SPPG KBLI 56290): hanya ubah Pendapatan Utama agar Pendapatan/Pengeluaran in [1.15, 1.20];
    // seluruh pengeluaran dan aset dikunci asli.
    const totPeng = upah + prod + beli + ops + nonOps;
    if (totPeng > 0) {
      let targetPend = roundTo50k(totPeng * 1.175);
      let ratio = targetPend / totPeng;
      if (ratio < 1.15 || ratio > 1.2) {
        targetPend = Math.round(totPeng * 1.175);
      }
      omzet = Math.max(0, targetPend - Math.round(pendLain));
      const mbgMsg =
        "Aturan Anomali #4 (MBG 56290): Pendapatan Utama disesuaikan ke rasio 115%–120% dengan biaya & aset tetap asli.";
      notes.push(mbgMsg);
      noteByVar.pendapatan_utama = mbgMsg;
    } else if (omzet <= 0) {
      omzet = roundTo50k(workers * 6000000);
      const mbgEstMsg = "Pendapatan utama MBG diperkirakan dari jumlah pekerja karena pengeluaran masih kosong.";
      notes.push(mbgEstMsg);
      noteByVar.pendapatan_utama = mbgEstMsg;
    }
  } else {
    const ref = NTB_RATIO_RANGES[kat] || NTB_RATIO_RANGES.G;
    const targetRatioNTB = (ref.min + ref.max) / 2;
    const effectiveMin = Math.max(0, ref.min - (ref.min === ref.max ? 0.05 : 0.01));
    const effectiveMax = Math.min(1, ref.max + (ref.min === ref.max ? 0.05 : 0.01));

    // Tahap 1: Swap Pendapatan Utama vs Pendapatan Lainnya
    if ((omzet === 0 && pendLain > 0) || (omzet > 0 && pendLain > 0 && omzet < pendLain)) {
      [omzet, pendLain] = [pendLain, omzet];
      const msg = "Pos Pendapatan Utama dan Pendapatan Lainnya ditukar agar pendapatan utama dominan.";
      notes.push(msg);
      setVarNotes(["pendapatan_utama", "pendapatan_lain"], msg);
    }

    // Tahap 1B: Swap Pembelian vs Produksi (Khusus G) & pembersihan 26.c pada Non-G
    if (kat === "G") {
      if ((beli === 0 && prod > 0) || (prod > 0 && beli > 0 && prod > beli)) {
        [prod, beli] = [beli, prod];
        const msg = "Pos Biaya Pembelian dan Biaya Produksi ditukar sesuai usaha perdagangan.";
        notes.push(msg);
        setVarNotes(["biaya_produksi", "biaya_pembelian"], msg);
      }
    } else if (beli > 0) {
      if (prod === 0) {
        prod = beli;
        beli = 0;
        const msg = "Biaya pembelian (khusus perdagangan) dipindahkan ke Biaya Produksi sesuai sektor.";
        notes.push(msg);
        setVarNotes(["biaya_produksi", "biaya_pembelian"], msg);
      } else {
        beli = 0;
        const msg = "Biaya pembelian ganda (R26c khusus kategori G) dibersihkan menjadi Rp 0 pada sektor non-perdagangan.";
        notes.push(msg);
        noteByVar.biaya_pembelian = msg;
      }
    }

    // Tahap 1C: Swap Operasional vs Non-Operasional
    if ((ops === 0 && nonOps > 0) || (ops > 0 && nonOps > 0 && ops < nonOps)) {
      [ops, nonOps] = [nonOps, ops];
      const msg = "Pos Biaya Operasional dan Non-Operasional ditukar agar biaya operasional lebih besar.";
      notes.push(msg);
      setVarNotes(["operasional", "non_operasional"], msg);
    }

    // Aturan Pekerja = 0 => Upah wajib = 0 (Tahap 4 FASIH Ratio)
    if (explicitZeroWorkers && upah > 0) {
      upah = 0;
      const msg = "Upah dan gaji disesuaikan menjadi Rp 0 karena jumlah pekerja bernilai 0.";
      notes.push(msg);
      noteByVar.upah = msg;
    }

    // Snapshot awal untuk aturan kategori khusus (N, S, L, T, J, H, C16*)
    const initOut = kat === "G" ? Math.max(0, omzet - beli) : Math.max(0, omzet);
    const initNtb = initOut - (prod + ops);
    const initTotPeng = upah + prod + beli + ops + nonOps;
    const isInitiallyDefisit =
      initNtb < 0 || omzet + pendLain <= initTotPeng || (omzet === 0 && initTotPeng > 0);
    const preserveSpecial = isSpecial && !isInitiallyDefisit;

    // Tahap COGS awal (Khusus G)
    if (kat === "G" && omzet > 0 && (beli / omzet < 0.55 || beli / omzet > 0.9)) {
      beli = roundTo50k(omzet * 0.715);
      const msg = "Biaya pembelian barang dagangan disesuaikan ke porsi wajar (COGS 55%–90%).";
      notes.push(msg);
      noteByVar.biaya_pembelian = msg;
    }

    // Pre-estimasi upah proporsional (hanya untuk unit Mikro/UMK non-khusus)
    const estOutPre = kat === "G" ? Math.max(1000000, omzet - beli) : Math.max(1000000, omzet);
    const estNtbPre = estOutPre * targetRatioNTB;
    const evalUpah =
      !skipMikroRatio && upah > 0 && upah > 0.65 * estNtbPre ? roundTo50k(estNtbPre * 0.5) : upah;

    let biayaAntara = prod + ops;
    let totPengEval = evalUpah + prod + beli + ops + nonOps;
    const isPendKosong = omzet === 0 && pendLain === 0;
    const isPengKosong = totPengEval === 0;

    // Tahap 2: Pemeriksaan NTB/Output & Anti-Defisit (Kasus 2.A s.d. 2.D)
    if (isPendKosong && isPengKosong) {
      const genOut = roundTo50k(workers * 6000000);
      const genAntara = roundTo50k(genOut * (1 - targetRatioNTB));
      if (kat === "G") {
        omzet = roundTo50k(genOut / 0.285);
        beli = roundTo50k(omzet * 0.715);
      } else {
        omzet = genOut;
      }
      prod = genAntara;
      notes.push("Pendapatan dan biaya diestimasi proporsional berdasarkan jumlah pekerja karena keduanya masih 0.");
      noteByVar.pendapatan_utama = "Pendapatan utama diestimasi berdasarkan skala pekerja karena masih Rp 0.";
      noteByVar.biaya_produksi = "Biaya produksi diestimasi proporsional mengikuti rasio NTB sektor karena masih Rp 0.";
      if (kat === "G") {
        noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan diestimasi sesuai porsi wajar perdagangan (COGS ~71,5%).";
      }
    } else if (isPendKosong && !isPengKosong) {
      const outFromRatio =
        biayaAntara > 0
          ? biayaAntara / Math.max(0.05, 1 - targetRatioNTB)
          : Math.max(10000000, beli * 0.4, totPengEval * 1.5);
      if (kat === "G") {
        omzet = roundTo50k(outFromRatio / 0.285);
        beli = roundTo50k(omzet * 0.715);
        noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan disesuaikan proporsional dengan pendapatan usaha perdagangan.";
      } else {
        omzet = roundTo50k(outFromRatio);
      }
      if (biayaAntara === 0) {
        const curOutB = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
        prod = roundTo50k(curOutB * (1 - targetRatioNTB));
        noteByVar.biaya_produksi = "Biaya produksi diperkirakan mengikuti acuan rasio biaya antara dan NTB sektor.";
      }
      const msg = "Pendapatan utama dihitung ulang dari struktur biaya agar NTB bernilai wajar.";
      notes.push(msg);
      noteByVar.pendapatan_utama = msg;
    } else if (!isPendKosong && isPengKosong && !preserveSpecial) {
      if (kat === "G") {
        if (beli === 0) {
          beli = roundTo50k(omzet * 0.7);
          noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan diperkirakan mengikuti omzet perdagangan (COGS ~70%).";
        }
        const curOutC = Math.max(50000, omzet - beli);
        prod = roundTo50k(curOutC * (1 - targetRatioNTB));
      } else {
        prod = roundTo50k(Math.max(50000, omzet) * (1 - targetRatioNTB));
      }
      const msg = "Biaya usaha diperkirakan mengikuti omzet dan acuan rasio NTB sektor.";
      notes.push(msg);
      noteByVar.biaya_produksi = "Biaya produksi diperkirakan mengikuti omzet dan acuan rasio NTB sektor.";
    } else if (!preserveSpecial) {
      const curOut = kat === "G" ? Math.max(0, omzet - beli) : Math.max(0, omzet);
      const curNtb = curOut - biayaAntara;
      const curRatio = curOut > 0 ? curNtb / curOut : -1;
      const isDefisit = curNtb < 0 || omzet + pendLain <= totPengEval;
      const needFix = isSpecial
        ? isDefisit
        : curNtb <= 0 || isDefisit || curRatio < effectiveMin || curRatio > effectiveMax;

      if (needFix) {
        if (!isDefisit && curOut > 0 && curRatio > effectiveMax) {
          const neededAntara = roundTo50k(curOut * (1 - targetRatioNTB));
          const extraNeed = Math.max(0, neededAntara - biayaAntara);
          const marginAvail = omzet + pendLain - totPengEval;
          if (extraNeed > 0 && marginAvail > extraNeed + 100000) {
            prod += extraNeed;
            const msg = "Biaya produksi diseimbangkan agar rasio NTB/Output tidak melampaui batas wajar sektor.";
            notes.push(msg);
            noteByVar.biaya_produksi = msg;
          } else {
            const targetOutFix = Math.max(curOut, roundTo50k((evalUpah + nonOps - pendLain + 250000) / Math.max(0.1, targetRatioNTB)));
            if (kat === "G") {
              omzet = roundTo50k(targetOutFix / 0.285);
              beli = roundTo50k(omzet * 0.715);
              noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan diseimbangkan mengikuti omzet dan porsi COGS wajar perdagangan.";
            } else {
              omzet = targetOutFix;
            }
            const newOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
            prod = Math.max(0, roundTo50k(newOut * (1 - targetRatioNTB)) - ops);
            notes.push("Pendapatan dan biaya diseimbangkan mengikuti rasio NTB sektor serta laba positif.");
            noteByVar.pendapatan_utama = "Pendapatan utama disesuaikan agar selisih output/NTB berada di rentang sektor dan laba positif.";
            noteByVar.biaya_produksi = "Biaya produksi disesuaikan agar rasio biaya antara dan NTB/Output sesuai acuan sektor.";
          }
        } else {
          // Cabang 1 (Prioritas Omzet) & Cabang 2 (Failsafe Pengeluaran / Surplus)
          const outFromRatio =
            biayaAntara > 0
              ? biayaAntara / Math.max(0.05, 1 - targetRatioNTB)
              : Math.max(15000000, totPengEval * 1.5);
          let candOmzet = kat === "G" ? roundTo50k(outFromRatio / 0.285) : roundTo50k(outFromRatio);
          let candBeli = kat === "G" ? roundTo50k(candOmzet * 0.715) : beli;
          if (pendLain > 0 && candOmzet < pendLain) {
            candOmzet = roundTo50k(pendLain + 100000);
            if (kat === "G") candBeli = roundTo50k(candOmzet * 0.715);
          }

          const projPeng = evalUpah + prod + candBeli + ops + nonOps;
          if (candOmzet + pendLain > projPeng + 100000) {
            omzet = candOmzet;
            beli = candBeli;
            const calcOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
            const neededAntara = roundTo50k(calcOut * (1 - targetRatioNTB));
            if (prod + ops < neededAntara) {
              const extra = neededAntara - (prod + ops);
              const maxExtra = Math.max(0, omzet + pendLain - (evalUpah + prod + beli + ops + nonOps) - 100000);
              prod += Math.min(extra, roundTo50k(maxExtra));
            }
            notes.push("Pendapatan disesuaikan dari biaya usaha agar NTB bernilai positif dan sesuai rentang sektor.");
            noteByVar.pendapatan_utama = "Pendapatan utama disesuaikan dari struktur biaya agar NTB positif dan sesuai rentang sektor.";
            if (kat === "G") {
              noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan disesuaikan mengikuti omzet baru dan porsi COGS wajar.";
            }
            noteByVar.biaya_produksi = "Biaya produksi disesuaikan agar proporsi biaya antara terhadap output sesuai acuan sektor.";
          } else {
            // Cabang 2: pertahankan omzet (atau naikkan minimal menutup fixed cost) dan sesuaikan pengeluaran antara
            const minSafeOut = Math.max(
              50000,
              Math.ceil((evalUpah + nonOps - pendLain + 250000) / Math.max(0.1, targetRatioNTB))
            );
            const curSafeOut = kat === "G" ? Math.round(omzet * 0.3) : omzet;
            if (curSafeOut < minSafeOut) {
              if (kat === "G") {
                omzet = roundTo50k(minSafeOut / 0.3);
                beli = roundTo50k(omzet * 0.7);
              } else {
                omzet = roundTo50k(minSafeOut);
              }
            } else if (kat === "G") {
              beli = roundTo50k(omzet * 0.7);
            }
            const outC2 = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
            const targetAntaraC2 = roundTo50k(outC2 * (1 - targetRatioNTB));
            if (ops > targetAntaraC2) {
              ops = roundTo50k(targetAntaraC2 * 0.2);
              noteByVar.operasional = "Biaya operasional diturunkan proporsional agar total biaya antara tidak melebihi batas wajar.";
            }
            prod = Math.max(0, targetAntaraC2 - ops);
            notes.push("Struktur pendapatan dan biaya antara diseimbangkan agar NTB sesuai sektor tanpa defisit.");
            noteByVar.pendapatan_utama = "Pendapatan utama disesuaikan agar menutup biaya tetap dan menghasilkan NTB positif.";
            if (kat === "G") {
              noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan disesuaikan ke porsi wajar perdagangan (COGS ~70%).";
            }
            noteByVar.biaya_produksi = "Biaya produksi diseimbangkan agar rasio NTB/Output berada di rentang acuan sektor tanpa defisit.";
          }
        }
      }
    }

    // Jaminan surplus akhir sebelum Tahap 3 (Aset) dan Tahap 4 (Upah) agar tidak mengubah omzet belakangan
    biayaAntara = prod + ops;
    const preCheckOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
    const preCheckTotPeng = evalUpah + prod + beli + ops + nonOps;
    if (!preserveSpecial && omzet + pendLain <= preCheckTotPeng) {
      const denom = Math.max(0.1, targetRatioNTB * (kat === "G" ? 0.3 : 1));
      const safeOmzet = roundTo50k(Math.max(omzet, (evalUpah + nonOps - pendLain + 250000) / denom));
      omzet = Math.max(omzet, safeOmzet);
      if (kat === "G") {
        beli = roundTo50k(omzet * 0.7);
        noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan disesuaikan mengikuti omzet agar usaha tetap surplus.";
      }
      const safeOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
      const targetAntara = roundTo50k(safeOut * (1 - targetRatioNTB));
      if (ops > targetAntara) {
        ops = roundTo50k(targetAntara * 0.2);
        noteByVar.operasional = "Biaya operasional disesuaikan proporsional untuk menjaga surplus laba bersih.";
      }
      prod = Math.max(0, targetAntara - ops);
      notes.push("Omzet dan biaya disesuaikan proporsional untuk menjaga surplus laba bersih.");
      noteByVar.pendapatan_utama = "Pendapatan utama disesuaikan proporsional untuk menjaga surplus laba bersih dan NTB positif.";
      noteByVar.biaya_produksi = "Biaya produksi disesuaikan proporsional mengikuti rasio biaya antara sektor dan laba bersih.";
    }

    // Tahap 3: Output / Total Aset (20% - 40%) khusus Mikro/UMK non-khusus dan tanpa penggelembungan ekstrim
    const finalOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
    const prevAset = totAset;
    const skipAssetRule = preserveSpecial || effectiveLarge;
    totAset = rebalanceAssets(finalOut, totAset, skipAssetRule);
    if (totAset !== prevAset) {
      const asetMsg = "Perkiraan total aset disesuaikan mengikuti kewajaran rasio Output/Aset (20%–40%).";
      notes.push(asetMsg);
      noteByVar.total_aset = asetMsg;
    }

    // Tahap 4: Upah / NTB (40% - 60%) khusus unit Mikro/UMK dengan pekerja dibayar
    const finalNtb = Math.max(50000, finalOut - (prod + ops));
    if (!skipMikroRatio && !explicitZeroWorkers && upah > 0 && (upah / finalNtb < 0.4 || upah / finalNtb > 0.6)) {
      let targetUpah = roundTo50k(finalNtb * 0.5);
      if (targetUpah <= 0 || targetUpah / finalNtb < 0.4 || targetUpah / finalNtb > 0.6) {
        targetUpah = Math.round(finalNtb * 0.5);
      }
      const otherExp = beli + prod + ops + nonOps;
      const maxAllowedUpah = omzet + pendLain - otherExp - 100000;
      if (targetUpah > maxAllowedUpah) {
        if (maxAllowedUpah >= finalNtb * 0.4) {
          upah = roundTo50k(maxAllowedUpah);
        } else {
          upah = targetUpah;
          const denom = Math.max(0.1, targetRatioNTB * (kat === "G" ? 0.3 : 1));
          omzet = roundTo50k(Math.max(omzet, (upah + nonOps - pendLain + 250000) / denom));
          if (kat === "G") {
            beli = roundTo50k(omzet * 0.7);
            noteByVar.biaya_pembelian = "Biaya pembelian barang dagangan disesuaikan ulang mengikuti omzet dan kewajaran biaya upah.";
          }
          const adjOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
          const adjAntara = roundTo50k(adjOut * (1 - targetRatioNTB));
          if (ops > adjAntara) {
            ops = roundTo50k(adjAntara * 0.2);
            noteByVar.operasional = "Biaya operasional disesuaikan proporsional agar rasio biaya antara & upah seimbang.";
          }
          prod = Math.max(0, adjAntara - ops);
          const adjNtb = Math.max(50000, adjOut - (prod + ops));
          upah = roundTo50k(adjNtb * 0.5);
          const prevAsetT4 = totAset;
          totAset = rebalanceAssets(adjOut, totAset, skipAssetRule);
          if (totAset !== prevAsetT4) {
            noteByVar.total_aset = "Perkiraan total aset disesuaikan mengikuti kewajaran rasio Output/Aset (20%–40%).";
          }
          noteByVar.pendapatan_utama = "Pendapatan utama disesuaikan untuk mendukung kewajaran porsi upah terhadap NTB (40%–60%).";
          noteByVar.biaya_produksi = "Biaya produksi disesuaikan agar rasio NTB/Output dan biaya upah tetap seimbang.";
        }
      } else {
        upah = targetUpah;
      }
      const upahMsg = "Perkiraan biaya upah disesuaikan ke porsi wajar (40%–60% NTB).";
      notes.push(upahMsg);
      noteByVar.upah = upahMsg;
    }

    // Sentuhan akhir kecil bila biaya antara perlu menjaga NTB ratio persis dalam toleransi setelah pembulatan 50rb
    const endOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
    const endNtb = endOut - (prod + ops);
    if (!preserveSpecial && endOut > 0 && (endNtb / endOut < ref.min - 0.04 || endNtb / endOut > ref.max + 0.04)) {
      const exactAntara = Math.round(endOut * (1 - targetRatioNTB));
      prod = Math.max(0, exactAntara - ops);
      const prevAsetEnd = totAset;
      totAset = rebalanceAssets(endOut, totAset, skipAssetRule);
      if (!noteByVar.biaya_produksi) {
        noteByVar.biaya_produksi = "Biaya produksi disesuaikan agar rasio NTB/Output tepat berada di rentang acuan sektor.";
      }
      if (totAset !== prevAsetEnd) {
        noteByVar.total_aset = "Perkiraan total aset disesuaikan mengikuti kewajaran rasio Output/Aset (20%–40%).";
      }
    }
    void preCheckOut;
  }

  const totPeng = upah + prod + beli + ops + nonOps;
  const totPend = omzet + pendLain;

  const simulated = {
    kategori: kat,
    kbli_akhir: kbli,
    skala_usaha: payload.skala_usaha || "",
    ub_umkm: payload.ub_umkm || "",
    badan_usaha_value: payload.badan_usaha_value || "",
    nama_usaha: payload.nama_usaha || "",
    is_macro_tabulasi: Boolean(payload.is_macro_tabulasi),
    ...(hasExplicitTk || tkSug.changed
      ? {
          tk_laki: tkSug.tk_laki,
          tk_pr: tkSug.tk_pr,
          total_tk_jk: tkSug.total_tk_jk,
        }
      : {}),
    pendapatan_utama_tahun: Math.round(omzet),
    pendapatan_lain_tahun: Math.round(pendLain),
    total_pendapatan_tahun: Math.round(totPend),
    biaya_upah_tahun: Math.round(upah),
    biaya_produksi_tahun: Math.round(prod),
    biaya_pembelian_tahun: Math.round(beli),
    biaya_operasional_tahun: Math.round(ops),
    biaya_non_operasional_tahun: Math.round(nonOps),
    total_pengeluaran_tahun: Math.round(totPeng),
    total_aset_tahun: Math.round(totAset),
  };
  simulated.audit = auditBusinessMetrics(simulated, { forceFull });
  simulated.notes = notes;
  simulated.note_by_var = noteByVar;
  return simulated;
}

export function getChangedSuggestionVars(orig = {}, sim = null) {
  if (!sim || typeof sim !== "object") return [];
  const mapping = [
    ["tk_laki", "tk_laki"],
    ["tk_pr", "tk_pr"],
    ["tk_total", "total_tk_jk"],
    ["pendapatan_utama", "pendapatan_utama_tahun"],
    ["pendapatan_lain", "pendapatan_lain_tahun"],
    ["biaya_pembelian", "biaya_pembelian_tahun"],
    ["biaya_produksi", "biaya_produksi_tahun"],
    ["operasional", "biaya_operasional_tahun"],
    ["non_operasional", "biaya_non_operasional_tahun"],
    ["upah", "biaya_upah_tahun"],
    ["total_aset", "total_aset_tahun"],
  ];
  return mapping
    .filter(([, field]) => Math.round(Number(orig[field] || 0)) !== Math.round(Number(sim[field] || 0)))
    .map(([vk]) => vk);
}

/** Maps a Konfirmasi Data questionnaire variable label (UMKM/UB) to canonical simulation key. */
export function resolveEkstrimVarKeyFromLabel(variabel = "") {
  const v = String(variabel || "").toLowerCase();
  if (!v) return "";
  if (v.includes("r24a1") || v.includes("r20a") || v.includes("pekerja laki")) return "tk_laki";
  if (v.includes("r24b1") || v.includes("r20b") || v.includes("pekerja perempuan")) return "tk_pr";
  if (v.includes("r24c1") || v.includes("r20c") || v.includes("total pekerja")) return "tk_total";
  if (v.includes("r26a") || v.includes("r22a") || v.includes("upah dan gaji")) return "upah";
  if (v.includes("r26b") || v.includes("r22b") || v.includes("biaya produksi")) return "biaya_produksi";
  if (v.includes("r26c") || v.includes("r22c") || v.includes("pembelian barang")) return "biaya_pembelian";
  if (v.includes("r26e") || v.includes("r22e") || v.includes("nonoperasional")) return "non_operasional";
  if (v.includes("r26d") || v.includes("r22d") || v.includes("biaya operasional")) return "operasional";
  if (v.includes("r26f") || v.includes("r22f") || v.includes("total pengeluaran")) return "total_pengeluaran";
  if (v.includes("r27a") || v.includes("r23a") || v.includes("nilai produksi/penjualan/pendapatan barang")) return "pendapatan_utama";
  if (v.includes("r27b") || v.includes("r23b") || v.includes("pendapatan lainnya")) return "pendapatan_lain";
  if (v.includes("r27c") || v.includes("r23c") || v.includes("total nilai produksi")) return "total_pendapatan";
  if (v.includes("r28a") || v.includes("r24a") || v.includes("tanah dan bangunan")) return "aset_tanah";
  if (v.includes("r28b") || v.includes("r24b") || v.includes("selain tanah")) return "aset_lain";
  if (v.includes("r28c") || v.includes("r24c") || v.includes("total aset")) return "total_aset";
  if (v.includes("r13g") || v.includes("r9g") || v.includes("kode kbli")) return "kbli";
  if (v.includes("r13h") || v.includes("r9h") || v.includes("kategori lapangan usaha")) return "kategori";
  return "";
}

const WORKER_VAR_KEYS = new Set(["tk_laki", "tk_pr", "tk_total"]);

function hasWrongVariableLeak(vk = "", text = "") {
  const lower = String(text || "").toLowerCase().trim();
  if (!lower) return true;
  if (/^penyesuaian (kewajaran data usaha|data usaha skala besar \(ub\))\.?$/i.test(lower)) return true;

  const isWorkerCountNote =
    lower.includes("jumlah pekerja tidak wajar") ||
    /\(\s*[\d.,]+\s*orang\s*\)\s*disarankan menjadi/i.test(lower);
  if (isWorkerCountNote && !WORKER_VAR_KEYS.has(vk)) return true;

  const isAssetRatioNote = lower.includes("output/aset") || lower.includes("total aset");
  if (isAssetRatioNote && !["total_aset", "aset_tanah", "aset_lain"].includes(vk)) return true;

  const isUpahNote = lower.includes("biaya upah") || lower.includes("40%–60% ntb") || lower.includes("40%-60% ntb");
  if (isUpahNote && vk !== "upah") return true;

  const isCogsNote = lower.includes("cogs") || lower.includes("26.c") || lower.includes("26c") || lower.includes("pembelian barang dagangan");
  if (isCogsNote && vk !== "biaya_pembelian" && vk !== "biaya_produksi") return true;

  return false;
}

/** Detects whether a Kolom M description is missing, generic boilerplate, or clearly mismatched to its variable. */
export function isKonfirmasiDeskripsiMismatch(variabelOrKey = "", deskripsi = "") {
  const resolved = resolveEkstrimVarKeyFromLabel(variabelOrKey);
  const vk = resolved || variabelOrKey;
  const text = String(deskripsi || "").replace(/^#DC_\d{2}:\s*/i, "").trim();
  if (hasWrongVariableLeak(vk, text)) return true;

  const lower = text.toLowerCase();
  if (vk === "total_aset" && !lower.includes("aset") && !lower.includes("angka 9")) return true;
  if (vk === "upah" && !lower.includes("upah") && !lower.includes("gaji") && !lower.includes("angka 9")) return true;
  if (vk === "biaya_pembelian" && !lower.includes("pembelian") && !lower.includes("cogs") && !lower.includes("26.c") && !lower.includes("26c") && !lower.includes("angka 9")) return true;
  if (vk === "biaya_produksi" && !lower.includes("produksi") && !lower.includes("biaya") && !lower.includes("angka 9")) return true;
  if (vk === "pendapatan_utama" && !lower.includes("pendapatan") && !lower.includes("omzet") && !lower.includes("angka 9")) return true;
  if (vk === "operasional" && !lower.includes("operasional") && !lower.includes("biaya") && !lower.includes("angka 9")) return true;
  if (vk === "non_operasional" && !lower.includes("non-operasional") && !lower.includes("nonoperasional") && !lower.includes("angka 9")) return true;
  if (WORKER_VAR_KEYS.has(vk) && !lower.includes("pekerja") && !lower.includes("orang")) return true;

  return false;
}

/**
 * Generates a strictly variable-relevant Kolom M ("Deskripsi Usulan") string for Konfirmasi Data rows.
 * Prevents single summary notes (e.g., abnormal worker count) from leaking onto unrelated financial rows.
 */
export function buildEkstrimVariableDeskripsi({
  varKey = "",
  variabel = "",
  origRec = {},
  sim = null,
  origVal = null,
  nextVal = null,
  customNote = "",
} = {}) {
  const vk = varKey || resolveEkstrimVarKeyFromLabel(variabel);
  const kat = normalizeCategory(origRec?.kategori || sim?.kategori);
  const fmtInt = (v) => new Intl.NumberFormat("id-ID").format(Math.trunc(Number(v || 0)));
  const fmtMoney = (v) => `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(Number(v || 0)))}`;
  const hasNumOrig = origVal !== null && origVal !== undefined && origVal !== "" && Number.isFinite(Number(origVal));
  const hasNumNext = nextVal !== null && nextVal !== undefined && nextVal !== "" && Number.isFinite(Number(nextVal));
  const nOrig = hasNumOrig ? Math.round(Number(origVal)) : null;
  const nNext = hasNumNext ? Math.round(Number(nextVal)) : null;
  const cleanedCustom = String(customNote || "").replace(/^#DC_\d{2}:\s*/i, "").trim();

  let baseDesc = "";
  const simNote = sim?.note_by_var?.[vk];
  if (simNote && !isKonfirmasiDeskripsiMismatch(vk || variabel, simNote)) {
    baseDesc = simNote;
  } else if (vk === "tk_total") {
    if (nOrig !== null && nNext !== null && (nOrig >= 100 || isSpam9(nOrig))) {
      baseDesc = `Jumlah pekerja tidak wajar (${fmtInt(nOrig)} orang) disarankan menjadi ${fmtInt(nNext)} orang.`;
    } else if (nNext !== null) {
      baseDesc = `Penyesuaian total pekerja menjadi ${fmtInt(nNext)} orang agar sesuai jumlah pekerja laki-laki dan perempuan.`;
    } else {
      baseDesc = "Penyesuaian total pekerja agar wajar sesuai skala usaha.";
    }
  } else if (vk === "tk_laki") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Jumlah pekerja laki-laki disesuaikan (dari ${fmtInt(nOrig)} orang menjadi ${fmtInt(nNext)} orang) agar wajar sesuai skala usaha.`
        : "Penyesuaian jumlah pekerja laki-laki agar wajar sesuai skala usaha.";
  } else if (vk === "tk_pr") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Jumlah pekerja perempuan disesuaikan (dari ${fmtInt(nOrig)} orang menjadi ${fmtInt(nNext)} orang) agar wajar sesuai skala usaha.`
        : "Penyesuaian jumlah pekerja perempuan agar wajar sesuai skala usaha.";
  } else if (vk === "pendapatan_utama") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian pendapatan utama usaha (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar NTB bernilai positif dan sesuai rentang kewajaran sektor.`
        : "Penyesuaian pendapatan utama usaha agar NTB bernilai positif dan sesuai rentang kewajaran sektor.";
  } else if (vk === "pendapatan_lain") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian pendapatan lainnya (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar struktur pendapatan utama dan lainnya proporsional.`
        : "Penyesuaian pendapatan lainnya agar struktur pendapatan usaha proporsional.";
  } else if (vk === "total_pendapatan") {
    baseDesc =
      nNext !== null
        ? `Penyesuaian total pendapatan usaha menjadi ${fmtMoney(nNext)} mengikuti penjumlahan pendapatan utama dan pendapatan lainnya.`
        : "Penyesuaian total pendapatan usaha mengikuti penjumlahan rincian pendapatan.";
  } else if (vk === "biaya_produksi") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian biaya produksi (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar proporsi biaya antara dan rasio NTB/Output sesuai acuan sektor.`
        : "Penyesuaian biaya produksi agar proporsi biaya antara dan rasio NTB/Output sesuai acuan sektor.";
  } else if (vk === "biaya_pembelian") {
    if (nOrig !== null && nNext !== null && nNext === 0 && nOrig > 0 && kat && kat !== "G") {
      baseDesc = `Biaya pembelian barang yang terjual (khusus sektor perdagangan/G) disesuaikan dari ${fmtMoney(nOrig)} menjadi Rp 0 pada sektor non-perdagangan.`;
    } else if (kat === "G" && nOrig !== null && nNext !== null) {
      baseDesc = `Penyesuaian biaya pembelian barang dagangan (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar porsi COGS (55%–90%) dan NTB perdagangan wajar.`;
    } else if (nOrig !== null && nNext !== null) {
      baseDesc = `Penyesuaian biaya pembelian barang yang terjual (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar struktur biaya dan rasio NTB/Output wajar.`;
    } else {
      baseDesc = "Penyesuaian biaya pembelian barang yang terjual agar struktur biaya usaha wajar.";
    }
  } else if (vk === "operasional") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian biaya operasional (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar struktur biaya antara dan operasional proporsional.`
        : "Penyesuaian biaya operasional agar struktur biaya usaha proporsional.";
  } else if (vk === "non_operasional") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian biaya nonoperasional (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) agar pos biaya operasional dominan dan wajar.`
        : "Penyesuaian biaya nonoperasional agar struktur biaya usaha wajar.";
  } else if (vk === "upah") {
    if (nOrig !== null && nNext !== null && nNext === 0 && nOrig > 0) {
      baseDesc = `Biaya upah dan gaji pegawai disesuaikan dari ${fmtMoney(nOrig)} menjadi Rp 0 karena usaha berpekerja 0 (tanpa upah dibayar).`;
    } else if (nOrig !== null && nNext !== null) {
      baseDesc = `Penyesuaian biaya upah dan gaji pegawai (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) mengikuti proporsi wajar terhadap NTB (40%–60%).`;
    } else {
      baseDesc = "Penyesuaian biaya upah dan gaji pegawai mengikuti proporsi wajar terhadap NTB (40%–60%).";
    }
  } else if (vk === "total_pengeluaran") {
    baseDesc =
      nNext !== null
        ? `Penyesuaian total pengeluaran menjadi ${fmtMoney(nNext)} mengikuti penjumlahan komponen biaya usaha.`
        : "Penyesuaian total pengeluaran mengikuti penjumlahan komponen biaya usaha.";
  } else if (vk === "total_aset" || vk === "aset_tanah" || vk === "aset_lain") {
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian nilai total aset (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) mengikuti kewajaran rasio Output/Aset (20%–40%).`
        : "Penyesuaian nilai aset usaha mengikuti kewajaran rasio Output/Aset (20%–40%).";
  } else {
    const varTitle = String(variabel || vk || "rincian usaha").trim();
    baseDesc =
      nOrig !== null && nNext !== null
        ? `Penyesuaian ${varTitle} (dari ${fmtMoney(nOrig)} menjadi ${fmtMoney(nNext)}) sesuai kewajaran usaha.`
        : `Penyesuaian ${varTitle} sesuai kewajaran data usaha.`;
  }

  if (
    cleanedCustom &&
    !hasWrongVariableLeak(vk, cleanedCustom) &&
    !baseDesc.toLowerCase().includes(cleanedCustom.toLowerCase())
  ) {
    return `${baseDesc} Catatan: ${cleanedCustom}`;
  }
  return baseDesc;
}

export async function parseEkstrimWorkbook(arrayBuffer, satkerFilter = SATKER_CODE) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws = wb.getWorksheet(1);
  const sheetColWidth = Math.max(ws.columnCount || 0, ws.actualColumnCount || 0, 80);

  let headerRowNum = null;
  let idx = {};
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (headerRowNum) return;
    const cols = [];
    for (let c = 1; c <= sheetColWidth; c += 1) cols.push(String(unwrapCell(row.getCell(c).value) ?? "").trim());
    if (cols.includes("assignment_id") || cols.includes("id_assignment")) {
      headerRowNum = rowNumber;
      cols.forEach((h, i) => {
        if (h) idx[h] = i;
      });
    }
  });

  if (!headerRowNum) {
    return {
      summary: { engine_version: EKSTRIM_ENGINE_VERSION, total_file: 0, total_3206: 0, with_issues: 0 },
      records: [],
    };
  }

  const records = [];
  let totalFile = 0;
  const maxCol = Math.max(sheetColWidth, ...Object.values(idx).map((x) => x + 1));

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber <= headerRowNum) return;
    const vals = [];
    for (let c = 1; c <= maxCol; c += 1) vals.push(unwrapCell(row.getCell(c).value));
    if (!vals.some((v) => v !== null && String(v).trim() !== "")) return;
    totalFile += 1;

    const getCol = (name) => (name in idx ? vals[idx[name]] : null);
    const lvl2 = String(getCol("level_2_full_code") ?? "").trim();
    const cid = String(getCol("code_identity") ?? "").trim();
    if (satkerFilter && lvl2 !== satkerFilter && !cid.startsWith(satkerFilter)) return;

    const aid = String(getCol("assignment_id") ?? getCol("id_assignment") ?? "").trim();
    const idx1 = String(getCol("index1") ?? getCol("index_1") ?? "").trim();
    const kbli = normalizeKbli(getCol("kbli_akhir") ?? getCol("kode_kbli"));
    let kat = normalizeCategory(getCol("kategori"));
    const mItem = kbli ? getMasterKbliItem(kbli) : null;
    if (!kat && mItem) kat = mItem.kategori;

    const skala = String(getCol("skala_usaha") ?? "").trim();
    const sumber = String(getCol("sumber_data") ?? "").trim();
    const rec = {
      row_key: `${aid}|${idx1}`,
      assignment_id: aid,
      index1: idx1,
      code_identity: cid,
      kecamatan: String(getCol("kecamatan") ?? getCol("nm_kec") ?? getCol("nmkec") ?? "").trim(),
      desa: String(getCol("desa") ?? getCol("kelurahan") ?? getCol("nmdesa") ?? "").trim(),
      sls: String(getCol("sls") ?? getCol("nmsls") ?? "").trim(),
      sub_sls: String(getCol("sub_sls") ?? "").trim(),
      nama_usaha: String(getCol("nama_usaha") ?? "").trim(),
      level_2_full_code: lvl2 || satkerFilter,
      kategori: kat,
      kbli_akhir: kbli,
      judul_kbli: mItem ? mItem.judul : "",
      sumber_data: sumber,
      skala_usaha: skala,
      badan_usaha_value: String(getCol("badan_usaha_value") ?? "").trim(),
      ub_umkm: detectUbUmkm(cid, skala, sumber),
      tk_laki: Math.trunc(parseNum(getCol("tk_laki"))),
      tk_pr: Math.trunc(parseNum(getCol("tk_pr"))),
      total_tk_jk: Math.trunc(parseNum(getCol("total_tk_jk"))),
      pendapatan_utama_tahun: parseNum(getCol("pendapatan_utama_tahun")),
      pendapatan_lain_tahun: parseNum(getCol("pendapatan_lain_tahun")),
      total_pendapatan_tahun: parseNum(getCol("total_pendapatan_tahun")),
      biaya_upah_tahun: parseNum(getCol("biaya_upah_tahun")),
      biaya_produksi_tahun: parseNum(getCol("biaya_produksi_tahun")),
      biaya_pembelian_tahun: parseNum(getCol("biaya_pembelian_tahun")),
      biaya_operasional_tahun: parseNum(getCol("biaya_operasional_tahun")),
      biaya_non_operasional_tahun: parseNum(getCol("biaya_non_operasional_tahun")),
      total_pengeluaran_tahun: parseNum(getCol("total_pengeluaran_tahun")),
      total_aset_tahun: parseNum(getCol("total_aset_tahun")),
    };
    rec.audit = auditBusinessMetrics(rec);
    rec.suggestion = simulateHealthyFix(rec);
    const routing = routeKbliToPjkSheet(kat, kbli);
    rec.suggested_pjk_sheet = routing.sheet;
    rec.routing_warning = routing.warning;
    records.push(rec);
  });

  return {
    summary: {
      engine_version: EKSTRIM_ENGINE_VERSION,
      total_file: totalFile,
      total_3206: records.length,
      with_issues: records.filter((r) => r.audit.issues.length > 0).length,
    },
    records,
  };
}
