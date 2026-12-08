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
  if (tkSug.changed) {
    notes.push(
      `Jumlah pekerja tidak wajar (${new Intl.NumberFormat("id-ID").format(
        Math.trunc(parseNum(payload.total_tk_jk ?? payload.total_tk ?? 0))
      )} orang) disarankan menjadi ${new Intl.NumberFormat("id-ID").format(tkSug.total_tk_jk)} orang.`
    );
  }
  if (hasSpam9) {
    notes.push("Nilai tidak valid (angka 9 berulang) dibersihkan ke 0 sebelum penghitungan.");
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
      notes.push("Aturan Anomali #4 (MBG 56290): Pendapatan Utama disesuaikan ke rasio 115%–120% dengan biaya & aset tetap asli.");
    } else if (omzet <= 0) {
      omzet = roundTo50k(workers * 6000000);
      notes.push("Pendapatan MBG diperkirakan dari jumlah pekerja karena pengeluaran masih kosong.");
    }
  } else {
    const ref = NTB_RATIO_RANGES[kat] || NTB_RATIO_RANGES.G;
    const targetRatioNTB = (ref.min + ref.max) / 2;
    const effectiveMin = Math.max(0, ref.min - (ref.min === ref.max ? 0.05 : 0.01));
    const effectiveMax = Math.min(1, ref.max + (ref.min === ref.max ? 0.05 : 0.01));

    // Tahap 1: Swap Pendapatan Utama vs Pendapatan Lainnya
    if ((omzet === 0 && pendLain > 0) || (omzet > 0 && pendLain > 0 && omzet < pendLain)) {
      [omzet, pendLain] = [pendLain, omzet];
      notes.push("Pos Pendapatan Utama dan Pendapatan Lainnya ditukar agar pendapatan utama dominan.");
    }

    // Tahap 1B: Swap Pembelian vs Produksi (Khusus G) & pembersihan 26.c pada Non-G
    if (kat === "G") {
      if ((beli === 0 && prod > 0) || (prod > 0 && beli > 0 && prod > beli)) {
        [prod, beli] = [beli, prod];
        notes.push("Pos Biaya Pembelian dan Biaya Produksi ditukar sesuai usaha perdagangan.");
      }
    } else if (beli > 0) {
      if (prod === 0) {
        prod = beli;
        beli = 0;
        notes.push("Biaya pembelian (khusus perdagangan) dipindahkan ke Biaya Produksi sesuai sektor.");
      } else {
        beli = 0;
        notes.push("Biaya pembelian ganda (26.c khusus kategori G) dibersihkan pada sektor non-perdagangan.");
      }
    }

    // Tahap 1C: Swap Operasional vs Non-Operasional
    if ((ops === 0 && nonOps > 0) || (ops > 0 && nonOps > 0 && ops < nonOps)) {
      [ops, nonOps] = [nonOps, ops];
      notes.push("Pos Biaya Operasional dan Non-Operasional ditukar agar biaya operasional lebih besar.");
    }

    // Aturan Pekerja = 0 => Upah wajib = 0 (Tahap 4 FASIH Ratio)
    if (explicitZeroWorkers && upah > 0) {
      upah = 0;
      notes.push("Upah dan gaji disesuaikan menjadi Rp 0 karena jumlah pekerja bernilai 0.");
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
      notes.push("Biaya pembelian barang dagangan disesuaikan ke porsi wajar (COGS 55%–90%).");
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
    } else if (isPendKosong && !isPengKosong) {
      const outFromRatio =
        biayaAntara > 0
          ? biayaAntara / Math.max(0.05, 1 - targetRatioNTB)
          : Math.max(10000000, beli * 0.4, totPengEval * 1.5);
      if (kat === "G") {
        omzet = roundTo50k(outFromRatio / 0.285);
        beli = roundTo50k(omzet * 0.715);
      } else {
        omzet = roundTo50k(outFromRatio);
      }
      if (biayaAntara === 0) {
        const curOutB = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
        prod = roundTo50k(curOutB * (1 - targetRatioNTB));
      }
      notes.push("Pendapatan utama dihitung ulang dari struktur biaya agar NTB bernilai wajar.");
    } else if (!isPendKosong && isPengKosong && !preserveSpecial) {
      if (kat === "G") {
        if (beli === 0) beli = roundTo50k(omzet * 0.7);
        const curOutC = Math.max(50000, omzet - beli);
        prod = roundTo50k(curOutC * (1 - targetRatioNTB));
      } else {
        prod = roundTo50k(Math.max(50000, omzet) * (1 - targetRatioNTB));
      }
      notes.push("Biaya usaha diperkirakan mengikuti omzet dan acuan rasio NTB sektor.");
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
            notes.push("Biaya produksi diseimbangkan agar rasio NTB/Output tidak melampaui batas wajar sektor.");
          } else {
            const targetOutFix = Math.max(curOut, roundTo50k((evalUpah + nonOps - pendLain + 250000) / Math.max(0.1, targetRatioNTB)));
            if (kat === "G") {
              omzet = roundTo50k(targetOutFix / 0.285);
              beli = roundTo50k(omzet * 0.715);
            } else {
              omzet = targetOutFix;
            }
            const newOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
            prod = Math.max(0, roundTo50k(newOut * (1 - targetRatioNTB)) - ops);
            notes.push("Pendapatan dan biaya diseimbangkan mengikuti rasio NTB sektor serta laba positif.");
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
            }
            prod = Math.max(0, targetAntaraC2 - ops);
            notes.push("Struktur pendapatan dan biaya antara diseimbangkan agar NTB sesuai sektor tanpa defisit.");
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
      if (kat === "G") beli = roundTo50k(omzet * 0.7);
      const safeOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
      const targetAntara = roundTo50k(safeOut * (1 - targetRatioNTB));
      if (ops > targetAntara) ops = roundTo50k(targetAntara * 0.2);
      prod = Math.max(0, targetAntara - ops);
      notes.push("Omzet dan biaya disesuaikan proporsional untuk menjaga surplus laba bersih.");
    }

    // Tahap 3: Output / Total Aset (20% - 40%) khusus Mikro/UMK non-khusus dan tanpa penggelembungan ekstrim
    const finalOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
    const prevAset = totAset;
    const skipAssetRule = preserveSpecial || effectiveLarge;
    totAset = rebalanceAssets(finalOut, totAset, skipAssetRule);
    if (totAset !== prevAset) {
      notes.push("Perkiraan total aset disesuaikan mengikuti rasio Output/Aset (20%–40%).");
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
          if (kat === "G") beli = roundTo50k(omzet * 0.7);
          const adjOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
          const adjAntara = roundTo50k(adjOut * (1 - targetRatioNTB));
          if (ops > adjAntara) ops = roundTo50k(adjAntara * 0.2);
          prod = Math.max(0, adjAntara - ops);
          const adjNtb = Math.max(50000, adjOut - (prod + ops));
          upah = roundTo50k(adjNtb * 0.5);
          totAset = rebalanceAssets(adjOut, totAset, skipAssetRule);
        }
      } else {
        upah = targetUpah;
      }
      notes.push("Perkiraan biaya upah disesuaikan ke porsi wajar (40%–60% NTB).");
    }

    // Sentuhan akhir kecil bila biaya antara perlu menjaga NTB ratio persis dalam toleransi setelah pembulatan 50rb
    const endOut = kat === "G" ? Math.max(50000, omzet - beli) : Math.max(50000, omzet);
    const endNtb = endOut - (prod + ops);
    if (!preserveSpecial && endOut > 0 && (endNtb / endOut < ref.min - 0.04 || endNtb / endOut > ref.max + 0.04)) {
      const exactAntara = Math.round(endOut * (1 - targetRatioNTB));
      prod = Math.max(0, exactAntara - ops);
      totAset = rebalanceAssets(endOut, totAset, skipAssetRule);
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

  if (!headerRowNum) return { summary: { total_file: 0, total_3206: 0, with_issues: 0 }, records: [] };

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
      total_file: totalFile,
      total_3206: records.length,
      with_issues: records.filter((r) => r.audit.issues.length > 0).length,
    },
    records,
  };
}
