import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";

import {
  detectInputKindByFilename,
  EXPORT_DUPLICATE_WARN_HOURS,
  IPAS_ONEDRIVE_URL,
  SE2026_PORTAL_LINKS,
} from "../src/lib/engines/constants.js";
import {
  buildExportFileName,
  canActorManageBatch,
  classifyBatchItems,
  collectCurrentExportItems,
  findLatestDisetorBatch,
  findNewerPendingBatch,
  findRecentPendingBatch,
  sha256Hex,
} from "../src/lib/exportBatchUtils.js";
import { normalizeKbli, routeKbliToPjkSheet } from "../src/lib/engines/common.js";
import { formatKbliKonfirmasiDeskripsi, inferPreferredCategory, searchMasterKbli, searchMasterKbliMulti } from "../src/lib/engines/kbliMaster.js";
import {
  KBLI_ENGINE_VERSION,
  parseKbliWorkbook,
  exportVerifiedKbliBuffer,
  repairKbliWorkbookBufferIfNeeded,
  sanitizeKbliAssignmentId,
} from "../src/lib/engines/kbliEngine.js";
import {
  buildDefaultIpasRule,
  buildEkstrimVariableDeskripsi,
  getChangedSuggestionVars,
  isKonfirmasiDeskripsiMismatch,
  parseNtbWorkbook,
  parseEkstrimWorkbook,
  simulateHealthyFix,
} from "../src/lib/engines/ntbEkstrimEngine.js";
import { IPAS_ENGINE_VERSION, parseIpasWorkbook, exportIpasBuffer } from "../src/lib/engines/ipasEngine.js";
import { parseDashboardWorkbook } from "../src/lib/engines/dashboardEngine.js";
import { parseKonfirmasiWorkbook, exportKonfirmasiBuffer } from "../src/lib/engines/konfirmasiEngine.js";
import { createSessionToken, verifyCredentials, verifySessionToken } from "../src/lib/auth.js";
import { buildCheckpointPayload, smartMergeCheckpoint } from "../src/lib/engines/checkpointUtils.js";
import {
  countActiveKbliReviewed,
  countKbliDecisionBreakdown,
  countKbliReviewTabs,
  filterAndSortKbliRows,
  filterDecisionsAgainstSourceDelta,
  isDuplicateActorName,
  isOwnedByOtherActor,
  isSameActor,
  isValidSlot,
  normalizeActorName,
  removeDraftFromLocalState,
  sortAndFilterTeamActors,
} from "../src/lib/syncState.js";
import { buildProgressMonitor } from "../src/lib/monitorStats.js";
import { parseSourceWorkbookBySlot } from "../src/lib/sourceParser.js";
import {
  BACKUP_FORMAT,
  BACKUP_TABLE_NAMES,
  buildBackupFileName,
  decodeBackupSourceFileBytes,
  stripRedundantParsedJsonForUpload,
  validateBackupSnapshot,
  VERCEL_SAFE_UPLOAD_LIMIT_BYTES,
} from "../src/lib/backupSnapshot.js";
import { exportBackupSnapshotDb, restoreBackupSnapshotDb } from "../src/lib/syncRepository.js";
import {
  buildAccountTableModel,
  formatCategoryChips,
  hasActorActivity,
  isSystemActor,
  isTestOrDummyActor,
  sortActorRows,
} from "../src/lib/monitorAccountTable.js";
import {
  groupConsecutiveLogs,
  isBatchActivityLog,
  matchesLogQuickChip,
  normalizeMonitorTab,
} from "../src/lib/monitorViewHelpers.js";
import { fmtDraftNilai, fmtRelativeAge, getFileFreshness, STALE_FILE_THRESHOLD_DAYS } from "../src/lib/formatters.js";
import {
  buildHomeRecentLogs,
  buildHomeTeamProgress,
  isBackupStaleOrMissing,
} from "../src/lib/homeViewHelpers.js";

const INPUT_DIR = path.resolve("data/input");

test("Normalization and PJK routing match BPS 3206 rules", () => {
  assert.equal(normalizeKbli(2402), "02402");
  assert.equal(normalizeKbli("1111.0"), "01111");
  assert.equal(routeKbliToPjkSheet("A", "01111").sheet, "A");
  assert.equal(routeKbliToPjkSheet("G", "47212").sheet, "G,H");
  assert.equal(routeKbliToPjkSheet("R", "88906").sheet, "M,N,O,Q, R(86,88906-88907)");
  assert.equal(routeKbliToPjkSheet("R", "88905").sheet, "R(87,88101-88905),T(94)");
  assert.equal(routeKbliToPjkSheet("T", "95320").sheet, "I,J,K,L,S,T(95)");

  assert.equal(detectInputKindByFilename("3206.xlsx"), "kbli");
  assert.equal(detectInputKindByFilename("3206 (1).xlsx"), "kbli");
  assert.equal(detectInputKindByFilename("3206_Konfirmasi_Data.xlsx"), "konfirmasi");
  assert.equal(detectInputKindByFilename("Data_Ekstrim.xlsx"), "ekstrim");
  assert.equal(detectInputKindByFilename("~$3206.xlsx"), null);

  // Pure multi-field scoring (without keyword hint) prioritizes document/activity fit over isolated product token
  const multiDoc = searchMasterKbliMulti(
    { nama: "PRINT DOKUMEN", kegiatan: "Jasa pengetikan penyusunan dokumen", produk: "Novel, naskah, cerpen" },
    { extraCodes: ["90111", "82100"], rankPriors: new Map([["90111", 260]]), limit: 5 }
  );
  assert.ok(["82100", "18111"].includes(multiDoc[0]?.kode) && multiDoc[0]?.kode !== "90111");
});

test("Simulator swaps category G and keeps healthy ratios", () => {
  const simG = simulateHealthyFix({
    kategori: "G",
    kbli_akhir: "47111",
    pendapatan_utama_tahun: 50000000,
    biaya_produksi_tahun: 35000000,
    biaya_pembelian_tahun: 0,
    biaya_operasional_tahun: 2000000,
    biaya_upah_tahun: 5000000,
  });
  assert.ok(simG.biaya_pembelian_tahun > simG.biaya_produksi_tahun);
  assert.ok(simG.total_pendapatan_tahun > simG.total_pengeluaran_tahun);
  assert.ok(typeof simG.audit.ratio_ntb === "number" && simG.audit.ref_min > 0 && simG.audit.ref_max >= simG.audit.ref_min);
  assert.ok(simG.audit.ratio_cogs >= 0.55 && simG.audit.ratio_cogs <= 0.9);
  assert.equal(simG.audit.issues.length, 0);

  // High-NTB Kat G (zero ops/prod) keeps healthy NTB, COGS, and Asset ratios
  const simHighG = simulateHealthyFix({
    kategori: "G",
    kbli_akhir: "47833",
    pendapatan_utama_tahun: 20000000,
    biaya_produksi_tahun: 12000000,
    biaya_pembelian_tahun: 0,
    biaya_operasional_tahun: 0,
    biaya_upah_tahun: 0,
  });
  assert.equal(simHighG.audit.issues.length, 0);
  assert.ok(simHighG.audit.ratio_ntb >= simHighG.audit.ref_min - 0.05 && simHighG.audit.ratio_ntb <= simHighG.audit.ref_max + 0.05);
  assert.ok(simHighG.audit.ratio_aset >= 0.2 && simHighG.audit.ratio_aset <= 0.4);

  // MBG 56290 Anomali #4: only Pendapatan Utama moves, expenses stay untouched, ratio_mbg in [1.15, 1.20]
  const simMbg = simulateHealthyFix({
    kategori: "I",
    kbli_akhir: "56290",
    pendapatan_utama_tahun: 100000000,
    biaya_upah_tahun: 30000000,
    biaya_produksi_tahun: 90000000,
    biaya_operasional_tahun: 15000000,
    total_aset_tahun: 25000000,
  });
  assert.equal(simMbg.biaya_produksi_tahun, 90000000);
  assert.equal(simMbg.total_aset_tahun, 25000000);
  assert.ok(simMbg.audit.is_mbg);
  assert.ok(simMbg.audit.ratio_mbg >= 1.15 && simMbg.audit.ratio_mbg <= 1.2);
  assert.equal(simMbg.audit.issues.length, 0);

  // Non-G duplicate beli + all-zero worker scaling + Special Kat H
  const simDupF = simulateHealthyFix({
    kategori: "F",
    kbli_akhir: "43212",
    pendapatan_utama_tahun: 4766282195,
    biaya_upah_tahun: 187436220,
    biaya_produksi_tahun: 4033870612,
    biaya_pembelian_tahun: 4003870612,
    biaya_operasional_tahun: 24266896,
    total_aset_tahun: 2104231341,
  });
  assert.equal(simDupF.biaya_pembelian_tahun, 0);
  assert.equal(simDupF.audit.issues.length, 0);

  const simZero = simulateHealthyFix({ kategori: "C", kbli_akhir: "18202", total_tk_jk: 2, total_aset_tahun: 1000000 });
  assert.equal(simZero.audit.issues.length, 0);

  const simH = simulateHealthyFix({
    kategori: "H",
    kbli_akhir: "52104",
    pendapatan_utama_tahun: 3236792429,
    biaya_upah_tahun: 155250000,
    biaya_produksi_tahun: 2125600147,
    biaya_pembelian_tahun: 2125600147,
    biaya_operasional_tahun: 330875230,
    total_aset_tahun: 1979322338,
  });
  assert.ok(simH.audit.is_special);
  assert.equal(simH.audit.issues.length, 0);
});

test("Real 3206 Excel files parse and export cleanly in browser engine (if local files exist)", async () => {
  if (!fs.existsSync(path.join(INPUT_DIR, "3206.xlsx"))) return;

  const kbliBuf = fs.readFileSync(path.join(INPUT_DIR, "3206.xlsx"));
  const kRes = await parseKbliWorkbook(kbliBuf);
  assert.equal(kRes.summary.total, 4893);
  const withRec = kRes.records.find((r) => r.rec_kbli);
  assert.ok(withRec && withRec.rec_judul && !withRec.rec_judul.includes("Perlu dicek"));
  assert.ok(kRes.records.filter((r) => r.rec_kbli).length >= 3800);
  assert.ok(kRes.records.filter((r) => r.rec_tier === "AUTO_KEEP" && r.rec_kbli === r.kbli_asal).length >= 40);
  const genAiAligned = kRes.records.filter(
    (r) => r.saran?.[0]?.kode && r.rec_kbli === r.saran[0].kode
  ).length;
  assert.ok(genAiAligned >= 2700);

  // Every Layer 1 constrained row with an automatic code must respect allowed categories
  const allowedViolations = kRes.records.filter(
    (r) => r.allowed_cats.length > 0 && r.rec_kbli && (!r.rec_kategori || !r.allowed_cats.includes(r.rec_kategori))
  );
  assert.equal(allowedViolations.length, 0);

  // Context-aware multi-field, GenAI priority, event-catering, and abstain checks on real BPS 3206 rows
  const byName = (sub) => kRes.records.find((r) => r.nama_usaha.includes(sub));
  const byExact = (name) => kRes.records.find((r) => r.nama_usaha.trim() === name);
  assert.equal(byName("JASA MEMASAK ATIK")?.rec_kbli, "56210");
  assert.equal(byName("JASA MASAK HAJAT")?.rec_kbli, "56210");
  assert.equal(byName("PENGOBATAN SPIRITUAL AJ MUSLIM")?.rec_kbli, "96230");
  assert.equal(byName("DUKUN BERANAK")?.rec_kbli, "86992");
  assert.equal(byName("SEWA GEDUNG (JOJON)")?.rec_kbli, "68112");
  assert.equal(byName("BENGKEL MOBIL PAK AWAY")?.rec_kbli, "95320");
  assert.notEqual(byName("BARBERSHOP (TIAN)")?.rec_kbli, "96210");
  assert.equal(byExact("NASI GORENG")?.rec_kbli, "56101");
  assert.equal(byExact("UTP PERKEBUNAN")?.rec_kbli, "01133");
  assert.equal(byName("TOKO SEPEDA ABADI JAYA")?.rec_kbli, "47792");
  assert.equal(byName("USAHA PENJUALAN ISI ULANG AIR GALON")?.rec_kbli, "47222");
  assert.equal(byName("PENDIDIKAN USIA DINI")?.rec_kbli, "85103");
  assert.equal(byExact("RA SEJAHTERA")?.rec_kbli, "85103");
  assert.equal(byExact("RA KHAS")?.rec_kbli, "85103");
  assert.equal(byName("MADRASAH AL-HASANAH")?.rec_kbli, "85203");
  assert.equal(byName("MADRASAH AL-HASANAH")?.rec_tier, "AUTO_KEEP");
  assert.equal(byName("MUBALIGH")?.rec_kbli, "85549");
  assert.equal(byName("MUBALIGH")?.rec_tier, "AUTO_KEEP");
  assert.equal(byName("YOGYA PRIN")?.rec_kbli, "82100");
  assert.equal(byName("OKSIGEN SUKARAJA")?.rec_kbli, "47779");
  assert.equal(byName("ODADING KARYADI")?.rec_kbli, "47242");
  assert.equal(byName("SERVICE HP")?.rec_kbli, "95102");
  assert.equal(byName("WAJIT IBU EJET")?.rec_kbli, "10792");
  assert.equal(byName("JASA MURAL")?.rec_kbli, "90120");
  assert.equal(byName("FREELANCE MC")?.rec_kbli, "90200");
  assert.equal(byName("PENGRAJIN SALE PISANG")?.rec_kbli, "");
  assert.equal(byName("PENGRAJIN SALE PISANG")?.alt_kbli, "10303");
  assert.equal(byName("Jasa bongkar barang")?.rec_kbli, "");

  assert.equal(inferPreferredCategory("Penjualan oksigen", "G", []), "G");
  const allOks = searchMasterKbli("penjualan oksigen", "", 10);
  assert.ok(allOks.some((x) => x.kode === "20112") && !allOks.slice(0, 3).some((x) => x.kode === "82200"));
  const gOks = searchMasterKbli("penjualan oksigen", "G", 10);
  assert.ok(gOks.length > 0 && gOks.every((x) => x.kategori === "G") && gOks.some((x) => x.kode === "47779"));
  const byCode = searchMasterKbli("4777", "G", 10);
  assert.ok(byCode.some((x) => x.kode === "47779"));

  const ntbBuf = fs.readFileSync(path.join(INPUT_DIR, "3206_Tabulasi_KBLI_5_Digit_dan_Rincian_Keuangan_SQL_Script_202612030724.xlsx"));
  const nRes = await parseNtbWorkbook(ntbBuf);
  assert.equal(nRes.summary.total_kbli, 954);
  assert.equal(nRes.summary.ntb_minus_count, 64);
  const k46323 = nRes.items.find((x) => x.kbli === "46323");
  assert.ok(k46323.flags.includes("KEMBAR_PROD_BELI"));
  assert.equal(k46323.ntb_per_tk, -18273533740.5);

  const eksBuf = fs.readFileSync(path.join(INPUT_DIR, "Data_Ekstrim.xlsx"));
  const eRes = await parseEkstrimWorkbook(eksBuf);
  assert.equal(eRes.summary.total_3206, 3);
  const bengkel = eRes.records.find((r) => r.nama_usaha.includes("BINTANG JAYA"));
  assert.ok(bengkel);
  assert.equal(bengkel.total_tk_jk, 4000000);
  const rsud = eRes.records.find((r) => r.kbli_akhir === "86101");
  assert.ok(rsud && rsud.nama_usaha.includes("RUMAH SAKIT UMUM DAERAH") && rsud.ub_umkm === "UB");

  for (const r of eRes.records) {
    assert.ok(r.suggestion && r.suggestion.audit.issues.length === 0, `Auto suggestion on ${r.nama_usaha}`);
  }
  const hini = eRes.records.find((r) => r.nama_usaha.includes("HINI DAIKI"));
  assert.ok(hini);
  assert.equal(hini.suggestion.total_aset_tahun, hini.total_aset_tahun);
  assert.equal(hini.suggestion.biaya_upah_tahun, hini.biaya_upah_tahun);
  assert.equal(getChangedSuggestionVars(hini, hini.suggestion).length, 0);
  assert.equal(rsud.suggestion.total_aset_tahun, rsud.total_aset_tahun);
  assert.equal(rsud.suggestion.biaya_upah_tahun, rsud.biaya_upah_tahun);
  assert.equal(bengkel.suggestion.total_tk_jk, 4);
  assert.equal(bengkel.suggestion.tk_laki, 4);
  const bengkelVars = getChangedSuggestionVars(bengkel, bengkel.suggestion);
  assert.ok(
    bengkelVars.includes("tk_total") &&
      bengkelVars.includes("tk_laki") &&
      bengkelVars.includes("biaya_pembelian") &&
      bengkelVars.includes("biaya_produksi") &&
      bengkelVars.includes("total_aset")
  );
  assert.ok(k46323.suggestion && k46323.suggestion.audit.issues.length === 0);
  for (const r of nRes.items.filter((x) => x.kbli)) {
    assert.ok(r.suggestion && r.suggestion.audit.issues.length === 0, `Auto suggestion NTB ${r.kbli} should simulate cleanly`);
  }

  const konfBuf = fs.readFileSync(path.join(INPUT_DIR, "3206_Konfirmasi_Data.xlsx"));
  const cRes = await parseKonfirmasiWorkbook(konfBuf);
  assert.equal(cRes.list_ub.length, 96);
  assert.equal(cRes.list_umkm.length, 242);

  const ipasBuf = fs.readFileSync(path.join(INPUT_DIR, "Permintaan_Eksplorasi_data_IPAS.xlsx"));
  const iRes = await parseIpasWorkbook(ipasBuf);
  assert.ok(iRes.existing.length >= 4);

  const dashFileName = fs.readdirSync(INPUT_DIR).find((f) => detectInputKindByFilename(f) === "dashboard");
  assert.ok(dashFileName, "Dashboard input workbook should exist in data/input");
  const dashBuf = fs.readFileSync(path.join(INPUT_DIR, dashFileName));
  const dRes = await parseDashboardWorkbook(dashBuf, dashFileName);
  assert.equal(dRes.row_3206.kode, "3206");
  assert.equal(dRes.row_3278_kota.kode, "3278");

  // Round-trip 2-sheet KBLI export: Sheet 1 preserves original template & row positions without adding columns, Sheet 2 keeps only reviewed rows
  const firstRec = kRes.records.find((r) => !r.kbli_final_excel) || kRes.records[0];
  const secondRec =
    kRes.records.find((r) => !r.kbli_final_excel && r.row_key !== firstRec.row_key) || kRes.records[1];
  const sampleDec = {
    [firstRec.row_key]: {
      status_verifikasi: "Sudah Verifikasi (Usulan)",
      kategori_final: "A",
      kbli_final: "02402",
      updated_by_name: "ega",
    },
  };
  const expK = await exportVerifiedKbliBuffer(kbliBuf, kRes.records, sampleDec);
  assert.equal(expK.updated_count, 1);
  assert.equal(expK.total_rows, kRes.records.length);
  const wbKOut = new ExcelJS.Workbook();
  await wbKOut.xlsx.load(expK.buffer);

  const wsAll = wbKOut.getWorksheet("Sheet1");
  assert.ok(wsAll);
  assert.equal(wsAll.getCell(firstRec.excel_row, 28).value, "02402");
  assert.equal(wsAll.getCell(firstRec.excel_row, 29).value, null);
  assert.equal(wsAll.getCell(secondRec.excel_row, 28).value, null);
  assert.equal(wsAll.getCell(1, 29).value, null);
  assert.equal(wsAll.getCell(1, 31).value, null);

  const wsFilt = wbKOut.getWorksheet("Sudah Diperiksa");
  assert.ok(wsFilt);
  assert.equal(wsFilt.actualRowCount, 2);
  assert.equal(wsFilt.getCell(1, 1).value, "Assignment ID");
  assert.equal(wsFilt.getCell(2, 28).value, "02402");
  assert.equal(wsFilt.getCell(2, 29).value, null);

  // Round-trip Konfirmasi Data export across multiple PJK sheets without overwriting existing rows
  const ghStartRow = 3 + (cRes.existing_by_sheet["G,H"]?.length || 0);
  const aStartRow = 3 + (cRes.existing_by_sheet["A"]?.length || 0);
  assert.ok(bengkel.assignment_id);
  const expC = await exportKonfirmasiBuffer(
    konfBuf,
    [
      {
        id: "t1",
        kab_kota: "Kabupaten Tasikmalaya",
        id_assignment: firstRec.assignment_id,
        index_1: firstRec.index1,
        nama_usaha: firstRec.nama_usaha,
        ub_umkm: "UMKM",
        variabel: "[Blok II] R13g. Kode KBLI",
        deskripsi: "#DC_01: Tes pindah ke kategori A",
        nilai_usulan: "02402",
        tindak_lanjut: "Belum",
        kategori: "A",
        kbli: "02402",
      },
      {
        id: "t2",
        kab_kota: "Kabupaten Tasikmalaya",
        id_assignment: bengkel.assignment_id,
        index_1: bengkel.index1,
        nama_usaha: bengkel.nama_usaha,
        ub_umkm: "UMKM",
        variabel: "[Blok II] R24a1. Pekerja laki-laki",
        deskripsi: "#DC_02: Konfirmasi tenaga kerja",
        nilai_usulan: 2,
        tindak_lanjut: "Belum",
        kategori: "G",
        kbli: bengkel.kbli_akhir || "45201",
      },
    ],
    new Set(cRes.list_ub),
    new Set(cRes.list_umkm)
  );
  assert.equal(expC.written_total, 2);
  assert.equal(expC.written_by_sheet["A"], 1);
  assert.equal(expC.written_by_sheet["G,H"], 1);
  const wbCOut = new ExcelJS.Workbook();
  await wbCOut.xlsx.load(expC.buffer);
  assert.equal(wbCOut.getWorksheet("A").getCell(`N${aStartRow}`).value, "02402");
  assert.equal(wbCOut.getWorksheet("A").getCell(`P${aStartRow}`).value, null);
  assert.equal(wbCOut.getWorksheet("G,H").getCell(`G${ghStartRow}`).value, bengkel.assignment_id);
  assert.equal(wbCOut.getWorksheet("G,H").getCell(`N${ghStartRow}`).value, 2);
  assert.equal(wbCOut.getWorksheet("G,H").getCell(`P${ghStartRow}`).value, null);

  // Round-trip IPAS export
  const expI = await exportIpasBuffer(ipasBuf, [
    { satker: "3206", deskripsi: "Cek 46323", variabel: "semua variabel", rule: "kbli_akhir = '46323'" },
  ]);
  assert.equal(expI.appended, 1);
});

test("Single-account auth fails closed when unconfigured and signs valid JWT tokens", async () => {
  const prevUser = process.env.AUTH_USER;
  const prevPass = process.env.AUTH_PASSWORD;
  const prevHash = process.env.AUTH_PASSWORD_HASH;
  const prevSec = process.env.AUTH_SECRET;

  delete process.env.AUTH_PASSWORD;
  delete process.env.AUTH_PASSWORD_HASH;
  delete process.env.AUTH_SECRET;
  const unconf = await verifyCredentials("bps3206", "anything");
  assert.equal(unconf.ok, false);
  assert.equal(unconf.reason, "MISSING_CONFIG");

  process.env.AUTH_USER = "bps3206";
  process.env.AUTH_PASSWORD = "TestPassword3206";
  process.env.AUTH_SECRET = "super_secret_key_for_3206_testing_only";

  const bad = await verifyCredentials("bps3206", "wrong");
  assert.equal(bad.ok, false);
  const badUser = await verifyCredentials("admin", "TestPassword3206");
  assert.equal(badUser.ok, false);

  const ok = await verifyCredentials("bps3206", "TestPassword3206");
  assert.equal(ok.ok, true);
  assert.equal(ok.user, "bps3206");

  const token = await createSessionToken("bps3206");
  const parsed = await verifySessionToken(token);
  assert.equal(parsed.user, "bps3206");
  assert.equal(await verifySessionToken("tampered.jwt.token"), null);

  process.env.AUTH_USER = prevUser;
  process.env.AUTH_PASSWORD = prevPass;
  process.env.AUTH_PASSWORD_HASH = prevHash;
  process.env.AUTH_SECRET = prevSec;
});

test("Checkpoint payload builds and smart-merges cleanly without duplicating verified rows", () => {
  const payload = buildCheckpointPayload({
    kbliDecisions: {
      "a|1": { kbli_final: "02402", kategori_final: "A" },
      "b|1": { kbli_final: "14120", kategori_final: "C" },
    },
    konfirmasiDrafts: [
      { id: "d1", source: "kbli", source_key: "a|1", id_assignment: "a", variabel: "[Blok II] R13g. Kode KBLI" },
    ],
    ipasDrafts: [{ id: "i1", satker: "3206", rule: "kbli_akhir = '46323'" }],
  });

  const kbliByKey = new Map([
    ["a|1", { row_key: "a|1", kbli_final_excel: "", status_excel: "Belum Verifikasi" }],
    ["b|1", { row_key: "b|1", kbli_final_excel: "14120", status_excel: "Sudah Verifikasi" }],
  ]);

  const merged = smartMergeCheckpoint({
    payload,
    mode: "merge",
    kbliByKey,
    konfirmasiExistingKeys: new Set(),
    ipasExisting: [],
    currentState: {},
  });

  assert.equal(merged.stats.restored_kbli, 1);
  assert.equal(merged.stats.skipped_already_excel, 1);
  assert.equal(merged.stats.restored_konfirmasi, 1);
  assert.equal(merged.stats.restored_ipas, 1);
});

test("Team actor naming, slot validation, and Neon portal delta pruning behave cleanly", () => {
  assert.equal(normalizeActorName(""), "Tim 3206");
  assert.equal(normalizeActorName("   "), "Tim 3206");
  assert.equal(normalizeActorName("  Ega   Aprianto "), "Ega Aprianto");

  assert.equal(isValidSlot("kbli"), true);
  assert.equal(isValidSlot("konfirmasi"), true);
  assert.equal(isValidSlot("unknown"), false);

  const delta = filterDecisionsAgainstSourceDelta({
    kbliDecisions: {
      "row_done|1": { kbli_final: "02402" },
      "row_open|2": { kbli_final: "47111" },
    },
    konfirmasiDrafts: [
      { id: "d1", id_assignment: "A1", variabel: "[Blok II] R13g. Kode KBLI" },
      { id: "d2", id_assignment: "A2", variabel: "[Blok II] R13g. Kode KBLI" },
    ],
    parsedKbli: {
      records: [
        { row_key: "row_done|1", kbli_final_excel: "02402", status_excel: "Sudah Verifikasi" },
        { row_key: "row_open|2", kbli_final_excel: "", status_excel: "Belum Verifikasi" },
      ],
    },
    parsedKonf: {
      existing_keys: ["a1|[blok ii] r13g. kode kbli"],
    },
  });

  assert.equal(delta.removedKbli, 1);
  assert.equal(delta.removedKonfirmasi, 1);
  assert.deepEqual(Object.keys(delta.kbliDecisions).sort(), ["row_done|1", "row_open|2"]);
  assert.equal(delta.kbliDecisions["row_done|1"].settled_in_excel, true);
  assert.equal(Boolean(delta.kbliDecisions["row_open|2"].settled_in_excel), false);
  assert.equal(delta.konfirmasiDrafts.length, 2);
  assert.equal(delta.konfirmasiDrafts.find((d) => d.id === "d1")?.settled_in_excel, true);
  assert.equal(Boolean(delta.konfirmasiDrafts.find((d) => d.id === "d2")?.settled_in_excel), false);
  const exportableKonf = collectCurrentExportItems({
    fileKind: "konfirmasi",
    konfirmasiDrafts: delta.konfirmasiDrafts,
  });
  assert.deepEqual(exportableKonf.map((d) => d.source_key || d.id_assignment), ["A2"]);

  assert.equal(fmtDraftNilai("[Blok II] R13g. Kode KBLI", "02402"), "KBLI 02402");
  assert.equal(fmtDraftNilai("[Blok II] R27a. Pendapatan", 50000000), "Rp 50.000.000");
  assert.equal(fmtDraftNilai("[Blok II] R24c1. Total pekerja", 4000000), "4.000.000 orang");
  assert.equal(fmtDraftNilai("R13g", null), "-");

  const nowRef = new Date("2026-12-07T10:00:00+07:00").getTime();
  assert.equal(fmtRelativeAge("2026-12-07T09:59:30+07:00", nowRef), "Baru saja");
  assert.equal(fmtRelativeAge("2026-12-07T08:00:00+07:00", nowRef), "2 jam lalu");
  assert.equal(fmtRelativeAge("2026-12-06T22:00:00+07:00", nowRef), "Kemarin");
  assert.equal(fmtRelativeAge("2026-12-04T09:00:00+07:00", nowRef), "3 hari lalu");

  assert.equal(getFileFreshness(null, nowRef).state, "missing");
  assert.equal(getFileFreshness("2026-12-07T07:30:00+07:00", nowRef).state, "fresh");
  assert.equal(getFileFreshness("2026-12-05T15:00:00+07:00", nowRef).state, "recent");
  assert.equal(getFileFreshness("2026-12-05T15:00:00+07:00", nowRef).needsAttention, false);
  assert.equal(getFileFreshness("2026-12-04T09:00:00+07:00", nowRef).state, "stale");
  assert.equal(getFileFreshness("2026-12-04T09:00:00+07:00", nowRef).needsAttention, true);
});

test("Actor ownership locks and Monitor Progress stats aggregate per account & KBLI category", () => {
  assert.equal(isSameActor("Ega", "ega "), true);
  assert.equal(isSameActor("Ega", "Siti"), false);
  assert.equal(isOwnedByOtherActor("Siti", "Ega"), true);
  assert.equal(isOwnedByOtherActor("Siti", "siti"), false);
  assert.equal(isOwnedByOtherActor("Tim 3206", "Ega"), false);
  assert.equal(isOwnedByOtherActor("Siti", ""), true);

  const nowRef = new Date("2026-12-07T10:15:00+07:00").getTime();
  const monitor = buildProgressMonitor({
    teamActors: [
      { name: "Ega", created_at: "2026-12-07T08:00:00+07:00", last_active_at: "2026-12-07T10:10:00+07:00" },
      { name: "Siti", created_at: "2026-12-07T08:05:00+07:00", last_active_at: "2026-12-07T09:30:00+07:00" },
    ],
    currentActor: "Ega",
    kbliRecords: [
      { row_key: "r1", nama_usaha: "TOKO BERKAH", kategori_asal: "G", kbli_asal: "47111" },
      { row_key: "r2", nama_usaha: "WARUNG SATE", kategori_asal: "I", kbli_asal: "56101" },
      { row_key: "r3", nama_usaha: "BENGKEL JAYA", kategori_asal: "G", kbli_asal: "45201" },
    ],
    kbliDecisions: {
      r1: {
        status_verifikasi: "Sudah Verifikasi (Tetap)",
        kategori_final: "G",
        kbli_final: "47111",
        updated_by_name: "Ega",
        updated_at: "2026-12-07T10:10:00+07:00",
      },
      r2: {
        status_verifikasi: "Sudah Verifikasi (Usulan)",
        kategori_final: "I",
        kbli_final: "56102",
        updated_by_name: "Siti",
        updated_at: "2026-12-07T09:30:00+07:00",
      },
    },
    konfirmasiDrafts: [
      { id: "k1", source: "kbli", updated_by_name: "Siti", updated_at: "2026-12-07T09:30:00+07:00" },
      { id: "e1", source: "ekstrim", updated_by_name: "Ega", updated_at: "2026-12-07T10:05:00+07:00" },
    ],
    ipasDrafts: [{ id: "i1", created_by_name: "Ega", created_at: "2026-12-07T09:00:00+07:00" }],
    ipasResultFiles: [{ id: "f1", uploaded_by_name: "Siti", uploaded_at: "2026-12-07T09:20:00+07:00" }],
    syncLogs: [
      { id: "l1", action_type: "kbli", actor_name: "Ega", summary: "Cek KBLI TOKO BERKAH", created_at: "2026-12-07T10:10:00+07:00" },
    ],
    nowMs: nowRef,
  });

  assert.equal(monitor.overview.total_actors, 2);
  assert.equal(monitor.overview.kbli_reviewed, 2);
  assert.equal(monitor.overview.kbli_total, 3);

  const egaStat = monitor.actors.find((a) => a.name === "Ega");
  assert.equal(egaStat.is_me, true);
  assert.equal(egaStat.active_recently, true);
  assert.equal(egaStat.active_category?.kategori, "G");
  assert.equal(egaStat.active_category?.count, 1);
  assert.equal(egaStat.active_category?.total_in_cat, 2);
  assert.equal(egaStat.konfirmasi_ekstrim, 1);
  assert.equal(egaStat.ipas_drafts_count, 1);

  const sitiStat = monitor.actors.find((a) => a.name === "Siti");
  assert.equal(sitiStat.is_me, false);
  assert.equal(sitiStat.active_category?.kategori, "I");
  assert.equal(sitiStat.kbli_changed, 1);
  assert.equal(sitiStat.ipas_uploads_count, 1);

  const catG = monitor.categories.find((c) => c.kategori === "G");
  assert.equal(catG.total, 2);
  assert.equal(catG.reviewed, 1);
  assert.equal(catG.actors[0].name, "Ega");
});

test("Deleting KBLI draft from Export cascades cleanly to KBLI queue, counts, and Monitor Progress", () => {
  const kbliRecords = [
    { row_key: "m1|1", assignment_id: "m1", index1: "1", nama_usaha: "KONSULTAN MAJU", kategori_asal: "M", kbli_asal: "70209" },
    { row_key: "m2|1", assignment_id: "m2", index1: "1", nama_usaha: "ARSITEK KARYA", kategori_asal: "M", kbli_asal: "71101" },
  ];
  const initialKbliDecisions = {
    "m1|1": {
      status_verifikasi: "Sudah Verifikasi (Usulan)",
      kategori_final: "M",
      kbli_final: "69200",
      updated_by_name: "Ega",
      updated_at: "2026-12-07T11:00:00+07:00",
    },
  };
  const initialKonfDrafts = [
    {
      id: "kbli_m1",
      source: "kbli",
      source_key: "m1|1",
      id_assignment: "m1",
      nama_usaha: "KONSULTAN MAJU",
      variabel: "[Blok II] R13g. Kode KBLI",
      updated_by_name: "Ega",
    },
    {
      id: "eks_x1_a",
      source: "ekstrim",
      source_key: "x1|1",
      id_assignment: "x1",
      nama_usaha: "WARUNG SEJAHTERA",
      variabel: "[Blok II] R27a. Pendapatan",
      updated_by_name: "Ega",
    },
    {
      id: "eks_x1_b",
      source: "ekstrim",
      source_key: "x1|1",
      id_assignment: "x1",
      nama_usaha: "WARUNG SEJAHTERA",
      variabel: "[Blok II] R24a1. Pekerja laki-laki",
      updated_by_name: "Ega",
    },
  ];
  const initialEkstrimDecisions = {
    "x1|1": { catatan: "Sesuai wajar", updated_by_name: "Ega" },
  };

  assert.equal(countActiveKbliReviewed(kbliRecords, initialKbliDecisions), 1);

  // Another actor cannot cancel Ega's draft
  const denied = removeDraftFromLocalState({
    id: "kbli_m1",
    actorName: "Siti",
    konfirmasiDrafts: initialKonfDrafts,
    kbliDecisions: initialKbliDecisions,
    ekstrimDecisions: initialEkstrimDecisions,
  });
  assert.equal(denied.ok, false);
  assert.equal(Object.keys(denied.kbliDecisions).length, 1);

  // Ega deletes KBLI draft -> returns KBLI row to PENDING and decrements count to 0
  const afterDelKbli = removeDraftFromLocalState({
    id: "kbli_m1",
    actorName: "Ega",
    konfirmasiDrafts: initialKonfDrafts,
    kbliDecisions: initialKbliDecisions,
    ekstrimDecisions: initialEkstrimDecisions,
  });
  assert.equal(afterDelKbli.ok, true);
  assert.equal(afterDelKbli.canceledKbli, true);
  assert.equal(afterDelKbli.kbliDecisions["m1|1"], undefined);
  assert.equal(countActiveKbliReviewed(kbliRecords, afterDelKbli.kbliDecisions), 0);

  const monAfterDel = buildProgressMonitor({
    teamActors: [{ name: "Ega" }],
    currentActor: "Ega",
    kbliRecords,
    kbliDecisions: afterDelKbli.kbliDecisions,
    konfirmasiDrafts: afterDelKbli.konfirmasiDrafts,
  });
  assert.equal(monAfterDel.overview.kbli_reviewed, 0);
  const catM = monAfterDel.categories.find((c) => c.kategori === "M");
  assert.equal(catM.reviewed, 0);
  assert.equal(catM.pending, 2);

  // Deleting first of two Ekstrim drafts keeps ekstrimDecisions; deleting last removes it
  const afterDelEks1 = removeDraftFromLocalState({
    id: "eks_x1_a",
    actorName: "Ega",
    konfirmasiDrafts: afterDelKbli.konfirmasiDrafts,
    kbliDecisions: afterDelKbli.kbliDecisions,
    ekstrimDecisions: afterDelKbli.ekstrimDecisions,
  });
  assert.equal(afterDelEks1.canceledEkstrim, false);
  assert.ok(afterDelEks1.ekstrimDecisions["x1|1"]);

  const afterDelEks2 = removeDraftFromLocalState({
    id: "eks_x1_b",
    actorName: "Ega",
    konfirmasiDrafts: afterDelEks1.konfirmasiDrafts,
    kbliDecisions: afterDelEks1.kbliDecisions,
    ekstrimDecisions: afterDelEks1.ekstrimDecisions,
  });
  assert.equal(afterDelEks2.canceledEkstrim, true);
  assert.equal(afterDelEks2.ekstrimDecisions["x1|1"], undefined);
});

test("Updating source Excel files mid-workflow preserves teammates active progress & exports shifted rows cleanly", async () => {
  // Simulate newer 3206.xlsx where row order shifted, A2 is verified in Excel, A3 was removed upstream, and A1/A4 stay pending
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  const header = new Array(28).fill("");
  header[0] = "Assignment ID";
  header[1] = "Index 1";
  header[6] = "Nama Usaha";
  header[14] = "Kategori Asal";
  header[15] = "KBLI Asal";
  header[19] = "Kegiatan";
  header[20] = "Produk";
  header[24] = "Status Verifikasi";
  header[26] = "Kategori Final";
  header[27] = "KBLI Final";
  ws.addRow(header);

  const mkRow = (aid, idx1, nama, kat, kbli, status = "Belum Verifikasi", katFin = "", kbliFin = "") => {
    const r = new Array(28).fill("");
    r[0] = aid;
    r[1] = idx1;
    r[6] = nama;
    r[14] = kat;
    r[15] = kbli;
    r[19] = "PERDAGANGAN";
    r[20] = "SEMBAKO";
    r[24] = status;
    r[26] = katFin;
    r[27] = kbliFin;
    return r;
  };
  // Note A4 moved to top row (excel_row 2) while A1 shifted down
  ws.addRow(mkRow("A4", "1", "TOKO BUDI", "G", "47111"));
  ws.addRow(mkRow("A2", "1", "WARUNG DONE", "I", "56101", "Sudah Verifikasi", "I", "56102"));
  ws.addRow(mkRow("A1", "1", "BENGKEL EGA", "G", "45201"));

  const newKbliBuf = await wb.xlsx.writeBuffer();
  const parsedNewKbli = await parseKbliWorkbook(newKbliBuf);

  const existingKbliDecisions = {
    "A1|1": { status_verifikasi: "Sudah Verifikasi (Usulan)", kategori_final: "G", kbli_final: "45405", updated_by_name: "Ega" },
    "A2|1": { status_verifikasi: "Sudah Verifikasi (Usulan)", kategori_final: "I", kbli_final: "56102", updated_by_name: "Ega" },
    "A3|1": { status_verifikasi: "Sudah Verifikasi (Tetap)", kategori_final: "M", kbli_final: "70209", updated_by_name: "Siti" },
    "A4|1": { status_verifikasi: "Sudah Verifikasi (Usulan)", kategori_final: "G", kbli_final: "47211", updated_by_name: "Budi" },
  };
  const existingKonfDrafts = [
    { id: "d1", source: "kbli", source_key: "A1|1", id_assignment: "A1", variabel: "[Blok II] R13g. Kode KBLI", updated_by_name: "Ega" },
    { id: "d2", source: "kbli", source_key: "A2|1", id_assignment: "A2", variabel: "[Blok II] R13g. Kode KBLI", updated_by_name: "Siti" },
    { id: "d3", source: "ekstrim", source_key: "A5|1", id_assignment: "A5", variabel: "[Blok II] R27a. Pendapatan", updated_by_name: "Budi" },
  ];

  const delta = filterDecisionsAgainstSourceDelta({
    kbliDecisions: existingKbliDecisions,
    konfirmasiDrafts: existingKonfDrafts,
    parsedKbli: parsedNewKbli,
    parsedKonf: { existing_keys: ["a2|[blok ii] r13g. kode kbli"] },
  });

  // Settled rows are flagged settled_in_excel=true while preserving per-actor attribution; unverified rows stay active
  assert.equal(delta.removedKbli, 1);
  assert.equal(delta.removedKonfirmasi, 1);
  assert.equal(delta.kbliDecisions["A1|1"]?.updated_by_name, "Ega");
  assert.equal(Boolean(delta.kbliDecisions["A1|1"]?.settled_in_excel), false);
  assert.equal(delta.kbliDecisions["A4|1"]?.updated_by_name, "Budi");
  assert.equal(delta.kbliDecisions["A2|1"]?.settled_in_excel, true);
  assert.equal(delta.kbliDecisions["A2|1"]?.updated_by_name, "Ega");
  assert.equal(delta.konfirmasiDrafts.find((d) => d.id === "d2")?.settled_in_excel, true);
  assert.equal(delta.konfirmasiDrafts.find((d) => d.id === "d2")?.updated_by_name, "Siti");
  assert.deepEqual(
    collectCurrentExportItems({ fileKind: "konfirmasi", konfirmasiDrafts: delta.konfirmasiDrafts }).map((d) => d.source_key),
    ["A1|1", "A5|1"]
  );
  assert.deepEqual(
    collectCurrentExportItems({
      fileKind: "kbli",
      kbliRecords: parsedNewKbli.records,
      kbliDecisions: delta.kbliDecisions,
    }).map((d) => d.item_key),
    ["A4|1", "A1|1"]
  );

  // Active count & monitor preserve Ega/Siti attribution for settled rows while ignoring orphaned A3|1
  assert.equal(countActiveKbliReviewed(parsedNewKbli.records, delta.kbliDecisions), 3);
  const mon = buildProgressMonitor({
    teamActors: [{ name: "Ega" }, { name: "Budi" }, { name: "Siti" }],
    currentActor: "Ega",
    kbliRecords: parsedNewKbli.records,
    kbliDecisions: delta.kbliDecisions,
    konfirmasiDrafts: delta.konfirmasiDrafts,
  });
  assert.equal(mon.overview.kbli_total, 3);
  assert.equal(mon.overview.kbli_reviewed, 3);
  assert.equal(mon.overview.kbli_excel_reviewed, 0);
  assert.equal(mon.actors.find((a) => a.name === "Ega")?.kbli_total, 2);
  assert.equal(mon.actors.find((a) => a.name === "Budi")?.kbli_total, 1);
  assert.equal(mon.actors.find((a) => a.name === "Siti")?.konfirmasi_total, 1);
  assert.equal(mon.categories.find((c) => c.kategori === "M"), undefined);

  // Exporting preserved decisions against shifted newKbliBuf writes to shifted Excel rows in Sheet1 & compact Sudah Diperiksa
  const exp = await exportVerifiedKbliBuffer(newKbliBuf, parsedNewKbli.records, delta.kbliDecisions);
  assert.equal(exp.updated_count, 2);
  assert.equal(exp.total_rows, 3);
  const wbExp = new ExcelJS.Workbook();
  await wbExp.xlsx.load(exp.buffer);
  const wsAllExp = wbExp.getWorksheet("Sheet1");
  assert.equal(wsAllExp.getCell(2, 1).value, "A4");
  assert.equal(wsAllExp.getCell(2, 28).value, "47211");
  assert.equal(wsAllExp.getCell(3, 1).value, "A2");
  assert.equal(wsAllExp.getCell(3, 25).value, "Sudah Verifikasi");
  assert.equal(wsAllExp.getCell(3, 29).value, null);
  assert.equal(wsAllExp.getCell(4, 1).value, "A1");
  assert.equal(wsAllExp.getCell(4, 28).value, "45405");
  const wsExp = wbExp.getWorksheet("Sudah Diperiksa");
  assert.equal(wsExp.actualRowCount, 3);
  assert.equal(wsExp.getCell(2, 1).value, "A4");
  assert.equal(wsExp.getCell(2, 28).value, "47211");
  assert.equal(wsExp.getCell(3, 1).value, "A1");
  assert.equal(wsExp.getCell(3, 28).value, "45405");
});

test("KBLI status tab counts and recent-first sorting highlight newest checked items cleanly", () => {
  const rows = [
    {
      row_key: "r1|1",
      excel_row: 2,
      nama_usaha: "USAHA PERTAMA",
      kategori_asal: "G",
      kbli_asal: "47111",
      decision: null,
    },
    {
      row_key: "r2|1",
      excel_row: 3,
      nama_usaha: "BENGKEL LAMA",
      kategori_asal: "G",
      kbli_asal: "45201",
      decision: {
        kategori_final: "G",
        kbli_final: "45201",
        updated_by_name: "Ega",
        updated_at: "2026-12-07T08:00:00+07:00",
      },
    },
    {
      row_key: "r3|1",
      excel_row: 4,
      nama_usaha: "KONSULTAN SITI",
      kategori_asal: "M",
      kbli_asal: "70209",
      decision: {
        kategori_final: "M",
        kbli_final: "69200",
        updated_by_name: "Siti",
        updated_at: "2026-12-07T11:30:00+07:00",
      },
    },
    {
      row_key: "r4|1",
      excel_row: 5,
      nama_usaha: "WARUNG BARU EGA",
      kategori_asal: "I",
      kbli_asal: "56101",
      decision: {
        kategori_final: "I",
        kbli_final: "56210",
        updated_by_name: "ega",
        updated_at: "2026-12-07T13:15:00+07:00",
      },
    },
  ];

  const counts = countKbliReviewTabs(rows, "Ega");
  assert.deepEqual(counts, {
    ALL: 4,
    PENDING: 1,
    MY_REVIEWED: 2,
    REVIEWED: 3,
    CHANGED: 2,
    KEPT: 1,
  });

  // KEPT tab isolates rows verified as Tetap (unchanged KBLI & kategori)
  const keptRows = filterAndSortKbliRows({
    records: rows,
    reviewStatus: "KEPT",
    sortMode: "AUTO",
    currentActor: "Ega",
  });
  assert.deepEqual(
    keptRows.map((r) => r.row_key),
    ["r2|1"]
  );

  // Auto mode in MY_REVIEWED puts newest Ega check ("r4|1") first even though its excel_row is larger
  const myRecent = filterAndSortKbliRows({
    records: rows,
    reviewStatus: "MY_REVIEWED",
    sortMode: "AUTO",
    currentActor: "Ega",
  });
  assert.deepEqual(
    myRecent.map((r) => r.row_key),
    ["r4|1", "r2|1"]
  );

  // Explicit EXCEL mode restores Excel row ordering
  const myExcel = filterAndSortKbliRows({
    records: rows,
    reviewStatus: "MY_REVIEWED",
    sortMode: "EXCEL",
    currentActor: "Ega",
  });
  assert.deepEqual(
    myExcel.map((r) => r.row_key),
    ["r2|1", "r4|1"]
  );

  // REVIEWED tab includes teammates sorted newest first
  const teamRecent = filterAndSortKbliRows({
    records: rows,
    reviewStatus: "REVIEWED",
    sortMode: "AUTO",
    currentActor: "Ega",
  });
  assert.deepEqual(
    teamRecent.map((r) => r.row_key),
    ["r4|1", "r3|1", "r2|1"]
  );

  // Scoped Diubah / Tetap sub-filter inside MY_REVIEWED and REVIEWED tabs
  assert.deepEqual(countKbliDecisionBreakdown(rows, "MY_REVIEWED", "Ega"), {
    ALL: 2,
    CHANGED: 1,
    KEPT: 1,
  });
  assert.deepEqual(countKbliDecisionBreakdown(rows, "REVIEWED", "Ega"), {
    ALL: 3,
    CHANGED: 2,
    KEPT: 1,
  });
  assert.deepEqual(
    filterAndSortKbliRows({
      records: rows,
      reviewStatus: "MY_REVIEWED",
      decisionFilter: "CHANGED",
      currentActor: "Ega",
    }).map((r) => r.row_key),
    ["r4|1"]
  );
  assert.deepEqual(
    filterAndSortKbliRows({
      records: rows,
      reviewStatus: "REVIEWED",
      decisionFilter: "KEPT",
      currentActor: "Ega",
    }).map((r) => r.row_key),
    ["r2|1"]
  );
});

test("Tabulasi NTB parser flags ASET_NOL, KBLI_KOSONG, and BIAYA_ANTARA_GT_TOTAL_PENG with unique row keys", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow([
    "kbli_akhir",
    "Kabupaten/Kota",
    "jumlah_unit_usaha",
    "gaji_upah",
    "biaya_produksi",
    "biaya_pembelian",
    "operasional",
    "non_operasional",
    "total_pengeluaran",
    "pendapatan_utama",
    "pendapatan_lain",
    "total_pendapatan",
    "ntb",
    "aset_tanah",
    "aset_lain",
    "total_aset",
    "total_tk",
  ]);
  // Row 2: empty KBLI with 1 unit
  ws.addRow([null, "06", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  // Row 3: non-minus KBLI with zero asset despite revenue, and intermediate costs > total_pengeluaran
  ws.addRow(["47111", "06", 5, 1000000, 0, 5000000, 1000000, 0, 4000000, 12000000, 0, 12000000, 6000000, 0, 0, 0, 5]);

  const buf = await wb.xlsx.writeBuffer();
  const res = await parseNtbWorkbook(buf);
  assert.equal(res.summary.total_kbli, 2);
  assert.equal(res.summary.empty_kbli_count, 1);
  assert.equal(res.summary.zero_aset_count, 1);

  const emptyItem = res.items.find((x) => !x.kbli);
  assert.ok(emptyItem.row_key.startsWith("ROW_"));
  assert.ok(emptyItem.flags.includes("KBLI_KOSONG"));

  const asetNolItem = res.items.find((x) => x.kbli === "47111");
  assert.equal(asetNolItem.row_key, "47111");
  assert.ok(asetNolItem.flags.includes("ASET_NOL"));
  assert.ok(asetNolItem.flags.includes("BIAYA_ANTARA_GT_TOTAL_PENG"));
});

test("KBLI Konfirmasi Deskripsi Usulan unifies to Perbaikan KBLI with sector title and zero #DC_ codes", () => {
  // Exact RA/PAUD keyword hint stays intact cleanly
  assert.equal(
    formatKbliKonfirmasiDeskripsi({
      kbliFinal: "85103",
      alasan: "#DC_01: Pendidikan Prasekolah Keagamaan Islam (RA/PAUD)",
    }),
    "Perbaikan KBLI: Pendidikan Prasekolah Keagamaan Islam (RA/PAUD)"
  );

  // Technical/generic system notes drop #DC_ and normalize to clean Master KBLI title
  const resNoise = formatKbliKonfirmasiDeskripsi({
    kbliFinal: "47779",
    alasan: "Cocok rincian (oksigen) pada Perdagangan Eceran Bahan Kimia",
  });
  assert.ok(resNoise.startsWith("Perbaikan KBLI: Perdagangan Eceran"));
  assert.ok(!resNoise.includes("#DC_"));

  // Custom detail typed in modal attaches cleanly after master title
  assert.equal(
    formatKbliKonfirmasiDeskripsi({
      kbliFinal: "95291",
      alasan: "Menjahit permak pakaian keliling",
    }),
    "Perbaikan KBLI: Aktivitas Vermak Pakaian (Menjahit permak pakaian keliling)"
  );
});

test("UB simulation is safe against null suggestion and supports explicit forceFull trigger", () => {
  const ubRow = {
    nama_usaha: "PT CONTOH BESAR",
    kategori: "C",
    kbli_akhir: "14131",
    ub_umkm: "UB",
    skala_usaha: "besar",
    pendapatan_utama_tahun: 1000000000,
    biaya_produksi_tahun: 450000000,
    biaya_operasional_tahun: 50000000,
    biaya_upah_tahun: 100000000,
    total_aset_tahun: 800000000,
  };
  assert.deepEqual(getChangedSuggestionVars(ubRow, null), []);

  const passiveSim = simulateHealthyFix(ubRow);
  assert.equal(passiveSim.total_aset_tahun, 800000000);
  assert.equal(passiveSim.biaya_upah_tahun, 100000000);

  const manualFullSim = simulateHealthyFix(ubRow, { forceFull: true });
  assert.ok(manualFullSim.total_aset_tahun > 800000000);
  assert.ok(manualFullSim.biaya_upah_tahun > 100000000);
  assert.equal(manualFullSim.audit.issues.length, 0);
});

test("buildDefaultIpasRule generates multi-line criteria covering all flags with zero kembar", () => {
  const multi = buildDefaultIpasRule({
    kbli: "43212",
    kat: "F",
    nUsaha: 35,
    ntb: -5000000,
    beli: 1000000,
    flags: ["NTB_MINUS", "KEMBAR_PROD_BELI", "ASET_NOL"],
  });
  const lines = multi.split("\n");
  assert.equal(lines[0], "Kab. Tasikmalaya (3206), KBLI 43212");
  assert.ok(lines.some((l) => l.includes("total biaya > pendapatan (NTB minus)")));
  assert.ok(lines.some((l) => l.includes("R26c > 0")));
  assert.ok(lines.some((l) => l.includes("aset = 0")));
  assert.ok(!/kembar/i.test(multi));
  assert.ok(!/lebih besar/i.test(multi));

  const mbgKbli = buildDefaultIpasRule({
    kbli: "56290",
    kat: "I",
    nUsaha: 188,
    ntb: -304497995144,
    beli: 0,
    flags: ["NTB_MINUS", "MBG_RASIO_LUAR_1.15_1.20"],
  });
  assert.ok(mbgKbli.includes("- total biaya > pendapatan (NTB minus)"));
  assert.ok(mbgKbli.includes("- pendapatan/total biaya < 115% atau > 120% (khusus MBG 56290)"));

  const nonMbgSameFlag = buildDefaultIpasRule({
    kbli: "56101",
    kat: "I",
    nUsaha: 50,
    ntb: -1000000,
    beli: 0,
    flags: ["NTB_MINUS", "MBG_RASIO_LUAR_1.15_1.20"],
  });
  assert.ok(!/MBG 56290/i.test(nonMbgSameFlag));

  const smallKbli = buildDefaultIpasRule({
    kbli: "46323",
    kat: "G",
    nUsaha: 3,
    ntb: -100,
    beli: 0,
    flags: ["NTB_MINUS"],
  });
  assert.ok(smallKbli.includes("\n- semua usaha pada KBLI ini (3 usaha)"));
});

test("IPAS and Konfirmasi Excel exports store symbolic/formula-prefix free text strictly as @ text cells", async () => {
  const ipasTpl = new ExcelJS.Workbook();
  const wsI = ipasTpl.addWorksheet("Sheet1");
  wsI.addRow(["No", "Nama", "Satker", "Deskripsi", "Variabel", "Rule", "Link", "Tim"]);
  const ipasBuf = await ipasTpl.xlsx.writeBuffer();

  const samples = ["> 0", "= total biaya", "< 115%", "-", "+10", "Baris 1\n- baris 2", "@tag"];
  const expI = await exportIpasBuffer(
    ipasBuf,
    samples.map((rule, idx) => ({
      satker: "3206",
      nama: idx === 0 ? "=ega" : "ega",
      deskripsi: idx === 1 ? "+cek" : "-cek",
      variabel: idx === 2 ? "@var" : "semua variabel",
      rule,
    }))
  );
  const wbI = new ExcelJS.Workbook();
  await wbI.xlsx.load(expI.buffer);
  const rWsI = wbI.getWorksheet("Sheet1");
  for (let i = 0; i < samples.length; i += 1) {
    const r = i + 2;
    const ruleCell = rWsI.getCell(r, 6);
    assert.equal(ruleCell.type, ExcelJS.ValueType.String);
    assert.equal(ruleCell.value, samples[i]);
    assert.equal(ruleCell.numFmt, "@");
    assert.equal(rWsI.getCell(r, 2).numFmt, "@");
    assert.equal(rWsI.getCell(r, 4).numFmt, "@");
    assert.equal(rWsI.getCell(r, 5).numFmt, "@");
  }

  const konfTpl = new ExcelJS.Workbook();
  const wsK = konfTpl.addWorksheet("G,H");
  wsK.addRow(new Array(16).fill("H"));
  wsK.addRow([]);
  const konfBuf = await konfTpl.xlsx.writeBuffer();
  const expK = await exportKonfirmasiBuffer(
    konfBuf,
    [
      {
        id: "k_txt",
        target_sheet: "G,H",
        kab_kota: "Kabupaten Tasikmalaya",
        id_assignment: "A1",
        index_1: "1",
        nama_usaha: "=PT UJI TEKS",
        ub_umkm: "UMKM",
        variabel: "[Blok II] R13g. Kode KBLI",
        deskripsi: "+Usulan\n- multi baris",
        nilai_usulan: "+47111",
        tindak_lanjut: "Belum",
        keterangan_pjk: "@Catatan",
      },
    ],
    new Set(),
    new Set()
  );
  const wbK = new ExcelJS.Workbook();
  await wbK.xlsx.load(expK.buffer);
  const rWsK = wbK.getWorksheet("G,H");
  for (const [col, expected] of [
    [10, "=PT UJI TEKS"],
    [13, "+Usulan\n- multi baris"],
    [14, "+47111"],
    [16, "@Catatan"],
  ]) {
    const c = rWsK.getCell(3, col);
    assert.equal(c.type, ExcelJS.ValueType.String);
    assert.equal(c.value, expected);
    assert.equal(c.numFmt, "@");
  }
});

test("Export batch helpers handle BARU/LAMA/REVISI, <3h vs >=3h duplicate warn, ownership, and reverts cleanly", async () => {
  const { createHash } = await import("node:crypto");
  assert.equal(sha256Hex("se2026-3206"), createHash("sha256").update("se2026-3206").digest("hex"));
  assert.equal(EXPORT_DUPLICATE_WARN_HOURS, 3);

  const cekName = buildExportFileName({ fileKind: "konfirmasi", mode: "CEK", date: new Date("2026-12-08T06:00:00Z") });
  const setorName = buildExportFileName({ fileKind: "kbli", mode: "SETOR", batchNumber: 2, date: new Date("2026-12-08T06:00:00Z") });
  assert.ok(cekName.endsWith("_CEK.xlsx"));
  assert.ok(setorName.includes("_Batch-02_"));

  // Duplicate warning: < 3h warns, >= 3h ignores
  const now = Date.parse("2026-12-08T10:00:00Z");
  const batches = [
    { id: "b1", file_kind: "kbli", batch_number: 1, status: "MENUNGGU_DISETOR", downloaded_by_name: "ega", downloaded_at: "2026-12-08T08:30:00Z" },
    { id: "b2", file_kind: "ipas", batch_number: 1, status: "MENUNGGU_DISETOR", downloaded_by_name: "dummy", downloaded_at: "2026-12-08T07:00:00Z" },
  ];
  assert.equal(findRecentPendingBatch({ batches, fileKind: "kbli", nowMs: now })?.id, "b1");
  assert.equal(findRecentPendingBatch({ batches, fileKind: "ipas", nowMs: now }), null);

  // Strict downloader-only management & newer pending batch detection
  assert.equal(canActorManageBatch(batches[0], "ega"), true);
  assert.equal(canActorManageBatch(batches[0], "dummy"), false);
  const moreBatches = [
    ...batches,
    { id: "b3", file_kind: "kbli", batch_number: 2, status: "MENUNGGU_DISETOR", downloaded_by_name: "dummy", downloaded_at: "2026-12-08T09:15:00Z" },
  ];
  assert.equal(findNewerPendingBatch({ batches: moreBatches, targetBatch: batches[0] })?.batch_number, 2);

  // Batch #1 Disetor -> items BARU -> then unchanged LAMA, changed REVISI (including revert to original KBLI)
  const batch1Items = [
    { row_key: "A1|1", assignment_id: "A1", index1: "1", nama_usaha: "TOKO 1", status_verifikasi: "Sudah Verifikasi (Usulan)", kategori_final: "G", kbli_final: "47211", alasan: "Ubah KBLI", updated_by_name: "ega" },
    { row_key: "A2|1", assignment_id: "A2", index1: "1", nama_usaha: "TOKO 2", status_verifikasi: "Sudah Verifikasi (Tetap)", kategori_final: "G", kbli_final: "47111", alasan: "Sesuai", updated_by_name: "dummy" },
  ];
  const res1 = classifyBatchItems({ fileKind: "kbli", rawItems: batch1Items, lastDisetorItemsMap: new Map() });
  assert.deepEqual(res1.counts, { BARU: 2, LAMA: 0, REVISI: 0 });

  const disetorMap = new Map(res1.items.map((it) => [it.item_key, it]));
  // Reverted A1|1 back to original kbli 47111 (Tetap), kept A2|1 unchanged, added A3|1 new
  const batch2Items = [
    { row_key: "A1|1", assignment_id: "A1", index1: "1", nama_usaha: "TOKO 1", status_verifikasi: "Sudah Verifikasi (Tetap)", kategori_final: "G", kbli_final: "47111", alasan: "Dikembalikan awal", updated_by_name: "ega" },
    { row_key: "A2|1", assignment_id: "A2", index1: "1", nama_usaha: "TOKO 2", status_verifikasi: "Sudah Verifikasi (Tetap)", kategori_final: "G", kbli_final: "47111", alasan: "Sesuai", updated_by_name: "dummy" },
    { row_key: "A3|1", assignment_id: "A3", index1: "1", nama_usaha: "TOKO 3", status_verifikasi: "Sudah Verifikasi (Usulan)", kategori_final: "I", kbli_final: "56101", alasan: "Katering", updated_by_name: "ega" },
  ];
  const res2 = classifyBatchItems({ fileKind: "kbli", rawItems: batch2Items, lastDisetorItemsMap: disetorMap });
  assert.deepEqual(res2.counts, { BARU: 1, LAMA: 1, REVISI: 1 });
  assert.equal(res2.items.find((x) => x.item_key === "A1|1")?.marker_status, "REVISI");
  assert.equal(res2.items.find((x) => x.item_key === "A2|1")?.marker_status, "LAMA");
  assert.equal(res2.items.find((x) => x.item_key === "A3|1")?.marker_status, "BARU");
});

test("Excel CEK and SETOR modes render BACA DULU, Penanda Baris colors, Ringkasan Ekspor, and Riwayat Perubahan KBLI cleanly", async () => {
  const wbSrc = new ExcelJS.Workbook();
  const ws = wbSrc.addWorksheet("Sheet1");
  const hdr = new Array(28).fill("");
  hdr[0] = "Assignment ID";
  hdr[1] = "Index 1";
  hdr[6] = "Nama Usaha";
  hdr[14] = "Kategori Asal";
  hdr[15] = "KBLI Asal";
  hdr[24] = "Status";
  hdr[26] = "Kategori Final";
  hdr[27] = "KBLI Final";
  ws.addRow(hdr);
  const r2 = new Array(28).fill("");
  r2[0] = "ID1";
  r2[1] = "1";
  r2[6] = "TOKO SATU";
  r2[14] = "G";
  r2[15] = "47111";
  ws.addRow(r2);
  const r3 = new Array(28).fill("");
  r3[0] = "ID2";
  r3[1] = "1";
  r3[6] = "TOKO DUA BELUM DICEK";
  r3[14] = "G";
  r3[15] = "47112";
  ws.addRow(r3);
  const srcBuf = await wbSrc.xlsx.writeBuffer();
  const parsed = await parseKbliWorkbook(srcBuf);

  const decs = {
    "ID1|1": { status_verifikasi: "Sudah Verifikasi (Tetap)", kategori_final: "G", kbli_final: "47111", updated_by_name: "ega" },
  };

  // (a) Mode CEK without any Disetor batch yet: front sheet BACA DULU + Penanda Baris (all BARU, blank Tgl/Batch) + Ringkasan
  const cekOut = await exportVerifiedKbliBuffer(srcBuf, parsed.records, decs, { mode: "CEK" });
  const wbCek = new ExcelJS.Workbook();
  await wbCek.xlsx.load(cekOut.buffer);
  assert.equal(wbCek.worksheets[0].name, "BACA DULU");
  assert.equal(wbCek.worksheets[0].getCell("A1").value, "DRAFT - BUKAN UNTUK DISETOR");
  const bacaNoteNoDisetor = String(wbCek.worksheets[0].getCell("B7").value || "");
  assert.match(bacaNoteNoDisetor, /Jika belum ada batch Disetor, semua baris berstatus BARU/);
  assert.equal(wbCek.getWorksheet("Sheet1").getCell(2, 25).value, "Sudah Verifikasi (Tetap)");
  assert.equal(wbCek.getWorksheet("Sheet1").getCell(3, 25).value, "");

  const penandaCek = wbCek.getWorksheet("Penanda Baris");
  assert.ok(penandaCek);
  assert.equal(penandaCek.getCell(2, 2).value, "ID1");
  assert.equal(penandaCek.getCell(2, 6).value, "BARU");
  assert.equal(penandaCek.getCell(2, 6).fill.fgColor.argb, "FFDCFCE7");
  assert.equal(penandaCek.getCell(2, 7).value, "");
  assert.equal(penandaCek.getCell(2, 8).value, "");

  const ringkasanCek = wbCek.getWorksheet("Ringkasan");
  assert.ok(ringkasanCek);
  assert.equal(ringkasanCek.getCell(9, 2).value, 1);
  assert.equal(ringkasanCek.getCell(9, 3).value, 0);
  assert.equal(ringkasanCek.getCell(9, 4).value, 0);
  assert.equal(ringkasanCek.getCell(9, 5).value, 1);

  // Mode SETOR: clean Sheet1/Sudah Diperiksa + Penanda Baris (green/gray/red) + Ringkasan Ekspor + Riwayat Perubahan KBLI
  const setorOut = await exportVerifiedKbliBuffer(srcBuf, parsed.records, decs, {
    mode: "SETOR",
    batch: { batch_number: 1, downloaded_by_name: "ega", downloaded_at: "2026-12-08T06:00:00Z" },
    markerItems: [
      { item_key: "ID1|1", id_assignment: "ID1", index_1: "1", label: "TOKO SATU", actor_name: "ega", marker_status: "BARU" },
    ],
    counts: { BARU: 1, LAMA: 0, REVISI: 0 },
    byActor: [{ actor_name: "ega", BARU: 1, LAMA: 0, REVISI: 0, total: 1 }],
    historyRows: [
      { assignment_id: "ID1", index1: "1", nama_usaha: "TOKO SATU", kbli_awal: "47111", kategori_awal: "G", kbli_final: "47111", kategori_final: "G", status_verifikasi: "Sudah Verifikasi (Tetap)", alasan: "Sesuai", changed_by_name: "ega", changed_at: "2026-12-08T06:00:00Z" },
    ],
  });
  const wbSetor = new ExcelJS.Workbook();
  await wbSetor.xlsx.load(setorOut.buffer);
  assert.equal(wbSetor.getWorksheet("Sheet1").getCell(1, 29).value, null);
  assert.equal(wbSetor.getWorksheet("Sudah Diperiksa").actualRowCount, 2);

  const penanda = wbSetor.getWorksheet("Penanda Baris");
  assert.ok(penanda);
  assert.equal(penanda.getCell(2, 2).value, "ID1");
  assert.equal(penanda.getCell(2, 6).value, "BARU");
  assert.equal(penanda.getCell(2, 6).fill.fgColor.argb, "FFDCFCE7");

  const ringkasan = wbSetor.getWorksheet("Ringkasan Ekspor");
  assert.ok(ringkasan);
  assert.equal(ringkasan.getCell(9, 2).value, 1);

  const riwayat = wbSetor.getWorksheet("Riwayat Perubahan KBLI");
  assert.ok(riwayat);
  assert.equal(riwayat.getCell(2, 4).value, "TOKO SATU");
  assert.equal(riwayat.getCell(2, 11).value, "ega");
});

test("Mode CEK computes read-only BARU/LAMA/REVISI from latest Disetor batch across konfirmasi & ipas without mutating batch history", async () => {
  // (b) Batch #1 Disetor exists; 1 row changed -> REVISI, 1 unchanged -> LAMA, 1 new -> BARU
  const existingBatches = [
    {
      id: "b1",
      file_kind: "konfirmasi",
      batch_number: 1,
      status: "DISETOR",
      downloaded_by_name: "ega",
      downloaded_at: "2026-12-08T05:00:00Z",
      confirmed_at: "2026-12-08T05:10:00Z",
    },
    {
      id: "b2",
      file_kind: "konfirmasi",
      batch_number: 2,
      status: "MENUNGGU_DISETOR",
      downloaded_by_name: "budi",
      downloaded_at: "2026-12-08T06:00:00Z",
      confirmed_at: null,
    },
  ];
  const latestDisetor = findLatestDisetorBatch({ batches: existingBatches, fileKind: "konfirmasi" });
  assert.equal(latestDisetor?.batch_number, 1);

  const disetorDrafts = [
    {
      source: "ekstrim",
      source_key: "ID1|1",
      id_assignment: "ID1",
      index_1: "1",
      nama_usaha: "USAHA SATU",
      ub_umkm: "UMKM",
      variabel: "[Blok II] R26b. Pengeluaran 2025: biaya produksi",
      deskripsi: "Penyesuaian biaya produksi awal",
      nilai_usulan: 1000000,
      target_sheet: "G,H",
      updated_by_name: "ega",
    },
    {
      source: "ekstrim",
      source_key: "ID2|1",
      id_assignment: "ID2",
      index_1: "1",
      nama_usaha: "USAHA DUA",
      ub_umkm: "UMKM",
      variabel: "[Blok II] R28c. Nilai total aset (31 Des 2025)",
      deskripsi: "Penyesuaian nilai aset tetap",
      nilai_usulan: 5000000,
      target_sheet: "G,H",
      updated_by_name: "ega",
    },
  ];
  const snap1 = classifyBatchItems({
    fileKind: "konfirmasi",
    rawItems: collectCurrentExportItems({ fileKind: "konfirmasi", konfirmasiDrafts: disetorDrafts }),
    lastDisetorItemsMap: new Map(),
  });
  const disetorMap = new Map(snap1.items.map((x) => [x.item_key, x]));

  const currentDrafts = [
    { ...disetorDrafts[0], nilai_usulan: 2200000 }, // changed -> REVISI
    disetorDrafts[1], // unchanged -> LAMA
    {
      source: "ekstrim",
      source_key: "ID3|1",
      id_assignment: "ID3",
      index_1: "1",
      nama_usaha: "USAHA TIGA BARU",
      ub_umkm: "UMKM",
      variabel: "[Blok II] R24c1. Total pekerja (laki-laki + perempuan)",
      deskripsi: "Jumlah pekerja disarankan menjadi 4 orang.",
      nilai_usulan: 4,
      target_sheet: "G,H",
      updated_by_name: "budi",
    }, // new -> BARU
  ];

  const wbSrcKonf = new ExcelJS.Workbook();
  const wsGH = wbSrcKonf.addWorksheet("G,H");
  wsGH.addRow(["A", "Kab", "Kec", "Desa", "SLS", "SubSLS", "ID", "Idx1", "CID", "Nama", "UB", "Var", "Desc", "Val", "TL"]);
  wsGH.addRow(["No"]);
  const srcKonfBuf = await wbSrcKonf.xlsx.writeBuffer();

  const snapshotBatchesBefore = JSON.stringify(existingBatches);
  const cekKonf = await exportKonfirmasiBuffer(srcKonfBuf, currentDrafts, new Set(), new Set(), {
    mode: "CEK",
    lastDisetorItemsMap: disetorMap,
    lastDisetorBatch: latestDisetor,
  });
  // (c) Verify read-only CEK mode did not mutate batch list or batch numbering
  assert.equal(JSON.stringify(existingBatches), snapshotBatchesBefore);
  assert.equal(Math.max(...existingBatches.map((b) => b.batch_number)) + 1, 3);

  const wbKonfCek = new ExcelJS.Workbook();
  await wbKonfCek.xlsx.load(cekKonf.buffer);
  assert.equal(wbKonfCek.worksheets[0].name, "BACA DULU");
  assert.match(String(wbKonfCek.worksheets[0].getCell("B7").value || ""), /batch Disetor terakhir \(#1,/);
  assert.equal(wbKonfCek.getWorksheet("G,H").getCell(3, 14).value, 2200000);

  const penandaKonf = wbKonfCek.getWorksheet("Penanda Baris");
  assert.ok(penandaKonf);
  // Row 2: REVISI (red fill, Batch #1 + Tgl Ekspor filled)
  assert.equal(penandaKonf.getCell(2, 6).value, "REVISI");
  assert.equal(penandaKonf.getCell(2, 6).fill.fgColor.argb, "FFFEE2E2");
  assert.equal(penandaKonf.getCell(2, 8).value, "Batch #1");
  assert.ok(String(penandaKonf.getCell(2, 7).value || "").includes("Des 2026"));
  // Row 3: LAMA (gray fill, Batch #1 + Tgl Ekspor filled)
  assert.equal(penandaKonf.getCell(3, 6).value, "LAMA");
  assert.equal(penandaKonf.getCell(3, 6).fill.fgColor.argb, "FFE2E8F0");
  assert.equal(penandaKonf.getCell(3, 8).value, "Batch #1");
  assert.ok(String(penandaKonf.getCell(3, 7).value || "").includes("Des 2026"));
  // Row 4: BARU (green fill, Tgl Ekspor & Batch blank)
  assert.equal(penandaKonf.getCell(4, 6).value, "BARU");
  assert.equal(penandaKonf.getCell(4, 6).fill.fgColor.argb, "FFDCFCE7");
  assert.equal(penandaKonf.getCell(4, 7).value, "");
  assert.equal(penandaKonf.getCell(4, 8).value, "");

  const ringkasanKonf = wbKonfCek.getWorksheet("Ringkasan");
  assert.ok(ringkasanKonf);
  assert.equal(ringkasanKonf.getCell(9, 2).value, 1); // BARU
  assert.equal(ringkasanKonf.getCell(9, 3).value, 1); // LAMA
  assert.equal(ringkasanKonf.getCell(9, 4).value, 1); // REVISI
  assert.equal(ringkasanKonf.getCell(9, 5).value, 3); // Total

  // Also verify IPAS CEK export includes BACA DULU, Penanda Baris, Ringkasan
  const wbSrcIpas = new ExcelJS.Workbook();
  const wsIpas = wbSrcIpas.addWorksheet("Sheet1");
  wsIpas.addRow(["No", "Nama", "Kab", "Desk", "Var", "Rule"]);
  const srcIpasBuf = await wbSrcIpas.xlsx.writeBuffer();
  const ipasCek = await exportIpasBuffer(
    srcIpasBuf,
    [{ id: "ip1", satker: "3206", deskripsi: "Uji IPAS", variabel: "semua variabel", rule: "> 0", created_by_name: "ega" }],
    { mode: "CEK" }
  );
  const wbIpasCek = new ExcelJS.Workbook();
  await wbIpasCek.xlsx.load(ipasCek.buffer);
  assert.equal(wbIpasCek.worksheets[0].name, "BACA DULU");
  assert.equal(wbIpasCek.getWorksheet("Penanda Baris").getCell(2, 6).value, "BARU");
  assert.equal(wbIpasCek.getWorksheet("Penanda Baris").getCell(2, 7).value, "");
  assert.equal(wbIpasCek.getWorksheet("Penanda Baris").getCell(2, 8).value, "");
  assert.equal(wbIpasCek.getWorksheet("Ringkasan").getCell(9, 2).value, 1);
});

test("Team actor modal helpers keep active actor first, sort alphabetically, filter, and prevent case/space duplicates", () => {
  const list = [
    { name: "Zara", has_work: false },
    { name: "ega", has_work: true },
    { name: "Budi Santoso", has_work: true },
    { name: "Andi", has_work: false },
  ];
  const sorted = sortAndFilterTeamActors(list, "ega", "");
  assert.deepEqual(
    sorted.map((x) => x.name),
    ["ega", "Andi", "Budi Santoso", "Zara"]
  );
  const searched = sortAndFilterTeamActors(list, "ega", "budi");
  assert.deepEqual(
    searched.map((x) => x.name),
    ["Budi Santoso"]
  );

  assert.equal(isDuplicateActorName(list, "  EGA  "), true);
  assert.equal(isDuplicateActorName(list, "  budi   santoso "), true);
  assert.equal(isDuplicateActorName(list, "Budi", "Zara"), false);
  assert.equal(isDuplicateActorName(list, "  ega ", "ega"), false);
});

test("buildEkstrimVariableDeskripsi assigns relevant descriptions per variable and rejects leaked worker notes", () => {
  const orig = {
    kategori: "G",
    kbli_akhir: "45201",
    skala_usaha: "Mikro",
    tk_laki: 4000000,
    tk_pr: 0,
    total_tk_jk: 4000000,
    pendapatan_utama_tahun: 50000000,
    biaya_produksi_tahun: 18000000,
    biaya_pembelian_tahun: 0,
    biaya_operasional_tahun: 2000000,
    biaya_upah_tahun: 0,
    total_aset_tahun: 5000000,
  };
  const sim = simulateHealthyFix(orig);
  const changed = getChangedSuggestionVars(orig, sim);
  assert.ok(changed.includes("tk_total"));
  assert.ok(changed.includes("biaya_produksi"));
  assert.ok(changed.includes("biaya_pembelian"));
  assert.ok(changed.includes("total_aset"));

  const leakedWorkerMsg = "Jumlah pekerja tidak wajar (4.000.000 orang) disarankan menjadi 4 orang.";
  assert.equal(isKonfirmasiDeskripsiMismatch("[Blok II] R26b. Pengeluaran 2025: biaya produksi", leakedWorkerMsg), true);
  assert.equal(isKonfirmasiDeskripsiMismatch("[Blok II] R28c. Nilai total aset (31 Des 2025)", leakedWorkerMsg), true);
  assert.equal(isKonfirmasiDeskripsiMismatch("[Blok II] R26c. Pengeluaran 2025: biaya pembelian barang yang terjual", leakedWorkerMsg), true);
  assert.equal(isKonfirmasiDeskripsiMismatch("[Blok II] R24c1. Total pekerja (laki-laki + perempuan)", leakedWorkerMsg), false);

  const descTkTotal = buildEkstrimVariableDeskripsi({
    varKey: "tk_total",
    variabel: "[Blok II] R24c1. Total pekerja (laki-laki + perempuan)",
    origRec: orig,
    sim,
    origVal: orig.total_tk_jk,
    nextVal: sim.total_tk_jk,
    customNote: leakedWorkerMsg,
  });
  const descProd = buildEkstrimVariableDeskripsi({
    varKey: "biaya_produksi",
    variabel: "[Blok II] R26b. Pengeluaran 2025: biaya produksi",
    origRec: orig,
    sim,
    origVal: orig.biaya_produksi_tahun,
    nextVal: sim.biaya_produksi_tahun,
    customNote: leakedWorkerMsg,
  });
  const descBeli = buildEkstrimVariableDeskripsi({
    varKey: "biaya_pembelian",
    variabel: "[Blok II] R26c. Pengeluaran 2025: biaya pembelian barang yang terjual",
    origRec: orig,
    sim,
    origVal: orig.biaya_pembelian_tahun,
    nextVal: sim.biaya_pembelian_tahun,
    customNote: leakedWorkerMsg,
  });
  const descAset = buildEkstrimVariableDeskripsi({
    varKey: "total_aset",
    variabel: "[Blok II] R28c. Nilai total aset (31 Des 2025)",
    origRec: orig,
    sim,
    origVal: orig.total_aset_tahun,
    nextVal: sim.total_aset_tahun,
    customNote: "Konfirmasi pemilik bengkel",
  });

  assert.match(descTkTotal, /pekerja/i);
  assert.doesNotMatch(descProd, /Jumlah pekerja tidak wajar/i);
  assert.match(descProd, /produksi/i);
  assert.doesNotMatch(descBeli, /Jumlah pekerja tidak wajar/i);
  assert.match(descBeli, /pembelian/i);
  assert.doesNotMatch(descAset, /Jumlah pekerja tidak wajar/i);
  assert.match(descAset, /aset/i);
  assert.match(descAset, /Catatan: Konfirmasi pemilik bengkel/);
});

test("Monitor account table hides internal system & inactive accounts, keeps dummy/test accounts visible, sorts numeric columns, and caps chips", () => {
  assert.equal(isSystemActor("Sync Portal"), true);
  assert.equal(isSystemActor("Tim 3206"), true);
  assert.equal(isSystemActor("dummy-qa"), false);
  assert.equal(isTestOrDummyActor("dummy-qa"), true);
  assert.equal(isTestOrDummyActor("Uji Coba"), true);
  assert.equal(isSystemActor("Ega"), false);
  assert.equal(isSystemActor("Timothy"), false);

  const actors4 = [
    {
      name: "Ega",
      last_activity_at: "2026-12-09T07:00:00Z",
      kbli_total: 120,
      kbli_changed: 30,
      kbli_kept: 90,
      konfirmasi_total: 40,
      konfirmasi_ekstrim: 10,
      ipas_drafts_count: 3,
      ipas_uploads_count: 1,
      source_uploads_count: 2,
      logs_count: 15,
      kbli_categories: [
        { kategori: "G", label: "Perdagangan", count: 60 },
        { kategori: "C", label: "Industri", count: 30 },
        { kategori: "I", label: "Akomodasi", count: 20 },
        { kategori: "S", label: "Jasa Lain", count: 7 },
        { kategori: "M", label: "Profesional", count: 3 },
      ],
    },
    {
      name: "Budi",
      last_activity_at: "2026-12-09T08:00:00Z",
      kbli_total: 80,
      kbli_changed: 50,
      kbli_kept: 30,
      konfirmasi_total: 55,
      konfirmasi_ekstrim: 5,
      ipas_drafts_count: 7,
      ipas_uploads_count: 2,
      source_uploads_count: 0,
      logs_count: 10,
      kbli_categories: [{ kategori: "G", label: "Perdagangan", count: 80 }],
    },
    {
      name: "Sync Bot",
      last_activity_at: "2026-12-09T09:00:00Z",
      kbli_total: 999,
      kbli_changed: 500,
      kbli_kept: 499,
      konfirmasi_total: 999,
      konfirmasi_ekstrim: 99,
      ipas_drafts_count: 20,
      ipas_uploads_count: 5,
      source_uploads_count: 5,
      logs_count: 50,
      kbli_categories: [],
    },
    {
      name: "dummy tester",
      last_activity_at: "2026-12-09T06:00:00Z",
      kbli_total: 10,
      kbli_changed: 4,
      kbli_kept: 6,
      konfirmasi_total: 4,
      konfirmasi_ekstrim: 0,
      ipas_drafts_count: 1,
      ipas_uploads_count: 0,
      source_uploads_count: 0,
      logs_count: 2,
      kbli_categories: [],
    },
    {
      name: "Petugas Pasif",
      last_activity_at: "2026-12-09T09:30:00Z",
      kbli_total: 0,
      kbli_changed: 0,
      kbli_kept: 0,
      konfirmasi_total: 0,
      konfirmasi_ekstrim: 0,
      ipas_drafts_count: 0,
      ipas_uploads_count: 0,
      source_uploads_count: 0,
      logs_count: 0,
      kbli_categories: [],
    },
  ];

  assert.equal(hasActorActivity(actors4[4]), false);

  // Default: system (Sync Bot) & inactive (Petugas Pasif) hidden; dummy/test stays visible until deleted from DB
  const defaultModel = buildAccountTableModel(actors4);
  assert.equal(defaultModel.totalVisibleCount, 3);
  assert.equal(defaultModel.visibleRows.length, 3);
  assert.deepEqual(
    defaultModel.visibleRows.map((a) => a.name),
    ["Budi", "Ega", "dummy tester"]
  );
  assert.equal(defaultModel.hiddenSystemCount, 1);
  assert.equal(defaultModel.hiddenInactiveCount, 1);
  // Team totals exclude internal system (Sync Bot) & inactive, include currently shown accounts
  assert.equal(defaultModel.teamTotals.account_count, 3);
  assert.equal(defaultModel.teamTotals.kbli_total, 210);
  assert.equal(defaultModel.teamTotals.konfirmasi_total, 99);
  assert.equal(defaultModel.teamTotals.konfirmasi_ekstrim, 15);
  assert.equal(defaultModel.visibleRows[2].is_test_actor, true);

  // Category chip cap (max 3 + overflow)
  const egaChips = formatCategoryChips(actors4[0].kbli_categories, 3);
  assert.deepEqual(
    egaChips.visible.map((c) => c.kategori),
    ["G", "C", "I"]
  );
  assert.equal(egaChips.overflowCount, 2);

  // Numeric sorting across 12 accounts
  const manyActors = Array.from({ length: 12 }, (_, idx) => ({
    name: `Petugas ${idx + 1}`,
    last_activity_at: `2026-12-09T0${Math.min(9, idx)}:00:00Z`,
    kbli_total: (idx + 1) * 10,
    kbli_changed: 12 - idx,
    kbli_kept: (idx + 1) * 5,
    konfirmasi_total: idx * 3,
    konfirmasi_ekstrim: idx % 4,
    ipas_drafts_count: 15 - idx,
    ipas_uploads_count: idx % 3,
    source_uploads_count: 1,
    logs_count: idx + 1,
    kbli_categories: [],
  }));
  const manyModel = buildAccountTableModel(manyActors, { sortBy: "kbli_changed", sortDir: "desc" });
  assert.equal(manyModel.visibleRows.length, 12);
  assert.equal(manyModel.visibleRows[0].name, "Petugas 1");
  const sortedUploadAsc = sortActorRows(manyModel.visibleRows, "upload_total", "asc");
  assert.ok(sortedUploadAsc[0].upload_total <= sortedUploadAsc[sortedUploadAsc.length - 1].upload_total);
});

test("Monitor tabs normalize query params, match quick activity chips, and group consecutive logs within 5 minutes", () => {
  assert.equal(normalizeMonitorTab(null), "akun");
  assert.equal(normalizeMonitorTab(""), "akun");
  assert.equal(normalizeMonitorTab("unknown"), "akun");
  assert.equal(normalizeMonitorTab("akun"), "akun");
  assert.equal(normalizeMonitorTab("kategori"), "kategori");
  assert.equal(normalizeMonitorTab("RIWAYAT"), "riwayat");

  const logs = [
    { id: "1", action_type: "kbli", actor_name: "Ega", summary: "Simpan 1 keputusan KBLI", created_at: "2026-12-09T08:04:00Z" },
    { id: "2", action_type: "kbli", actor_name: "ega", summary: "Simpan 1 keputusan KBLI", created_at: "2026-12-09T08:02:00Z" },
    { id: "3", action_type: "kbli", actor_name: "Ega", summary: "Simpan 1 keputusan KBLI", created_at: "2026-12-09T08:00:00Z" },
    // Same type & actor & summary, but > 5 min gap from 08:00 -> separate group
    { id: "4", action_type: "kbli", actor_name: "Ega", summary: "Simpan 1 keputusan KBLI", created_at: "2026-12-09T07:54:00Z" },
    { id: "5", action_type: "konfirmasi", actor_name: "Budi", summary: "Unduh Setor Konfirmasi Data Batch #1 (5 baris)", created_at: "2026-12-09T07:50:00Z" },
    { id: "6", action_type: "source_sync", actor_name: "Ega", summary: "Upload KBLI: 3206.xlsx", created_at: "2026-12-09T07:45:00Z" },
    { id: "7", action_type: "ipas_result", actor_name: "Budi", summary: "Upload Hasil IPAS: hasil.xlsx", created_at: "2026-12-09T07:40:00Z" },
    { id: "8", action_type: "ipas", actor_name: "Budi", summary: "Tambah permintaan IPAS: Cek 47111", created_at: "2026-12-09T07:35:00Z" },
    { id: "9", action_type: "ekstrim", actor_name: "Ega", summary: "Simpan penyesuaian data ekstrim (ID1|1)", created_at: "2026-12-09T07:30:00Z" },
  ];

  // Consecutive identical logs < 5 minutes collapse cleanly into x3
  const grouped = groupConsecutiveLogs(logs);
  assert.equal(grouped[0].count, 3);
  assert.equal(grouped[0].items.length, 3);
  assert.equal(grouped[1].count, 1);
  assert.equal(grouped.length, 7);

  // Quick activity chips classify KBLI, Konfirmasi, IPAS, Unduh/Batch, and Upload distinctly
  assert.equal(isBatchActivityLog(logs[4]), true);
  assert.equal(matchesLogQuickChip(logs[0], "kbli"), true);
  assert.equal(matchesLogQuickChip(logs[4], "kbli"), false);
  assert.equal(matchesLogQuickChip(logs[4], "konfirmasi"), false);
  assert.equal(matchesLogQuickChip(logs[4], "batch"), true);
  assert.equal(matchesLogQuickChip(logs[8], "konfirmasi"), true);
  assert.equal(matchesLogQuickChip(logs[7], "ipas"), true);
  assert.equal(matchesLogQuickChip(logs[6], "upload"), true);
  assert.equal(matchesLogQuickChip(logs[5], "upload"), true);
});

test("Konfirmasi Excel export normalizes messy template rows across all 9 PJK sheets (N4-N5 alignment, B6/E6 fills, I,J #,##0, B,D,E #REF!, col B width)", async () => {
  const konfPath = path.join(INPUT_DIR, "3206_Konfirmasi_Data.xlsx");
  if (!fs.existsSync(konfPath)) return;

  const srcBuf = fs.readFileSync(konfPath);
  const pjkTargetSheets = [
    "A",
    "B,D,E",
    "C",
    "F",
    "I,J,K,L,S,T(95)",
    "G,H",
    "V",
    "M,N,O,Q, R(86,88906-88907)",
    "R(87,88101-88905),T(94)",
  ];
  const drafts = pjkTargetSheets.flatMap((sn, sIdx) =>
    Array.from({ length: 5 }, (_, idx) => ({
      id: `fmt-${sIdx}-${idx}`,
      source: "kbli",
      id_assignment: `AID-FMT-${sIdx}-${idx + 1}`,
      index_1: "1",
      nama_usaha: `TOKO TEST ${sIdx}-${idx + 1}`,
      kab_kota: "Kabupaten Tasikmalaya",
      kecamatan: "SINGAPARNA",
      desa: "SINGAPARNA",
      sls: "001",
      sub_sls: "00",
      ub_umkm: "UMKM",
      variabel: "[Blok I] R9g. Kode KBLI 5 digit",
      deskripsi: "Perbaikan KBLI",
      nilai_usulan: "47111",
      target_sheet: sn,
      tindak_lanjut: "Belum",
    }))
  );

  const out = await exportKonfirmasiBuffer(srcBuf, drafts, new Set(), new Set(), { mode: "PLAIN" });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(out.buffer);

  for (const sn of pjkTargetSheets) {
    const ws = wb.getWorksheet(sn);
    assert.ok(ws, `Sheet ${sn} must exist`);
    assert.ok(ws.getColumn(2).width >= 23, `${sn} col B width >= 23`);

    // Verify no broken #REF! or stray P/Q validations remain anywhere
    const dvEntries = Object.entries(ws.dataValidations?.model || {});
    assert.equal(
      dvEntries.some(([k, v]) => /^[PQ]/.test(k) || JSON.stringify(v.formulae).includes("#REF!")),
      false,
      `${sn} must not have #REF! or stray P/Q dataValidations`
    );

    // Verify clean conditional formatting ranges
    assert.equal(ws.conditionalFormattings.length, 2, `${sn} must have exactly 2 clean CF blocks`);

    // Locate the first newly-written draft row on this sheet and inspect it + next empty normalized rows
    let startRow = 3;
    for (let r = 3; r <= ws.rowCount; r += 1) {
      if (String(ws.getCell(r, 10).value || "").startsWith("TOKO TEST ")) {
        startRow = r;
        break;
      }
    }
    for (let r = startRow; r <= startRow + 9; r += 1) {
      assert.equal(ws.getCell(r, 1).value?.formula, `IF(COUNTA(B${r}:P${r})=0,"",ROW()-2)`);
      assert.equal(ws.getCell(r, 1).value?.sharedFormula, undefined);
      assert.equal(ws.getCell(r, 14).alignment?.horizontal, "left", `${sn} N${r} left aligned`);
      assert.equal(ws.getCell(r, 14).alignment?.wrapText, true);
      assert.equal(ws.getCell(r, 2).fill?.pattern, "none", `${sn} B${r} no stray fill`);
      assert.equal(ws.getCell(r, 2).alignment?.horizontal, "left");
      assert.equal(ws.getCell(r, 2).alignment?.wrapText, true);
      assert.equal(ws.getCell(r, 2).numFmt, "@", `${sn} B${r} text format (no #,##0)`);
      assert.equal(ws.getCell(r, 2).font?.name, "Arial");
      assert.equal(ws.getCell(r, 2).font?.size, 10);
      assert.equal(ws.getCell(r, 5).fill?.pattern, "none", `${sn} E${r} no stray fill`);
      assert.equal(ws.getCell(r, 5).alignment?.horizontal, "center", `${sn} E${r} centered`);
      assert.equal(ws.getCell(r, 5).font?.name, "Arial");
      assert.equal(ws.getCell(r, 11).fill?.fgColor?.argb, "FFEAF2FA");
    }
  }
});

test("Full backup/restore cycle (cadangkan -> ubah/hapus -> pulihkan) restores exact row counts and binary payloads across all tables", async () => {
  const sampleBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00, 0xaa, 0xbb]);
  const db = {
    team_actors: [
      { name: "ega", satker: "3206", created_at: "2026-12-01T01:00:00.000Z", last_active_at: "2026-12-09T02:00:00.000Z" },
      { name: "diana", satker: "3206", created_at: "2026-12-01T01:00:00.000Z", last_active_at: "2026-12-09T01:00:00.000Z" },
    ],
    source_sync_status: [
      {
        slot_key: "kbli",
        satker: "3206",
        file_name: "3206_KBLI_Test.xlsx",
        file_last_modified: "2026-12-08T00:00:00.000Z",
        file_sha256: "abc123",
        file_size_bytes: sampleBytes.length,
        row_count: 1,
        delta_summary: "Initial",
        synced_by_name: "ega",
        synced_at: "2026-12-08T01:00:00.000Z",
      },
    ],
    source_files: [
      {
        slot_key: "kbli",
        satker: "3206",
        file_name: "3206_KBLI_Test.xlsx",
        file_last_modified: "2026-12-08T00:00:00.000Z",
        file_bytes: sampleBytes,
        parsed_json: { summary: { total: 1 }, records: [{ row_key: "rk-1" }] },
        synced_by_name: "ega",
        updated_at: "2026-12-08T01:00:00.000Z",
      },
    ],
    kbli_decisions: [
      {
        row_key: "rk-1",
        satker: "3206",
        assignment_id: "AID-1",
        index1: "1001",
        status_verifikasi: "Sudah Verifikasi",
        kategori_final: "G",
        kbli_final: "47111",
        remark_code: "#DC_01",
        alasan: "Sesuai toko kelontong",
        sync_konfirmasi: true,
        target_sheet: "G,H",
        settled_in_excel: true,
        updated_by_name: "ega",
        updated_at: "2026-12-08T02:00:00.000Z",
      },
      {
        row_key: "rk-2",
        satker: "3206",
        assignment_id: "AID-2",
        index1: "2001",
        status_verifikasi: "Sudah Verifikasi",
        kategori_final: "I",
        kbli_final: "56101",
        remark_code: "#DC_00",
        alasan: "Sesuai",
        sync_konfirmasi: false,
        target_sheet: "",
        settled_in_excel: false,
        updated_by_name: "diana",
        updated_at: "2026-12-08T03:00:00.000Z",
      },
    ],
    ekstrim_decisions: [
      {
        row_key: "ek-1",
        satker: "3206",
        payload: { status: "disesuaikan", nilai: 50000000 },
        updated_by_name: "ega",
        updated_at: "2026-12-08T04:00:00.000Z",
      },
    ],
    konfirmasi_drafts: [
      {
        id: "kd-1",
        satker: "3206",
        source: "kbli",
        source_key: "rk-1",
        target_sheet: "G,H",
        kab_kota: "Kabupaten Tasikmalaya",
        kecamatan: "SINGAPARNA",
        desa: "SINGAPARNA",
        sls: "001",
        sub_sls: "00",
        id_assignment: "AID-1",
        index_1: "1001",
        code_identity: "AID-1|1001",
        nama_usaha: "TOKO CONTOH",
        ub_umkm: "UMKM",
        variabel: "[Blok I] R9g. Kode KBLI 5 digit",
        deskripsi: "Perbaikan KBLI: Perdagangan Eceran",
        nilai_usulan: "47111",
        tindak_lanjut: "Belum",
        keterangan: "",
        kategori: "G",
        kbli: "47111",
        nilai_asal: "47211",
        updated_by_name: "ega",
        updated_at: "2026-12-08T02:00:00.000Z",
      },
    ],
    ipas_drafts: [
      {
        id: "ip-1",
        satker: "3206",
        nama: "ega",
        deskripsi: "Cek NTB minus 47111",
        variabel: "semua variabel",
        rule: "Kab. Tasikmalaya (3206), KBLI 47111\n- total biaya > pendapatan",
        created_by_name: "ega",
        created_at: "2026-12-08T05:00:00.000Z",
      },
    ],
    ipas_result_files: [
      {
        id: "irf-1",
        satker: "3206",
        file_name: "hasil_ipas_1.xlsx",
        file_sha256: "deadbeef",
        row_count: 1,
        records_json: [{ row_key: "ek-1" }],
        uploaded_by_name: "diana",
        uploaded_at: "2026-12-08T06:00:00.000Z",
      },
    ],
    kbli_decision_history: [
      {
        id: "hist-1",
        satker: "3206",
        row_key: "rk-1",
        assignment_id: "AID-1",
        index1: "1001",
        nama_usaha: "TOKO CONTOH",
        kbli_awal: "47211",
        kategori_awal: "G",
        kbli_final: "47111",
        kategori_final: "G",
        status_verifikasi: "Sudah Verifikasi",
        alasan: "Sesuai toko kelontong",
        changed_by_name: "ega",
        changed_at: "2026-12-08T02:00:00.000Z",
      },
    ],
    export_batches: [
      {
        id: "batch-1",
        satker: "3206",
        file_kind: "konfirmasi",
        batch_number: 1,
        status: "DISETOR",
        superseded_by_batch_no: null,
        file_name: "3206_Konfirmasi_Data_Batch_1.xlsx",
        row_count: 1,
        summary_json: { baru: 1, lama: 0, revisi: 0 },
        downloaded_by_name: "ega",
        downloaded_at: "2026-12-08T07:00:00.000Z",
        confirmed_at: "2026-12-08T07:10:00.000Z",
        updated_at: "2026-12-08T07:10:00.000Z",
      },
    ],
    export_batch_items: [
      {
        id: "ebi-1",
        batch_id: "batch-1",
        satker: "3206",
        file_kind: "konfirmasi",
        item_key: "AID-1|1001",
        actor_name: "ega",
        marker_status: "BARU",
        content_hash: "h123",
        snapshot_json: { id: "kd-1" },
      },
    ],
    sync_logs: [
      {
        id: "log-1",
        satker: "3206",
        action_type: "kbli",
        summary: "Verifikasi 1 usaha",
        actor_name: "ega",
        created_at: "2026-12-08T02:00:00.000Z",
      },
    ],
  };

  // Stateful mock Postgres client executing the repository SQL queries faithfully
  const mockClient = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, " ").trim();
      const parseJson = (v) => (typeof v === "string" ? JSON.parse(v) : v);

      if (s.startsWith("INSERT INTO sync_logs ")) {
        const [id, satker, action_type, summary, actor_name] = params;
        db.sync_logs.push({ id, satker, action_type, summary, actor_name, created_at: new Date().toISOString() });
        return { rows: [], rowCount: 1 };
      }
      if (s.startsWith("UPDATE team_actors SET last_active_at")) {
        return { rows: [], rowCount: 1 };
      }

      const selMatch = /^SELECT .+ FROM (\w+) WHERE satker = \$1/.exec(s);
      if (selMatch) {
        const tbl = selMatch[1];
        return { rows: db[tbl].filter((r) => r.satker === params[0]).map((r) => ({ ...r })) };
      }

      const delMatch = /^DELETE FROM (\w+) WHERE satker = \$1$/.exec(s);
      if (delMatch) {
        const tbl = delMatch[1];
        const before = db[tbl].length;
        db[tbl] = db[tbl].filter((r) => r.satker !== params[0]);
        if (tbl === "export_batches") {
          const remaining = new Set(db.export_batches.map((b) => b.id));
          db.export_batch_items = db.export_batch_items.filter((i) => remaining.has(i.batch_id));
        }
        return { rows: [], rowCount: before - db[tbl].length };
      }

      if (s.startsWith("INSERT INTO team_actors ")) {
        db.team_actors.push({ name: params[0], satker: params[1], created_at: params[2], last_active_at: params[3] });
      } else if (s.startsWith("INSERT INTO source_sync_status ")) {
        db.source_sync_status.push({
          slot_key: params[0], satker: params[1], file_name: params[2], file_last_modified: params[3],
          file_sha256: params[4], file_size_bytes: params[5], row_count: params[6], delta_summary: params[7],
          synced_by_name: params[8], synced_at: params[9],
        });
      } else if (s.startsWith("INSERT INTO source_files ")) {
        assert.ok(Buffer.isBuffer(params[4]), "Restored source_files.file_bytes must be Buffer");
        db.source_files.push({
          slot_key: params[0], satker: params[1], file_name: params[2], file_last_modified: params[3],
          file_bytes: params[4], parsed_json: parseJson(params[5]), synced_by_name: params[6], updated_at: params[7],
        });
      } else if (s.startsWith("INSERT INTO kbli_decisions ")) {
        db.kbli_decisions.push({
          row_key: params[0], satker: params[1], assignment_id: params[2], index1: params[3],
          status_verifikasi: params[4], kategori_final: params[5], kbli_final: params[6], remark_code: params[7],
          alasan: params[8], sync_konfirmasi: params[9], target_sheet: params[10], settled_in_excel: params[11],
          updated_by_name: params[12], updated_at: params[13],
        });
      } else if (s.startsWith("INSERT INTO ekstrim_decisions ")) {
        db.ekstrim_decisions.push({
          row_key: params[0], satker: params[1], payload: parseJson(params[2]), updated_by_name: params[3], updated_at: params[4],
        });
      } else if (s.startsWith("INSERT INTO konfirmasi_drafts ")) {
        db.konfirmasi_drafts.push({
          id: params[0], satker: params[1], source: params[2], source_key: params[3], target_sheet: params[4],
          kab_kota: params[5], kecamatan: params[6], desa: params[7], sls: params[8], sub_sls: params[9],
          id_assignment: params[10], index_1: params[11], code_identity: params[12], nama_usaha: params[13],
          ub_umkm: params[14], variabel: params[15], deskripsi: params[16], nilai_usulan: parseJson(params[17]),
          tindak_lanjut: params[18], keterangan: params[19], kategori: params[20], kbli: params[21],
          nilai_asal: params[22] === null ? null : parseJson(params[22]), settled_in_excel: params[23],
          updated_by_name: params[24], updated_at: params[25],
        });
      } else if (s.startsWith("INSERT INTO ipas_drafts ")) {
        db.ipas_drafts.push({
          id: params[0], satker: params[1], nama: params[2], deskripsi: params[3],
          variabel: params[4], rule: params[5], created_by_name: params[6], created_at: params[7],
        });
      } else if (s.startsWith("INSERT INTO ipas_result_files ")) {
        db.ipas_result_files.push({
          id: params[0], satker: params[1], file_name: params[2], file_sha256: params[3],
          row_count: params[4], records_json: parseJson(params[5]), uploaded_by_name: params[6], uploaded_at: params[7],
        });
      } else if (s.startsWith("INSERT INTO kbli_decision_history ")) {
        db.kbli_decision_history.push({
          id: params[0], satker: params[1], row_key: params[2], assignment_id: params[3], index1: params[4],
          nama_usaha: params[5], kbli_awal: params[6], kategori_awal: params[7], kbli_final: params[8],
          kategori_final: params[9], status_verifikasi: params[10], alasan: params[11],
          changed_by_name: params[12], changed_at: params[13],
        });
      } else if (s.startsWith("INSERT INTO export_batches ")) {
        db.export_batches.push({
          id: params[0], satker: params[1], file_kind: params[2], batch_number: params[3], status: params[4],
          superseded_by_batch_no: params[5], file_name: params[6], row_count: params[7], summary_json: parseJson(params[8]),
          downloaded_by_name: params[9], downloaded_at: params[10], confirmed_at: params[11], updated_at: params[12],
        });
      } else if (s.startsWith("INSERT INTO export_batch_items ")) {
        const hasParent = db.export_batches.some((b) => b.id === params[1]);
        assert.ok(hasParent, `Parent batch ${params[1]} must exist before inserting export_batch_items`);
        db.export_batch_items.push({
          id: params[0], batch_id: params[1], satker: params[2], file_kind: params[3], item_key: params[4],
          actor_name: params[5], marker_status: params[6], content_hash: params[7], snapshot_json: parseJson(params[8]),
        });
      } else {
        throw new Error(`Unhandled SQL in mockClient: ${s}`);
      }
      return { rows: [], rowCount: 1 };
    },
  };

  // 1. CADANGKAN (export snapshot)
  const snapshotObj = await exportBackupSnapshotDb({ actorName: "ega", recordLog: true }, mockClient);
  assert.equal(snapshotObj.format, BACKUP_FORMAT);
  assert.ok(buildBackupFileName(snapshotObj.created_at).startsWith("3206_SE2026_Snapshot_Cadangan_"));
  assert.equal(typeof snapshotObj.tables.source_files[0].file_bytes_b64, "string");
  assert.equal("file_bytes" in snapshotObj.tables.source_files[0], false);

  const jsonSerialized = JSON.stringify(snapshotObj);
  const expectedCounts = { ...snapshotObj.counts };
  assert.deepEqual(expectedCounts, {
    team_actors: 2,
    source_sync_status: 1,
    source_files: 1,
    kbli_decisions: 2,
    ekstrim_decisions: 1,
    konfirmasi_drafts: 1,
    ipas_drafts: 1,
    ipas_result_files: 1,
    kbli_decision_history: 1,
    export_batches: 1,
    export_batch_items: 1,
    sync_logs: 2, // log-1 + backup_snapshot
  });

  // 2. UBAH / HAPUS DATA UJI
  db.kbli_decisions.pop();
  db.kbli_decisions[0].kbli_final = "99999";
  db.konfirmasi_drafts = [];
  db.ipas_drafts = [];
  db.source_files = [];
  db.export_batch_items = [];
  db.export_batches = [];
  db.team_actors.push({ name: "intruders", satker: "3206", created_at: "2026-12-09T00:00:00Z", last_active_at: "2026-12-09T00:00:00Z" });
  db.ekstrim_decisions = [];

  assert.equal(db.konfirmasi_drafts.length, 0);
  assert.equal(db.source_files.length, 0);
  assert.equal(db.team_actors.length, 3);

  // 3. PULIHKAN (parse JSON -> validate -> restoreBackupSnapshotDb)
  const parsedFromDisk = validateBackupSnapshot(JSON.parse(jsonSerialized));
  const restoreRes = await restoreBackupSnapshotDb({ snapshot: parsedFromDisk, actorName: "ega", recordLog: false }, mockClient);
  assert.equal(restoreRes.ok, true);

  // 4. BANDINGKAN JUMLAH BARIS SEMUA TABEL & KONTENNYA
  const afterCounts = Object.fromEntries(BACKUP_TABLE_NAMES.map((tbl) => [tbl, db[tbl].length]));
  assert.deepEqual(afterCounts, expectedCounts);
  assert.equal(db.kbli_decisions[0].kbli_final, "47111");
  assert.equal(db.kbli_decisions[0].settled_in_excel, true);
  assert.equal(db.kbli_decisions[1].settled_in_excel, false);
  assert.equal(db.konfirmasi_drafts[0].nilai_asal, "47211");
  assert.equal(db.konfirmasi_drafts[0].settled_in_excel, false);
  assert.ok(Buffer.compare(db.source_files[0].file_bytes, sampleBytes) === 0, "Binary file_bytes restored bit-for-bit");
  assert.ok(Buffer.compare(decodeBackupSourceFileBytes(snapshotObj.tables.source_files[0]), sampleBytes) === 0);

  // Verify validation rejects broken or foreign snapshots
  assert.throws(() => validateBackupSnapshot({ format: "wrong", version: 1, satker: "3206", tables: {} }));
  assert.throws(() => validateBackupSnapshot({ ...parsedFromDisk, satker: "3205" }));
  assert.throws(() =>
    validateBackupSnapshot({
      ...parsedFromDisk,
      tables: {
        ...parsedFromDisk.tables,
        export_batch_items: [{ id: "bad", batch_id: "non-existent" }],
      },
    })
  );

  // Compact web upload helper removes parsed_json while keeping file_bytes_b64 valid
  const stripped = stripRedundantParsedJsonForUpload(parsedFromDisk);
  assert.equal("parsed_json" in stripped.tables.source_files[0], false);
  assert.ok(Buffer.compare(decodeBackupSourceFileBytes(stripped.tables.source_files[0]), sampleBytes) === 0);
  assert.ok(buildBackupFileName(snapshotObj.created_at, { gzip: true, prefix: "SE2026_Cadangan_PraPulih" }).endsWith(".json.gz"));
  assert.ok(VERCEL_SAFE_UPLOAD_LIMIT_BYTES <= 4.5 * 1024 * 1024);
});

test("parseSourceWorkbookBySlot is 100% deterministic across repeated parses of identical files and stamps fresh engine versions", async () => {
  assert.ok(fs.existsSync(INPUT_DIR));
  const files = fs.readdirSync(INPUT_DIR).filter((f) => f.toLowerCase().endsWith(".xlsx") && !f.startsWith("~$"));
  const testedSlots = new Set();
  for (const fname of files) {
    const slot = detectInputKindByFilename(fname);
    if (!slot || testedSlots.has(slot)) continue;
    testedSlots.add(slot);
    const buf = fs.readFileSync(path.join(INPUT_DIR, fname));
    const run1 = await parseSourceWorkbookBySlot(slot, buf, fname);
    const run2 = await parseSourceWorkbookBySlot(slot, buf, fname);
    const h1 = sha256Hex(JSON.stringify(run1));
    const h2 = sha256Hex(JSON.stringify(run2));
    assert.equal(h1, h2, `Repeated parse hash for slot ${slot} (${fname}) must be identical`);
    if (slot === "kbli" || slot === "ntb" || slot === "ekstrim") {
      assert.ok(Number(run1?.summary?.engine_version) >= 2, `Slot ${slot} must stamp engine_version`);
    }
  }
  assert.ok(testedSlots.size >= 4, `Expected at least 4 local input slots tested, got ${testedSlots.size}`);
});

test("getFileFreshness marks 0-2 day files as NOT stale and >= 3 day / missing files as needing attention", () => {
  assert.equal(STALE_FILE_THRESHOLD_DAYS, 3);
  const nowMs = new Date("2026-12-09T10:00:00+07:00").getTime();

  const d0 = getFileFreshness("2026-12-09T08:00:00+07:00", nowMs);
  assert.equal(d0.state, "fresh");
  assert.equal(d0.needsAttention, false);

  const d1 = getFileFreshness("2026-12-08T08:00:00+07:00", nowMs);
  assert.equal(d1.state, "recent");
  assert.equal(d1.needsAttention, false);

  const d2 = getFileFreshness("2026-12-07T08:00:00+07:00", nowMs);
  assert.equal(d2.state, "recent");
  assert.equal(d2.needsAttention, false);

  const d3 = getFileFreshness("2026-12-06T08:00:00+07:00", nowMs);
  assert.equal(d3.state, "stale");
  assert.equal(d3.needsAttention, true);

  const missing = getFileFreshness(null, nowMs);
  assert.equal(missing.state, "missing");
  assert.equal(missing.needsAttention, true);
});

test("Home bottom blocks check backup staleness (>1 day), team progress (hiding system/test), and top-5 grouped logs cleanly", () => {
  const nowMs = new Date("2026-12-09T10:00:00+07:00").getTime();
  const freshIso = "2026-12-09T09:00:00+07:00";

  assert.equal(isBackupStaleOrMissing(null, nowMs), true);
  assert.equal(isBackupStaleOrMissing({ created_at: "2026-12-08T08:00:00+07:00" }, nowMs), true);
  assert.equal(isBackupStaleOrMissing({ created_at: freshIso }, nowMs), false);

  // Team progress hides both system ("Sync") and test/dummy ("dummy", "uji coba") accounts on Beranda
  const prog = buildHomeTeamProgress({
    teamActors: [
      { name: "ega", last_active_at: freshIso },
      { name: "diana", last_active_at: "2026-12-09T07:00:00+07:00" },
      { name: "Sync Bot", last_active_at: freshIso },
      { name: "dummy", last_active_at: freshIso },
      { name: "uji coba", last_active_at: freshIso },
    ],
    currentActor: "ega",
    kbliRecords: [
      { row_key: "r1", kategori_asal: "G" },
      { row_key: "r2", kategori_asal: "C" },
      { row_key: "r3", kategori_asal: "I" },
      { row_key: "r4", kategori_asal: "F" },
    ],
    kbliDecisions: {
      r1: { status_verifikasi: "Sudah Verifikasi", kbli_final: "47111", kategori_final: "G", updated_by_name: "ega", updated_at: freshIso },
      r2: { status_verifikasi: "Sudah Verifikasi", kbli_final: "10710", kategori_final: "C", updated_by_name: "diana", updated_at: "2026-12-09T07:00:00+07:00" },
      r3: { status_verifikasi: "Sudah Verifikasi", kbli_final: "56101", kategori_final: "I", updated_by_name: "dummy", updated_at: freshIso },
      r4: { status_verifikasi: "Sudah Verifikasi", kbli_final: "41011", kategori_final: "F", updated_by_name: "Sync Bot", updated_at: freshIso },
    },
    syncLogs: [],
  });
  assert.deepEqual(
    prog.operators.map((o) => o.name),
    ["ega", "diana"]
  );
  assert.equal(prog.checkedKbli, 4);
  assert.equal(prog.totalKbli, 4);

  // Recent logs merges consecutive identical entries and caps to 5 groups
  const recent = buildHomeRecentLogs([
    { id: "l1", action_type: "kbli", actor_name: "ega", summary: "Cek KBLI", created_at: "2026-12-09T09:50:00+07:00" },
    { id: "l2", action_type: "kbli", actor_name: "ega", summary: "Cek KBLI", created_at: "2026-12-09T09:48:00+07:00" },
    { id: "l3", action_type: "konfirmasi", actor_name: "diana", summary: "Draft Konfirmasi", created_at: "2026-12-09T09:30:00+07:00" },
    { id: "l4", action_type: "ipas", actor_name: "ega", summary: "Minta IPAS", created_at: "2026-12-09T09:20:00+07:00" },
    { id: "l5", action_type: "backup_snapshot", actor_name: "ega", summary: "Backup", created_at: "2026-12-09T09:10:00+07:00" },
    { id: "l6", action_type: "source_sync", actor_name: "ega", summary: "Upload File", created_at: "2026-12-09T09:00:00+07:00" },
    { id: "l7", action_type: "ekstrim", actor_name: "diana", summary: "Ekstrim", created_at: "2026-12-09T08:50:00+07:00" },
  ]);
  assert.equal(recent.length, 5);
  assert.equal(recent[0].count, 2);
});

test("IPAS parser extracts real http(s) hyperlinks cleanly and never leaves filename-only 404 hrefs", async () => {
  assert.equal(SE2026_PORTAL_LINKS.kbli, "https://s.bps.go.id/32_KualitasSE2026/i/73");
  assert.equal(SE2026_PORTAL_LINKS.konfirmasi, "https://s.bps.go.id/32_KualitasSE2026/i/129");
  assert.equal(SE2026_PORTAL_LINKS.ipas, "https://s.bps.go.id/32_KualitasSE2026/i/189");
  assert.ok(IPAS_ONEDRIVE_URL.startsWith("https://license365bps-my.sharepoint.com/"));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(["no", "nama", "Satker", "deskripsi", "Variabel", "rule", "Link data (di isi oleh tim IT)", "Tim Eksplorasi"]);
  ws.addRow([
    1,
    "Feza",
    3215,
    "Tenaga kerja >= 15jt",
    "R24",
    "tk >= 15000000",
    {
      text: "No 1. IPAS_TK_15juta_Jabar_3Des2026.xlsx",
      hyperlink: "https://license365bps-my.sharepoint.com/:x:/g/personal/example/IQC1",
    },
    "Satria",
  ]);
  ws.addRow([
    2,
    "Hendy",
    3200,
    "Missing value",
    "R26",
    "missing",
    {
      richText: [
        { text: "Daftar A:\n" },
        { text: "https://license365bps-my.sharepoint.com/:x:/g/personal/example/IQA1\n\n" },
        { text: "Daftar B:\n" },
        { text: "https://license365bps-my.sharepoint.com/:x:/g/personal/example/IQA2" },
      ],
    },
    "Satria",
  ]);
  ws.addRow([3, "Dewi", 3206, "Masih diproses", "semua variabel", "rule", "Menunggu tim IT", "Asep"]);
  ws.addRow([4, "Ika", 3206, "Kosong", "semua variabel", "rule", null, null]);

  const parsed = await parseIpasWorkbook(await wb.xlsx.writeBuffer());
  assert.equal(parsed.summary.engine_version, IPAS_ENGINE_VERSION);
  assert.equal(parsed.count_3206, 2);

  assert.equal(parsed.existing[0].link_data, "https://license365bps-my.sharepoint.com/:x:/g/personal/example/IQC1");
  assert.equal(parsed.existing[0].link_label, "No 1. IPAS_TK_15juta_Jabar_3Des2026.xlsx");
  assert.equal(parsed.existing[0].has_result, true);

  assert.equal(parsed.existing[1].links.length, 2);
  assert.equal(parsed.existing[1].link_data, "https://license365bps-my.sharepoint.com/:x:/g/personal/example/IQA1");

  // Non-URL display text must NEVER become a relative 404 href
  assert.equal(parsed.existing[2].link_data, "");
  assert.equal(parsed.existing[2].links.length, 0);
  assert.equal(parsed.existing[2].link_label, "Menunggu tim IT");
  assert.equal(parsed.existing[2].has_result, true);

  assert.equal(parsed.existing[3].link_data, "");
  assert.equal(parsed.existing[3].has_result, false);

  const realIpasPath = path.join(INPUT_DIR, "Permintaan_Eksplorasi_data_IPAS.xlsx");
  if (fs.existsSync(realIpasPath)) {
    const realParsed = await parseIpasWorkbook(fs.readFileSync(realIpasPath));
    assert.equal(realParsed.summary.engine_version, IPAS_ENGINE_VERSION);
    for (const row of realParsed.existing) {
      if (row.link_data) assert.match(row.link_data, /^https?:\/\//i);
      for (const u of row.links || []) assert.match(u, /^https?:\/\//i);
    }
  }
});

test("KBLI auto-repair fixes Excel AB181 UUID corruptions during parse/upload and hides Excel-verified rows from PENDING", async () => {
  // 1. Canonical & corrupted UUID sanitization
  assert.deepEqual(sanitizeKbliAssignmentId("0635bfeb-9cd4-400c-8AB181-735b802d456c"), {
    aid: "0635bfeb-9cd4-400c-8ab2-735b802d456c",
    repaired: true,
  });
  assert.deepEqual(sanitizeKbliAssignmentId("0635bfeb-9cd4-400c-8ab2-735b802d456c"), {
    aid: "0635bfeb-9cd4-400c-8ab2-735b802d456c",
    repaired: false,
  });
  assert.deepEqual(sanitizeKbliAssignmentId("AID-FMT-0-1"), {
    aid: "AID-FMT-0-1",
    repaired: false,
  });

  // 2. Build minimal KBLI workbook with 1 corrupted UUID + 1 Excel-verified row (status still "Belum Verifikasi")
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  const header = new Array(28).fill("");
  header[0] = "Assignment ID";
  header[1] = "Index 1";
  header[2] = "Nama Usaha";
  header[6] = "Kategori Asal";
  header[7] = "KBLI Asal";
  header[24] = "Status Verifikasi";
  header[26] = "Kategori Final";
  header[27] = "KBLI Final";
  ws.addRow(header);

  const row1 = new Array(28).fill("");
  row1[0] = "0635bfeb-9cd4-400c-8AB181-735b802d456c";
  row1[1] = "1";
  row1[2] = "TOKO CORRUPT UUID";
  row1[6] = "G";
  row1[7] = "47111";
  row1[24] = "Belum Verifikasi";
  ws.addRow(row1);

  const row2 = new Array(28).fill("");
  row2[0] = "00947f28-c92e-491c-9bcd-f7b182dfd41e";
  row2[1] = "2001";
  row2[2] = "SUDAH DI EXCEL";
  row2[6] = "G";
  row2[7] = "47779";
  row2[24] = "Belum Verifikasi";
  row2[26] = "G";
  row2[27] = "47729";
  ws.addRow(row2);

  const rawBuf = await wb.xlsx.writeBuffer();
  const parsedRaw = await parseKbliWorkbook(rawBuf);
  assert.equal(parsedRaw.summary.engine_version, KBLI_ENGINE_VERSION);
  assert.equal(parsedRaw.summary.repaired_uuid_count, 1);
  assert.equal(parsedRaw.records[0].assignment_id, "0635bfeb-9cd4-400c-8ab2-735b802d456c");
  assert.equal(parsedRaw.records[0].row_key, "0635bfeb-9cd4-400c-8ab2-735b802d456c|1");

  // Buffer repair writes clean UUID into Sheet1 Col 1 so second parse reports 0 remaining corruptions
  const rep = await repairKbliWorkbookBufferIfNeeded(rawBuf);
  assert.equal(rep.repairedCount, 1);
  const parsedClean = await parseKbliWorkbook(rep.buffer);
  assert.equal(parsedClean.summary.repaired_uuid_count, 0);
  assert.equal(parsedClean.records[0].row_key, "0635bfeb-9cd4-400c-8ab2-735b802d456c|1");

  // Row with kbli_final_excel filled is excluded from PENDING even if Col 25 says "Belum Verifikasi"
  const tabCounts = countKbliReviewTabs(parsedClean.records, "ega");
  assert.deepEqual(tabCounts, {
    ALL: 2,
    PENDING: 1,
    MY_REVIEWED: 0,
    REVIEWED: 0,
    CHANGED: 0,
    KEPT: 0,
  });

  // Monitor Progress & Home team progress combine Excel-verified + active website decisions without double counting
  const webDecision = {
    "0635bfeb-9cd4-400c-8ab2-735b802d456c|1": {
      status_verifikasi: "Sudah Verifikasi (Usulan)",
      kategori_final: "G",
      kbli_final: "47112",
      updated_by_name: "ega",
    },
  };
  const mon = buildProgressMonitor({
    teamActors: [{ name: "ega" }],
    currentActor: "ega",
    kbliRecords: parsedClean.records,
    kbliDecisions: webDecision,
  });
  assert.equal(mon.overview.kbli_total, 2);
  assert.equal(mon.overview.kbli_reviewed, 1);
  assert.equal(mon.overview.kbli_excel_reviewed, 1);
  assert.equal(mon.overview.kbli_combined_reviewed, 2);
  assert.equal(mon.overview.kbli_combined_pct, 100);
  const catG = mon.categories.find((c) => c.kategori === "G");
  assert.equal(catG.reviewed, 1);
  assert.equal(catG.excel_reviewed, 1);
  assert.equal(catG.combined_reviewed, 2);
  assert.equal(catG.pending, 0);

  const homeProg = buildHomeTeamProgress({
    teamActors: [{ name: "ega" }],
    currentActor: "ega",
    kbliRecords: parsedClean.records,
    kbliDecisions: webDecision,
  });
  assert.equal(homeProg.checkedKbli, 1);
  assert.equal(homeProg.excelKbli, 1);
  assert.equal(homeProg.combinedCheckedKbli, 2);
  assert.equal(homeProg.combinedPct, 100);
});
