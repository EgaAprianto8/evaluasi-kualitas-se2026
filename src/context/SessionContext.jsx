"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  detectInputKindByFilename,
  INPUT_SLOT_LABELS,
  PJK_SHEETS,
  REMARK_CODES,
  SATKER_CODE,
  SATKER_NAME,
  STD_VARS,
} from "@/lib/engines/constants";
import { normalizeCategory, normalizeKbli, routeKbliToPjkSheet } from "@/lib/engines/common";
import { exportVerifiedKbliBuffer, parseKbliWorkbook } from "@/lib/engines/kbliEngine";
import {
  exportKonfirmasiBuffer,
  parseKonfirmasiWorkbook,
  validateKonfirmasiDraft,
} from "@/lib/engines/konfirmasiEngine";
import { exportIpasBuffer, parseIpasWorkbook } from "@/lib/engines/ipasEngine";
import { parseDashboardWorkbook } from "@/lib/engines/dashboardEngine";
import {
  parseEkstrimWorkbook,
  parseNtbWorkbook,
  simulateHealthyFix,
} from "@/lib/engines/ntbEkstrimEngine";
import {
  clearDecisionsIdb,
  loadAllInputFilesIdb,
  loadDecisionsIdb,
  saveDecisionsIdb,
  saveInputFileIdb,
} from "@/lib/engines/storageIdb";
import { pickNewestFilesFromFolder } from "@/lib/engines/folderSync";
import {
  buildCheckpointPayload,
  smartMergeCheckpoint,
  triggerBlobDownload,
} from "@/lib/engines/checkpointUtils";

const SessionContext = createContext(null);

const EMPTY_INPUTS = Object.fromEntries(
  Object.keys(INPUT_SLOT_LABELS).map((k) => [k, { name: "-", exists: false, lastModified: null }])
);

function makeId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
    : `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}

export function SessionProvider({ children }) {
  const pathname = usePathname();
  const router = useRouter();

  const fileBuffersRef = useRef({});
  const [inputMeta, setInputMeta] = useState(EMPTY_INPUTS);
  const [loading, setLoading] = useState(true);
  const [simulationMode, setSimulationMode] = useState(true);
  const [lastSavedAt, setLastSavedAt] = useState(null);

  // Parsed datasets in browser memory
  const [kbliData, setKbliData] = useState({ summary: { total: 0 }, records: [] });
  const [ntbData, setNtbData] = useState({ summary: { total_kbli: 0, ntb_minus_count: 0 }, items: [] });
  const [ekstrimData, setEkstrimData] = useState({ summary: { total_3206: 0 }, records: [] });
  const [extraMicrodataRecords, setExtraMicrodataRecords] = useState([]);
  const [konfirmasiData, setKonfirmasiData] = useState({
    sheets: PJK_SHEETS,
    list_ub: [],
    list_umkm: [],
    existing_by_sheet: {},
    existing_keys: [],
    total_existing_rows: 0,
    tasik_existing_rows: 0,
  });
  const [ipasData, setIpasData] = useState({ existing: [], count_3206: 0, vars_ub: [], vars_umkm: [] });
  const [dashboardTables, setDashboardTables] = useState([]);

  // User decisions & drafts
  const [kbliDecisions, setKbliDecisions] = useState({});
  const [ekstrimDecisions, setEkstrimDecisions] = useState({});
  const [konfirmasiDrafts, setKonfirmasiDrafts] = useState([]);
  const [ipasDrafts, setIpasDrafts] = useState([]);

  // Modals
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [checkpointOpen, setCheckpointOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  const kbliByKey = useMemo(() => {
    const m = new Map();
    for (const r of kbliData.records || []) m.set(r.row_key, r);
    return m;
  }, [kbliData.records]);

  const konfExistingKeysSet = useMemo(
    () => new Set(konfirmasiData.existing_keys || []),
    [konfirmasiData.existing_keys]
  );

  const parseSingleSlot = useCallback(async (kind, arrayBuffer, fileName) => {
    if (kind === "kbli") {
      const parsed = await parseKbliWorkbook(arrayBuffer);
      setKbliData(parsed);
      return parsed;
    }
    if (kind === "ntb") {
      const parsed = await parseNtbWorkbook(arrayBuffer);
      setNtbData(parsed);
      return parsed;
    }
    if (kind === "ekstrim") {
      const parsed = await parseEkstrimWorkbook(arrayBuffer);
      setEkstrimData(parsed);
      return parsed;
    }
    if (kind === "konfirmasi") {
      const parsed = await parseKonfirmasiWorkbook(arrayBuffer);
      setKonfirmasiData(parsed);
      return parsed;
    }
    if (kind === "ipas") {
      const parsed = await parseIpasWorkbook(arrayBuffer);
      setIpasData(parsed);
      return parsed;
    }
    if (kind === "dashboard") {
      const parsed = await parseDashboardWorkbook(arrayBuffer, fileName);
      setDashboardTables([parsed]);
      return parsed;
    }
    return null;
  }, []);

  // Load persisted IndexedDB workspace on boot (skip on /login)
  useEffect(() => {
    if (pathname === "/login") {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [savedFiles, savedState] = await Promise.all([
          loadAllInputFilesIdb(),
          loadDecisionsIdb(),
        ]);
        if (cancelled) return;

        const nextMeta = { ...EMPTY_INPUTS };
        for (const [kind, item] of Object.entries(savedFiles)) {
          if (!item?.bytes || !INPUT_SLOT_LABELS[kind]) continue;
          fileBuffersRef.current[kind] = item;
          nextMeta[kind] = { name: item.name, exists: true, lastModified: item.lastModified };
          await parseSingleSlot(kind, item.bytes, item.name);
        }
        setInputMeta(nextMeta);

        if (savedState) {
          setKbliDecisions(savedState.kbli_decisions || {});
          setEkstrimDecisions(savedState.ekstrim_decisions || {});
          setKonfirmasiDrafts(savedState.konfirmasi_drafts || []);
          setIpasDrafts(savedState.ipas_drafts || []);
          setLastSavedAt(savedState.last_saved_at || null);
        }
      } catch {
        // Ignore fresh workspace errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pathname, parseSingleSlot]);

  const persistIfReal = useCallback(
    async (nextKbli, nextEks, nextKonf, nextIpas, forceReal = null) => {
      const isSim = forceReal !== null ? !forceReal : simulationMode;
      const nowIso = new Date().toISOString().slice(0, 19);
      if (isSim) {
        setLastSavedAt(`SIMULASI (${nowIso})`);
        return;
      }
      setLastSavedAt(nowIso);
      await saveDecisionsIdb({
        satker: SATKER_CODE,
        last_saved_at: nowIso,
        kbli_decisions: nextKbli,
        ekstrim_decisions: nextEks,
        konfirmasi_drafts: nextKonf,
        ipas_drafts: nextIpas,
      });
    },
    [simulationMode]
  );

  // Clean KBLI & Konfirmasi state against newly synced Excels (delta filtering)
  const applyDeltaAgainstNewData = useCallback((parsedKbli, parsedKonf) => {
    if (parsedKbli?.records) {
      const verifiedSet = new Set(
        parsedKbli.records
          .filter((r) => r.kbli_final_excel || (r.status_excel && r.status_excel !== "Belum Verifikasi"))
          .map((r) => r.row_key)
      );
      if (verifiedSet.size > 0) {
        setKbliDecisions((prev) => {
          const next = { ...prev };
          for (const k of verifiedSet) delete next[k];
          return next;
        });
      }
    }
    if (parsedKonf?.existing_keys) {
      const exSet = new Set(parsedKonf.existing_keys);
      if (exSet.size > 0) {
        setKonfirmasiDrafts((prev) =>
          prev.filter((d) => {
            const aid = String(d.id_assignment || "").trim();
            const v = String(d.variabel || "").trim();
            return !(aid && v && exSet.has(`${aid}|${v}`.toLowerCase()));
          })
        );
      }
    }
  }, []);

  const loadFilesIntoSession = useCallback(
    async (entries) => {
      let loadedCount = 0;
      let parsedKbli = null;
      let parsedKonf = null;
      const updates = {};

      for (const { kind, file } of entries) {
        if (!kind || !file) continue;
        const buf = await file.arrayBuffer();
        const meta = { kind, name: file.name, lastModified: file.lastModified, bytes: buf };
        fileBuffersRef.current[kind] = meta;
        updates[kind] = { name: file.name, exists: true, lastModified: file.lastModified };
        await saveInputFileIdb(kind, meta);
        const parsed = await parseSingleSlot(kind, buf, file.name);
        if (kind === "kbli") parsedKbli = parsed;
        if (kind === "konfirmasi") parsedKonf = parsed;
        loadedCount += 1;
      }

      setInputMeta((prev) => ({ ...prev, ...updates }));
      if (parsedKbli || parsedKonf) {
        applyDeltaAgainstNewData(parsedKbli, parsedKonf);
      }
      return loadedCount;
    },
    [parseSingleSlot, applyDeltaAgainstNewData]
  );

  const loadSingleSlotFile = useCallback(
    async (kind, file) => {
      if (!file) return;
      await loadFilesIntoSession([{ kind, file }]);
      toast.success(`${INPUT_SLOT_LABELS[kind] || kind} dimuat: ${file.name}`);
    },
    [loadFilesIntoSession]
  );

  const loadMultipleFilesAuto = useCallback(
    async (fileList) => {
      const matched = [];
      for (const file of Array.from(fileList || [])) {
        const kind = detectInputKindByFilename(file.name);
        if (kind) matched.push({ kind, file });
      }
      if (matched.length === 0) {
        toast.error("Tidak ada file Excel SE2026 yang cocok dengan nama standar.");
        return 0;
      }
      const n = await loadFilesIntoSession(matched);
      toast.success(`${n} file Excel dimuat & disaring untuk 3206.`);
      return n;
    },
    [loadFilesIntoSession]
  );

  const syncFromOneDriveFolder = useCallback(async () => {
    try {
      const byKind = await pickNewestFilesFromFolder();
      const entries = Object.values(byKind);
      if (entries.length === 0) {
        toast.error("Tidak ditemukan file SE2026 di folder yang dipilih.");
        return 0;
      }
      const n = await loadFilesIntoSession(entries.map((x) => ({ kind: x.kind, file: x.file })));
      toast.success(`Sinkronisasi selesai: ${n} file terbaru dimuat dari folder.`);
      return n;
    } catch (err) {
      if (err?.name !== "AbortError") toast.error(err.message || "Gagal memindai folder.");
      return 0;
    }
  }, [loadFilesIntoSession]);

  const buildSyncedKonfirmasiDrafts = useCallback(
    (rec, dec, currentDrafts) => {
      const clean = currentDrafts.filter((d) => !(d.source === "kbli" && d.source_key === rec.row_key));
      if (!dec.sync_konfirmasi) return clean;

      const kbliF = normalizeKbli(dec.kbli_final || rec.kbli_asal);
      const katF = normalizeCategory(dec.kategori_final || rec.kategori_asal);
      if (kbliF === rec.kbli_asal && katF === rec.kategori_asal) return clean;

      const ubUmkm = rec.ub_umkm === "UB" ? "UB" : "UMKM";
      const varKbli = STD_VARS[ubUmkm].kbli;
      const routed = routeKbliToPjkSheet(katF, kbliF);

      return [
        ...clean,
        {
          id: `kbli_${makeId()}`,
          source: "kbli",
          source_key: rec.row_key,
          kab_kota: rec.kab_kota || SATKER_NAME,
          kecamatan: rec.kecamatan || "",
          desa: rec.desa || "",
          sls: "",
          sub_sls: "",
          id_assignment: rec.assignment_id,
          index_1: rec.index1,
          code_identity: rec.assignment_id,
          nama_usaha: rec.nama_usaha,
          ub_umkm: ubUmkm,
          variabel: varKbli,
          deskripsi: `${dec.remark_code || "#DC_01"}: ${dec.alasan || `Perbaikan KBLI dari ${rec.kbli_asal} ke ${kbliF}`}`,
          nilai_usulan: kbliF,
          tindak_lanjut: "Belum",
          keterangan: dec.alasan || "",
          kategori: katF,
          kbli: kbliF,
          target_sheet: dec.target_sheet || routed.sheet,
        },
      ];
    },
    []
  );

  const saveKbliDecision = useCallback(
    async (req) => {
      const rec = kbliByKey.get(req.row_key);
      if (!rec) throw new Error("Baris usaha tidak ditemukan.");

      const dec = {
        status_verifikasi: req.status_verifikasi || "Sudah Verifikasi",
        kategori_final: normalizeCategory(req.kategori_final || rec.rec_kategori || rec.kategori_asal),
        kbli_final: normalizeKbli(req.kbli_final || rec.rec_kbli || rec.kbli_asal),
        remark_code: req.remark_code || "#DC_01",
        alasan: req.alasan || "",
        sync_konfirmasi: req.sync_konfirmasi !== false,
        target_sheet: req.target_sheet || "",
        updated_at: new Date().toISOString().slice(0, 19),
      };

      const nextKbli = { ...kbliDecisions, [rec.row_key]: dec };
      const nextKonf = buildSyncedKonfirmasiDrafts(rec, dec, konfirmasiDrafts);
      setKbliDecisions(nextKbli);
      setKonfirmasiDrafts(nextKonf);
      await persistIfReal(nextKbli, ekstrimDecisions, nextKonf, ipasDrafts);
      return dec;
    },
    [
      kbliByKey,
      kbliDecisions,
      konfirmasiDrafts,
      ekstrimDecisions,
      ipasDrafts,
      buildSyncedKonfirmasiDrafts,
      persistIfReal,
    ]
  );

  const batchApproveKbli = useCallback(
    async (mode, syncKonfirmasi = true) => {
      let nextKbli = { ...kbliDecisions };
      let nextKonf = [...konfirmasiDrafts];
      let applied = 0;

      for (const rec of kbliData.records || []) {
        if (nextKbli[rec.row_key]) continue;
        if (mode === "AUTO_KEEP" && rec.rec_tier !== "AUTO_KEEP") continue;
        if (mode === "RULE_KEYWORD" && rec.rec_tier !== "RULE_KEYWORD") continue;
        if (mode === "HIGH_SUGGEST" && rec.rec_tier !== "RULE_KEYWORD" && rec.rec_tier !== "HIGH_SUGGEST") {
          continue;
        }
        const kbliTarget = rec.rec_kbli || rec.kbli_asal;
        const katTarget = rec.rec_kategori || rec.kategori_asal;
        if (!kbliTarget) continue;

        const isSame = kbliTarget === rec.kbli_asal;
        const dec = {
          status_verifikasi: isSame ? "Sudah Verifikasi (Tetap)" : "Sudah Verifikasi (Usulan)",
          kategori_final: katTarget,
          kbli_final: kbliTarget,
          remark_code: isSame ? "#DC_00" : "#DC_01",
          alasan: rec.rec_reason || "",
          sync_konfirmasi: !isSame && syncKonfirmasi,
          updated_at: new Date().toISOString().slice(0, 19),
        };
        nextKbli[rec.row_key] = dec;
        nextKonf = buildSyncedKonfirmasiDrafts(rec, dec, nextKonf);
        applied += 1;
      }

      setKbliDecisions(nextKbli);
      setKonfirmasiDrafts(nextKonf);
      await persistIfReal(nextKbli, ekstrimDecisions, nextKonf, ipasDrafts);
      return { applied };
    },
    [
      kbliDecisions,
      konfirmasiDrafts,
      kbliData.records,
      ekstrimDecisions,
      ipasDrafts,
      buildSyncedKonfirmasiDrafts,
      persistIfReal,
    ]
  );

  const upsertKonfirmasiDraftsBatch = useCallback(
    async (items) => {
      const list = Array.isArray(items) ? items : [items];
      const normalized = list.map((item) => {
        const id = item.id || `manual_${makeId()}`;
        const routed = routeKbliToPjkSheet(normalizeCategory(item.kategori), normalizeKbli(item.kbli));
        return {
          ...item,
          id,
          kab_kota: item.kab_kota || SATKER_NAME,
          target_sheet: item.target_sheet || routed.sheet,
          tindak_lanjut: item.tindak_lanjut || "Belum",
        };
      });
      const nextKonf = [...konfirmasiDrafts];
      for (const clean of normalized) {
        const idx = nextKonf.findIndex((d) => d.id === clean.id);
        if (idx >= 0) nextKonf[idx] = clean;
        else nextKonf.push(clean);
      }
      setKonfirmasiDrafts(nextKonf);
      await persistIfReal(kbliDecisions, ekstrimDecisions, nextKonf, ipasDrafts);
      return normalized;
    },
    [konfirmasiDrafts, kbliDecisions, ekstrimDecisions, ipasDrafts, persistIfReal]
  );

  const upsertKonfirmasiDraft = useCallback(
    async (item) => {
      const [clean] = await upsertKonfirmasiDraftsBatch([item]);
      return clean;
    },
    [upsertKonfirmasiDraftsBatch]
  );

  const deleteKonfirmasiDraft = useCallback(
    async (id) => {
      const nextKonf = konfirmasiDrafts.filter((d) => d.id !== id);
      setKonfirmasiDrafts(nextKonf);
      await persistIfReal(kbliDecisions, ekstrimDecisions, nextKonf, ipasDrafts);
    },
    [konfirmasiDrafts, kbliDecisions, ekstrimDecisions, ipasDrafts, persistIfReal]
  );

  const addIpasDraft = useCallback(
    async (item) => {
      const rule = String(item.rule || "").trim();
      const satker = String(item.satker || SATKER_CODE).trim();
      if (!rule) throw new Error("Syarat filter IPAS tidak boleh kosong.");
      const exists = ipasDrafts.some((d) => d.rule === rule && (d.satker || SATKER_CODE) === satker);
      if (exists) throw new Error("Permintaan dengan syarat filter ini sudah ada di antrean.");

      const nextIpas = [
        ...ipasDrafts,
        {
          id: item.id || `ipas_${makeId()}`,
          nama: item.nama || "Tim 3206",
          satker,
          deskripsi: item.deskripsi || "",
          variabel: item.variabel || "semua variabel",
          rule,
        },
      ];
      setIpasDrafts(nextIpas);
      await persistIfReal(kbliDecisions, ekstrimDecisions, konfirmasiDrafts, nextIpas);
    },
    [ipasDrafts, kbliDecisions, ekstrimDecisions, konfirmasiDrafts, persistIfReal]
  );

  const deleteIpasDraft = useCallback(
    async (id) => {
      const nextIpas = ipasDrafts.filter((d) => d.id !== id);
      setIpasDrafts(nextIpas);
      await persistIfReal(kbliDecisions, ekstrimDecisions, konfirmasiDrafts, nextIpas);
    },
    [ipasDrafts, kbliDecisions, ekstrimDecisions, konfirmasiDrafts, persistIfReal]
  );

  const buildExportPreview = useCallback(() => {
    const kbliSamples = [];
    let keptCount = 0;
    for (const [rk, dec] of Object.entries(kbliDecisions)) {
      const rec = kbliByKey.get(rk);
      if (!rec) continue;
      const katF = dec.kategori_final || rec.kategori_asal;
      const kbliF = dec.kbli_final || rec.kbli_asal;
      const changed = kbliF !== rec.kbli_asal || katF !== rec.kategori_asal;
      if (!changed) keptCount += 1;
      if (kbliSamples.length < 30) {
        kbliSamples.push({
          nama_usaha: rec.nama_usaha,
          before: `${rec.kategori_asal || "-"} ${rec.kbli_asal || "-"}`,
          after: `${katF} ${kbliF}`,
          status_verifikasi: dec.status_verifikasi,
          changed,
        });
      }
    }

    const listUbSet = new Set(konfirmasiData.list_ub || []);
    const listUmkmSet = new Set(konfirmasiData.list_umkm || []);
    const bySheet = {};
    let validKonf = 0;
    let invalidKonf = 0;
    const konfSamples = [];

    for (const d of konfirmasiDrafts) {
      const val = validateKonfirmasiDraft(d, listUbSet, listUmkmSet, konfExistingKeysSet);
      const sh = val.target_sheet;
      bySheet[sh] = (bySheet[sh] || 0) + 1;
      if (val.valid) validKonf += 1;
      else invalidKonf += 1;
      if (konfSamples.length < 30) {
        konfSamples.push({
          sheet: sh,
          nama_usaha: d.nama_usaha,
          ub_umkm: d.ub_umkm,
          variabel: d.variabel,
          nilai_usulan: d.nilai_usulan,
          valid: val.valid,
        });
      }
    }

    return {
      simulation_mode: simulationMode,
      kbli: {
        total_reviewed: Object.keys(kbliDecisions).length,
        kept_count: keptCount,
        changed_count: Object.keys(kbliDecisions).length - keptCount,
        samples: kbliSamples,
      },
      konfirmasi: {
        total_drafts: konfirmasiDrafts.length,
        valid_count: validKonf,
        invalid_count: invalidKonf,
        by_sheet: bySheet,
        samples: konfSamples,
      },
      ipas: {
        total_drafts: ipasDrafts.length,
        samples: ipasDrafts.slice(0, 20),
      },
    };
  }, [kbliDecisions, kbliByKey, konfirmasiData, konfirmasiDrafts, konfExistingKeysSet, ipasDrafts, simulationMode]);

  const openExportPreview = useCallback(() => {
    setPreviewData(buildExportPreview());
    setPreviewOpen(true);
  }, [buildExportPreview]);

  const triggerExport = useCallback(
    async (kind, options = {}) => {
      if (simulationMode) {
        toast.info("Mode Simulasi: file tidak diunduh/ditulis. Menampilkan preview hasil.");
        openExportPreview();
        return;
      }

      const bufEntry = fileBuffersRef.current[kind];
      if (!bufEntry?.bytes) {
        toast.error(`File sumber ${INPUT_SLOT_LABELS[kind] || kind} belum dimuat di browser.`);
        return;
      }

      try {
        const ts = new Date().toISOString().replace(/[:\-T]/g, "").slice(0, 14);
        if (kind === "kbli") {
          const onlyReviewed = options?.onlyReviewed !== false;
          const reviewedCount = Object.keys(kbliDecisions).length;
          if (onlyReviewed && reviewedCount === 0) {
            toast.error(
              "Belum ada hasil pemeriksaan KBLI (0 baris). Periksa di menu Cek KBLI lalu klik Terima atau Tetap dahulu."
            );
            return;
          }
          const res = await exportVerifiedKbliBuffer(bufEntry.bytes, kbliData.records, kbliDecisions, {
            onlyReviewed,
          });
          triggerBlobDownload(
            res.buffer,
            onlyReviewed
              ? `3206_kbli_hasil_pemeriksaan_${ts}.xlsx`
              : `3206_verified_lengkap_${ts}.xlsx`,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          );
          toast.success(
            onlyReviewed
              ? `File hasil pemeriksaan KBLI (${res.updated_count} baris terverifikasi) siap.`
              : `Salinan lengkap file KBLI (${res.updated_count} dari ${res.total_rows} baris diperbarui) siap.`
          );
        } else if (kind === "konfirmasi") {
          const res = await exportKonfirmasiBuffer(
            bufEntry.bytes,
            konfirmasiDrafts,
            new Set(konfirmasiData.list_ub || []),
            new Set(konfirmasiData.list_umkm || [])
          );
          triggerBlobDownload(
            res.buffer,
            `3206_Konfirmasi_Data_${ts}.xlsx`,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          );
          toast.success(`File Konfirmasi Data (${res.written_total} baris baru) siap.`);
        } else if (kind === "ipas") {
          const res = await exportIpasBuffer(bufEntry.bytes, ipasDrafts);
          triggerBlobDownload(
            res.buffer,
            `Permintaan_Eksplorasi_data_IPAS_3206_${ts}.xlsx`,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          );
          toast.success(`File Permintaan IPAS (${res.appended} baris baru) siap.`);
        }
      } catch (err) {
        toast.error(err.message || "Gagal mengekspor Excel.");
      }
    },
    [simulationMode, openExportPreview, kbliData.records, kbliDecisions, konfirmasiDrafts, konfirmasiData, ipasDrafts]
  );

  const switchSimulationMode = useCallback(
    async (enabled, keepChanges = false) => {
      setSimulationMode(enabled);
      if (!enabled) {
        if (keepChanges) {
          await persistIfReal(kbliDecisions, ekstrimDecisions, konfirmasiDrafts, ipasDrafts, true);
        } else {
          const saved = await loadDecisionsIdb();
          setKbliDecisions(saved?.kbli_decisions || {});
          setEkstrimDecisions(saved?.ekstrim_decisions || {});
          setKonfirmasiDrafts(saved?.konfirmasi_drafts || []);
          setIpasDrafts(saved?.ipas_drafts || []);
          setLastSavedAt(saved?.last_saved_at || null);
        }
        toast.success("Mode Kerja Nyata aktif. Progres tersimpan otomatis di browser Anda.");
      } else {
        toast.success("Mode Simulasi aktif. Perubahan hanya sementara di layar.");
      }
      return true;
    },
    [kbliDecisions, ekstrimDecisions, konfirmasiDrafts, ipasDrafts, persistIfReal]
  );

  const downloadCheckpoint = useCallback(() => {
    const payload = buildCheckpointPayload({
      kbliDecisions,
      ekstrimDecisions,
      konfirmasiDrafts,
      ipasDrafts,
    });
    const ts = new Date().toISOString().replace(/[:\-T]/g, "").slice(0, 14);
    triggerBlobDownload(
      JSON.stringify(payload, null, 2),
      `checkpoint_se2026_3206_${ts}.json`,
      "application/json"
    );
    toast.success("Checkpoint JSON diunduh.");
  }, [kbliDecisions, ekstrimDecisions, konfirmasiDrafts, ipasDrafts]);

  const uploadCheckpoint = useCallback(
    async (file, mode = "merge") => {
      const text = await file.text();
      const payload = JSON.parse(text);
      const merged = smartMergeCheckpoint({
        payload,
        mode,
        kbliByKey,
        konfirmasiExistingKeys: konfExistingKeysSet,
        ipasExisting: ipasData.existing || [],
        currentState: { kbliDecisions, ekstrimDecisions, konfirmasiDrafts, ipasDrafts },
      });
      setKbliDecisions(merged.kbliDecisions);
      setEkstrimDecisions(merged.ekstrimDecisions);
      setKonfirmasiDrafts(merged.konfirmasiDrafts);
      setIpasDrafts(merged.ipasDrafts);
      await persistIfReal(
        merged.kbliDecisions,
        merged.ekstrimDecisions,
        merged.konfirmasiDrafts,
        merged.ipasDrafts
      );
      return merged.stats;
    },
    [
      kbliByKey,
      konfExistingKeysSet,
      ipasData.existing,
      kbliDecisions,
      ekstrimDecisions,
      konfirmasiDrafts,
      ipasDrafts,
      persistIfReal,
    ]
  );

  const resetSession = useCallback(async () => {
    setKbliDecisions({});
    setEkstrimDecisions({});
    setKonfirmasiDrafts([]);
    setIpasDrafts([]);
    setLastSavedAt(null);
    if (!simulationMode) await clearDecisionsIdb();
  }, [simulationMode]);

  const appendMicrodataFile = useCallback(async (file) => {
    if (!file) return 0;
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseEkstrimWorkbook(buf);
      const recs = (parsed.records || []).map((r) => ({ ...r, from_ipas: true, source_file: file.name }));
      if (recs.length === 0) {
        toast.error(`Tidak ditemukan baris wilayah pada ${file.name}.`);
        return 0;
      }
      setExtraMicrodataRecords((prev) => {
        const byKey = new Map(prev.map((x) => [x.row_key, x]));
        for (const r of recs) byKey.set(r.row_key, r);
        return Array.from(byKey.values());
      });
      toast.success(`${recs.length} usaha dimuat dari ${file.name}.`);
      return recs.length;
    } catch (err) {
      toast.error(err.message || "Gagal membaca file usaha tambahan.");
      return 0;
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }, [router]);

  const summary = useMemo(() => {
    const kRecs = kbliData.records || [];
    const baseEkstrim = ekstrimData.records || [];
    const seenEkKeys = new Set(baseEkstrim.map((r) => r.row_key));
    const eRecs = [
      ...baseEkstrim,
      ...extraMicrodataRecords.filter((r) => !seenEkKeys.has(r.row_key)),
    ];
    const existingKonfBySheet = konfirmasiData.existing_by_sheet || {};
    const existingKonfAids = new Set(
      Object.values(existingKonfBySheet)
        .flat()
        .map((r) => r.id_assignment)
        .filter(Boolean)
    );
    const draftAids = new Set(konfirmasiDrafts.map((d) => d.id_assignment).filter(Boolean));

    const enrichedKonfDrafts = konfirmasiDrafts.map((d) => ({
      ...d,
      validation: validateKonfirmasiDraft(
        d,
        new Set(konfirmasiData.list_ub || []),
        new Set(konfirmasiData.list_umkm || []),
        konfExistingKeysSet
      ),
    }));

    return {
      satker: SATKER_CODE,
      satker_name: SATKER_NAME,
      simulation_mode: simulationMode,
      last_saved_at: lastSavedAt,
      inputs: inputMeta,
      kbli: {
        ...(kbliData.summary || {}),
        reviewed_in_session: Object.keys(kbliDecisions).length,
      },
      ntb: ntbData.summary || {},
      ekstrim: ekstrimData.summary || {},
      ipas: {
        existing_count: (ipasData.existing || []).length,
        existing_3206: ipasData.count_3206 || 0,
        drafts_count: ipasDrafts.length,
      },
      konfirmasi: {
        existing_total: konfirmasiData.total_existing_rows || 0,
        existing_3206: konfirmasiData.tasik_existing_rows || 0,
        drafts_count: konfirmasiDrafts.length,
        sheets: PJK_SHEETS,
      },
      constants: {
        remark_codes: REMARK_CODES,
        std_vars: STD_VARS,
        list_ub: konfirmasiData.list_ub || [],
        list_umkm: konfirmasiData.list_umkm || [],
        pjk_sheets: PJK_SHEETS,
      },
      datasets: {
        kbliRecords: kRecs.map((r) => ({ ...r, decision: kbliDecisions[r.row_key] || null })),
        ntbItems: ntbData.items || [],
        ekstrimRecords: eRecs.map((r) => ({
          ...r,
          already_in_konfirmasi_excel: existingKonfAids.has(r.assignment_id),
          in_konfirmasi_drafts: draftAids.has(r.assignment_id),
        })),
        konfirmasiDrafts: enrichedKonfDrafts,
        konfirmasiExistingBySheet: existingKonfBySheet,
        ipasExisting: ipasData.existing || [],
        ipasDrafts,
        dashboardTables,
      },
    };
  }, [
    kbliData,
    ntbData,
    ekstrimData,
    extraMicrodataRecords,
    konfirmasiData,
    ipasData,
    dashboardTables,
    kbliDecisions,
    konfirmasiDrafts,
    ipasDrafts,
    konfExistingKeysSet,
    simulationMode,
    lastSavedAt,
    inputMeta,
  ]);

  return (
    <SessionContext.Provider
      value={{
        summary,
        loading,
        previewOpen,
        setPreviewOpen,
        previewData,
        openExportPreview,
        triggerExport,
        checkpointOpen,
        setCheckpointOpen,
        guideOpen,
        setGuideOpen,
        uploadModalOpen,
        setUploadModalOpen,
        switchSimulationMode,
        loadSingleSlotFile,
        loadMultipleFilesAuto,
        appendMicrodataFile,
        syncFromOneDriveFolder,
        saveKbliDecision,
        batchApproveKbli,
        runEkstrimSimulation: simulateHealthyFix,
        upsertKonfirmasiDraft,
        upsertKonfirmasiDraftsBatch,
        deleteKonfirmasiDraft,
        addIpasDraft,
        deleteIpasDraft,
        downloadCheckpoint,
        uploadCheckpoint,
        resetSession,
        logout,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession harus digunakan di dalam SessionProvider.");
  return ctx;
}
