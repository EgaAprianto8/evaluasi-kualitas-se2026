"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  detectInputKindByFilename,
  EXPORT_DUPLICATE_WARN_HOURS,
  EXPORT_KIND_LABELS,
  INPUT_SLOT_LABELS,
  PJK_SHEETS,
  REMARK_CODES,
  SATKER_CODE,
  SATKER_NAME,
  SE2026_PORTAL_LINKS,
  SE2026_SOURCE_URL,
  STD_VARS,
} from "@/lib/engines/constants";
import {
  buildExportFileName,
  classifyBatchItems,
  collectCurrentExportItems,
  findLatestDisetorBatch,
  findRecentPendingBatch,
} from "@/lib/exportBatchUtils";
import { normalizeCategory, normalizeKbli, routeKbliToPjkSheet } from "@/lib/engines/common";
import { formatKbliKonfirmasiDeskripsi } from "@/lib/engines/kbliMaster";
import {
  exportVerifiedKbliBuffer,
  KBLI_ENGINE_VERSION,
  parseKbliWorkbook,
  repairKbliWorkbookBufferIfNeeded,
} from "@/lib/engines/kbliEngine";
import {
  exportKonfirmasiBuffer,
  parseKonfirmasiWorkbook,
  validateKonfirmasiDraft,
} from "@/lib/engines/konfirmasiEngine";
import { exportIpasBuffer, IPAS_ENGINE_VERSION, parseIpasWorkbook } from "@/lib/engines/ipasEngine";
import { parseDashboardWorkbook } from "@/lib/engines/dashboardEngine";
import {
  auditBusinessMetrics,
  buildDefaultIpasRule,
  EKSTRIM_ENGINE_VERSION,
  NTB_ENGINE_VERSION,
  parseEkstrimWorkbook,
  parseNtbWorkbook,
  simulateHealthyFix,
} from "@/lib/engines/ntbEkstrimEngine";
import { loadAllInputFilesIdb, saveInputFileIdb } from "@/lib/engines/storageIdb";
import { triggerBlobDownload } from "@/lib/engines/checkpointUtils";
import {
  buildBackupFileName,
  stripRedundantParsedJsonForUpload,
  validateBackupSnapshot,
  VERCEL_SAFE_UPLOAD_LIMIT_BYTES,
} from "@/lib/backupSnapshot";

async function readBackupTextFromFile(file) {
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const isGz =
    String(file?.name || "").toLowerCase().endsWith(".gz") ||
    (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b);
  if (!isGz) {
    return new TextDecoder("utf-8").decode(u8);
  }
  if (typeof DecompressionStream !== "function") {
    throw new Error("Browser ini belum mendukung baca file .json.gz langsung. Gunakan Chrome/Edge terbaru atau jalankan CLI scripts/pulihkan-cadangan.mjs.");
  }
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

async function gzipCompressJsonString(jsonStr) {
  const rawBytes = new TextEncoder().encode(jsonStr);
  if (typeof CompressionStream !== "function") {
    return { bytes: rawBytes, isGzip: false };
  }
  const stream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const ab = await new Response(stream).arrayBuffer();
  return { bytes: new Uint8Array(ab), isGzip: true };
}
import {
  buildEmptyInputsMeta,
  countActiveKbliReviewed,
  filterDecisionsAgainstSourceDelta,
  isOwnedByOtherActor,
  makeSyncId,
  normalizeActorName,
  removeDraftFromLocalState,
} from "@/lib/syncState";

const SessionContext = createContext(null);

const EMPTY_KBLI = { summary: { total: 0 }, records: [] };
const EMPTY_NTB = { summary: { total_kbli: 0, ntb_minus_count: 0 }, items: [] };
const EMPTY_EKSTRIM = { summary: { total_3206: 0 }, records: [] };
const EMPTY_KONFIRMASI = {
  sheets: PJK_SHEETS,
  list_ub: [],
  list_umkm: [],
  existing_by_sheet: {},
  existing_keys: [],
  total_existing_rows: 0,
  tasik_existing_rows: 0,
};
const EMPTY_IPAS = { existing: [], count_3206: 0, vars_ub: [], vars_umkm: [] };

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `Permintaan gagal (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function SessionProvider({ children }) {
  const pathname = usePathname();
  const router = useRouter();

  const fileBuffersRef = useRef({});
  const lastRefreshAtRef = useRef(0);
  const hasHydratedRef = useRef(false);
  const actorPromptDismissedRef = useRef(false);
  const [inputMeta, setInputMeta] = useState(buildEmptyInputsMeta);
  const [loading, setLoading] = useState(true);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [actorName, setActorName] = useState("");

  const [dbStatus, setDbStatus] = useState({
    connected: false,
    syncing: false,
    syncError: "",
    lastDecisionSync: null,
    lastSourceSync: null,
    lastBackupSync: null,
    tableCounts: {},
    sourceSyncStatus: {},
    syncLogs: [],
  });

  // Parsed datasets hydrated from Neon Postgres
  const [kbliData, setKbliData] = useState(EMPTY_KBLI);
  const [ntbData, setNtbData] = useState(EMPTY_NTB);
  const [ekstrimData, setEkstrimData] = useState(EMPTY_EKSTRIM);
  const [ipasResultFiles, setIpasResultFiles] = useState([]);
  const [konfirmasiData, setKonfirmasiData] = useState(EMPTY_KONFIRMASI);
  const [ipasData, setIpasData] = useState(EMPTY_IPAS);
  const [dashboardTables, setDashboardTables] = useState([]);

  // Team decisions, actors & drafts
  const [teamActors, setTeamActors] = useState([]);
  const [kbliDecisions, setKbliDecisions] = useState({});
  const [ekstrimDecisions, setEkstrimDecisions] = useState({});
  const [konfirmasiDrafts, setKonfirmasiDrafts] = useState([]);
  const [ipasDrafts, setIpasDrafts] = useState([]);
  const [exportBatches, setExportBatches] = useState([]);
  const [lastDisetorItemsByKind, setLastDisetorItemsByKind] = useState({ konfirmasi: {}, kbli: {}, ipas: {} });
  const [kbliHistory, setKbliHistory] = useState([]);

  // Modals
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [actorModalOpen, setActorModalOpenState] = useState(false);
  const setActorModalOpen = useCallback((nextVal) => {
    setActorModalOpenState((prev) => {
      const resolved = typeof nextVal === "function" ? nextVal(prev) : Boolean(nextVal);
      actorPromptDismissedRef.current = !resolved;
      return resolved;
    });
  }, []);
  const [exportWorkflow, setExportWorkflow] = useState(null);
  const [pendingFileAction, setPendingFileAction] = useState(null);
  const [pendingFileBusy, setPendingFileBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const extraMicrodataRecords = useMemo(() => {
    const byKey = new Map();
    for (const f of ipasResultFiles) {
      for (const rec of f.records || []) {
        byKey.set(rec.row_key, { ...rec, from_ipas: true, source_file: rec.source_file || f.file_name });
      }
    }
    return Array.from(byKey.values());
  }, [ipasResultFiles]);

  const addTeamActor = useCallback(async (rawName) => {
    const cleaned = String(rawName ?? "").replace(/\s+/g, " ").trim();
    if (cleaned.length < 2) {
      throw new Error("Nama pemegang akun minimal 2 huruf.");
    }
    const res = await apiJson("/api/sync/actors", {
      method: "POST",
      body: JSON.stringify({ name: cleaned, mode: "add" }),
    });
    setTeamActors(res.team_actors || []);
    setActorName(res.current_actor || res.actor || cleaned);
    actorPromptDismissedRef.current = false;
    setActorModalOpenState(false);
    return res.actor || cleaned;
  }, []);

  const selectTeamActor = useCallback(async (name) => {
    const cleaned = String(name ?? "").replace(/\s+/g, " ").trim();
    if (!cleaned) return "";
    const res = await apiJson("/api/sync/actors", {
      method: "POST",
      body: JSON.stringify({ name: cleaned, mode: "select" }),
    });
    setTeamActors(res.team_actors || []);
    setActorName(res.current_actor || res.actor || cleaned);
    actorPromptDismissedRef.current = false;
    setActorModalOpenState(false);
    return res.actor || cleaned;
  }, []);

  const removeTeamActor = useCallback(async (rawName) => {
    const cleaned = String(rawName ?? "").replace(/\s+/g, " ").trim();
    if (!cleaned) return;
    const res = await apiJson(`/api/sync/actors?name=${encodeURIComponent(cleaned)}`, {
      method: "DELETE",
    });
    setTeamActors(res.team_actors || []);
    const nextCurrent = res.current_actor || "";
    setActorName(nextCurrent);
    if (!nextCurrent) {
      actorPromptDismissedRef.current = false;
      setActorModalOpenState(true);
    }
  }, []);

  const renameTeamActor = useCallback(async (oldName, newName) => {
    const cleanOld = String(oldName ?? "").replace(/\s+/g, " ").trim();
    const cleanNew = String(newName ?? "").replace(/\s+/g, " ").trim();
    if (cleanNew.length < 2) {
      throw new Error("Nama pemegang akun baru minimal 2 huruf.");
    }
    const res = await apiJson("/api/sync/actors", {
      method: "PATCH",
      body: JSON.stringify({ old_name: cleanOld, new_name: cleanNew }),
    });
    setTeamActors(res.team_actors || []);
    const nextCurrent = res.current_actor || res.actor || cleanNew;
    setActorName(nextCurrent);
    const stateRes = await apiJson("/api/sync/state", { method: "GET" }).catch(() => null);
    if (stateRes) {
      setKbliDecisions(stateRes.kbli_decisions || {});
      setEkstrimDecisions(stateRes.ekstrim_decisions || {});
      setKonfirmasiDrafts(stateRes.konfirmasi_drafts || []);
      setIpasDrafts(stateRes.ipas_drafts || []);
      setIpasResultFiles(stateRes.ipas_result_files || []);
      setTeamActors(stateRes.team_actors || res.team_actors || []);
      setDbStatus((prev) => ({
        ...prev,
        lastDecisionSync: stateRes.last_decision_sync || prev.lastDecisionSync,
        lastSourceSync: stateRes.last_source_sync || prev.lastSourceSync,
        syncLogs: stateRes.sync_logs || prev.syncLogs,
      }));
    }
    return nextCurrent;
  }, []);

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

  const applyParsedDataset = useCallback((kind, parsed) => {
    if (!parsed) return;
    if (kind === "kbli") setKbliData(parsed);
    else if (kind === "ntb") setNtbData(parsed);
    else if (kind === "ekstrim") setEkstrimData(parsed);
    else if (kind === "konfirmasi") setKonfirmasiData(parsed);
    else if (kind === "ipas") setIpasData(parsed);
    else if (kind === "dashboard") setDashboardTables([parsed]);
  }, []);

  const hydrateFromNeonPayload = useCallback(
    async (data, { mergeLocalIdbFiles = false } = {}) => {
      const nextMeta = { ...buildEmptyInputsMeta(), ...(data.inputs || {}) };
      const ds = data.datasets || {};
      const statusMap = data.source_sync_status || {};

      if (ds.kbli) setKbliData(ds.kbli);
      else if (!nextMeta.kbli?.exists) setKbliData(EMPTY_KBLI);

      if (ds.ntb) setNtbData(ds.ntb);
      else if (!nextMeta.ntb?.exists) setNtbData(EMPTY_NTB);

      const hasFreshEkstrim = ds.ekstrim?.summary?.engine_version === EKSTRIM_ENGINE_VERSION;
      if (ds.ekstrim && hasFreshEkstrim) {
        setEkstrimData(ds.ekstrim);
      } else if (!nextMeta.ekstrim?.exists) {
        setEkstrimData(EMPTY_EKSTRIM);
      }
      setKonfirmasiData(ds.konfirmasi || EMPTY_KONFIRMASI);
      const hasFreshIpas = ds.ipas?.summary?.engine_version === IPAS_ENGINE_VERSION;
      if (ds.ipas && hasFreshIpas) {
        setIpasData(ds.ipas);
      } else if (!nextMeta.ipas?.exists) {
        setIpasData(EMPTY_IPAS);
      }
      setDashboardTables(ds.dashboard ? [ds.dashboard] : []);

      const savedFiles = await loadAllInputFilesIdb();

      // Hydrate heavy/stale datasets (e.g., kbli, ntb, or old-engine ekstrim/ipas) using SHA-256 IndexedDB cache
      // or raw binary .xlsx download (/api/sync/source/[slot]) so zero re-upload is needed after deploys.
      const omittedRemoteSlots = Object.keys(nextMeta).filter(
        (kind) =>
          nextMeta[kind]?.exists &&
          (!ds[kind] || (kind === "ekstrim" && !hasFreshEkstrim) || (kind === "ipas" && !hasFreshIpas))
      );
      await Promise.all(
        omittedRemoteSlots.map(async (kind) => {
          const expectedSha = statusMap[kind]?.file_sha256 || "";
          const cached = savedFiles[kind];
          if (cached?.bytes && (!expectedSha || cached?.sha256 === expectedSha)) {
            fileBuffersRef.current[kind] = cached;
            const hasFreshSchema =
              kind === "kbli"
                ? Boolean(
                    cached.parsed?.summary?.engine_version === KBLI_ENGINE_VERSION &&
                      cached.parsed?.records?.[0] &&
                      "alt_kbli" in cached.parsed.records[0]
                  )
                : kind === "ntb"
                  ? Boolean(
                      cached.parsed?.summary?.engine_version === NTB_ENGINE_VERSION &&
                        "zero_aset_count" in (cached.parsed?.summary || {}) &&
                        "empty_kbli_count" in (cached.parsed?.summary || {})
                    )
                  : kind === "ekstrim"
                    ? Boolean(cached.parsed?.summary?.engine_version === EKSTRIM_ENGINE_VERSION)
                    : kind === "ipas"
                      ? Boolean(cached.parsed?.summary?.engine_version === IPAS_ENGINE_VERSION)
                      : true;
            if (cached.parsed && hasFreshSchema) {
              applyParsedDataset(kind, cached.parsed);
            } else {
              const parsed = await parseSingleSlot(kind, cached.bytes, cached.name || nextMeta[kind]?.name);
              await saveInputFileIdb(kind, { ...cached, parsed }).catch(() => {});
            }
            return;
          }

          const res = await fetch(`/api/sync/source/${encodeURIComponent(kind)}`, { cache: "no-store" });
          if (!res.ok) return;
          const bytes = await res.arrayBuffer();
          const fileName = nextMeta[kind]?.name || `${kind}.xlsx`;
          const parsed = await parseSingleSlot(kind, bytes, fileName);
          const freshMeta = {
            kind,
            name: fileName,
            lastModified: nextMeta[kind]?.lastModified || null,
            sha256: expectedSha,
            bytes,
            parsed,
          };
          fileBuffersRef.current[kind] = freshMeta;
          await saveInputFileIdb(kind, freshMeta).catch(() => {});
        })
      );

      if (mergeLocalIdbFiles) {
        for (const [kind, item] of Object.entries(savedFiles)) {
          if (!item?.bytes || !INPUT_SLOT_LABELS[kind]) continue;
          const expectedSha = statusMap[kind]?.file_sha256 || "";
          if (nextMeta[kind]?.exists && expectedSha && item.sha256 !== expectedSha) {
            delete fileBuffersRef.current[kind];
            continue;
          }
          if (!fileBuffersRef.current[kind]) {
            fileBuffersRef.current[kind] = item;
          }
          if (!nextMeta[kind]?.exists) {
            nextMeta[kind] = {
              name: item.name,
              exists: true,
              lastModified: item.lastModified,
              localOnly: true,
            };
            await parseSingleSlot(kind, item.bytes, item.name);
          }
        }
      }
      setInputMeta(nextMeta);

      setTeamActors(data.team_actors || []);
      const resolvedActor = String(data.current_actor || "").trim();
      setActorName(resolvedActor);
      if (!resolvedActor && pathname !== "/login" && !actorPromptDismissedRef.current) {
        setActorModalOpenState(true);
      } else if (resolvedActor) {
        actorPromptDismissedRef.current = false;
        setActorModalOpenState(false);
      }
      setIpasResultFiles(data.ipas_result_files || []);
      setKbliDecisions(data.kbli_decisions || {});
      setEkstrimDecisions(data.ekstrim_decisions || {});
      setKonfirmasiDrafts(data.konfirmasi_drafts || []);
      setIpasDrafts(data.ipas_drafts || []);
      setExportBatches(data.export_batches || []);
      setLastDisetorItemsByKind(data.last_disetor_items_by_kind || { konfirmasi: {}, kbli: {}, ipas: {} });
      setKbliHistory(data.kbli_history || []);
      setLastSavedAt(data.last_decision_sync?.updated_at || null);

      setDbStatus({
        connected: Boolean(data.db_connected),
        syncing: false,
        syncError: "",
        lastDecisionSync: data.last_decision_sync || null,
        lastSourceSync: data.last_source_sync || null,
        lastBackupSync: data.last_backup_sync || null,
        tableCounts: data.table_counts || {},
        sourceSyncStatus: statusMap,
        syncLogs: data.sync_logs || [],
      });
    },
    [applyParsedDataset, parseSingleSlot, pathname]
  );

  const refreshFromNeon = useCallback(
    async ({ silent = false, mergeLocalIdbFiles = false } = {}) => {
      setDbStatus((prev) => ({ ...prev, syncing: true, syncError: "" }));
      try {
        const data = await apiJson("/api/sync/state", { method: "GET" });
        await hydrateFromNeonPayload(data, { mergeLocalIdbFiles });
        lastRefreshAtRef.current = Date.now();
        if (!silent) {
          toast.success("Data terbaru berhasil disinkronkan dari database.");
        }
        return data;
      } catch (err) {
        const msg = err?.message || "Gagal terhubung ke database.";
        setDbStatus((prev) => ({ ...prev, syncing: false, syncError: msg }));
        if (!silent) toast.error(msg);
        return null;
      }
    },
    [hydrateFromNeonPayload]
  );

  const buildExpectedHashes = useCallback(
    (slots = []) => {
      const hashes = {};
      for (const s of slots) {
        const sha = String(inputMeta?.[s]?.sha256 || "").trim();
        if (sha) hashes[s] = sha;
      }
      return hashes;
    },
    [inputMeta]
  );

  useEffect(() => {
    if (pathname === "/login") {
      hasHydratedRef.current = false;
      setLoading(false);
      return;
    }
    let cancelled = false;
    if (!hasHydratedRef.current) setLoading(true);
    (async () => {
      try {
        const data = await apiJson("/api/sync/state", { method: "GET" });
        if (!cancelled) {
          await hydrateFromNeonPayload(data, { mergeLocalIdbFiles: true });
          lastRefreshAtRef.current = Date.now();
          hasHydratedRef.current = true;
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err?.message || "Gagal memuat status dari database.";
          setDbStatus((prev) => ({ ...prev, connected: false, syncing: false, syncError: msg }));
          try {
            const savedFiles = await loadAllInputFilesIdb();
            const nextMeta = buildEmptyInputsMeta();
            for (const [kind, item] of Object.entries(savedFiles)) {
              if (!item?.bytes || !INPUT_SLOT_LABELS[kind]) continue;
              fileBuffersRef.current[kind] = item;
              nextMeta[kind] = {
                name: item.name,
                exists: true,
                lastModified: item.lastModified,
                localOnly: true,
              };
              await parseSingleSlot(kind, item.bytes, item.name);
            }
            setInputMeta(nextMeta);
          } catch {
            // Ignore empty IDB
          }
        }
      } finally {
        if (!cancelled) {
          hasHydratedRef.current = true;
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pathname, hydrateFromNeonPayload, parseSingleSlot]);

  useEffect(() => {
    if (pathname === "/login" || typeof window === "undefined") return;
    const maybeSilentRefresh = () => {
      if (document.visibilityState === "hidden") return;
      if (loading || dbStatus.syncing) return;
      if (Date.now() - lastRefreshAtRef.current < 20000) return;
      refreshFromNeon({ silent: true });
    };
    window.addEventListener("focus", maybeSilentRefresh);
    document.addEventListener("visibilitychange", maybeSilentRefresh);
    return () => {
      window.removeEventListener("focus", maybeSilentRefresh);
      document.removeEventListener("visibilitychange", maybeSilentRefresh);
    };
  }, [pathname, loading, dbStatus.syncing, refreshFromNeon]);

  const recordLocalLog = useCallback((actionType, summaryText, updatedAt, actor) => {
    const resolvedActor = normalizeActorName(actor);
    const ts = updatedAt || new Date().toISOString();
    setLastSavedAt(ts);
    setDbStatus((prev) => ({
      ...prev,
      connected: true,
      syncError: "",
      lastDecisionSync:
        actionType === "source_sync"
          ? prev.lastDecisionSync
          : { updated_at: ts, actor_name: resolvedActor, action_type: actionType, summary: summaryText },
      syncLogs: [
        {
          id: makeSyncId("log"),
          action_type: actionType,
          summary: summaryText,
          actor_name: resolvedActor,
          created_at: ts,
        },
        ...(prev.syncLogs || []),
      ].slice(0, 150),
    }));
  }, []);

  const uploadSlotToNeon = useCallback(
    async ({ kind, file, bytes, name, lastModified }) => {
      const form = new FormData();
      const blob =
        file ||
        new File([bytes], name || `${kind}.xlsx`, {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          lastModified: lastModified || Date.now(),
        });
      form.append("slot", kind);
      form.append("file", blob);
      form.append("file_last_modified", String(lastModified || blob.lastModified || Date.now()));
      form.append("actor_name", normalizeActorName(actorName));

      const res = await fetch("/api/sync/source", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Gagal mengunggah ${name || kind} ke database.`);
      }
      return data;
    },
    [actorName]
  );

  const applyDeltaLocally = useCallback((parsedKbli, parsedKonf) => {
    setKbliDecisions((prevKbli) => {
      const { kbliDecisions: nextKbli } = filterDecisionsAgainstSourceDelta({
        kbliDecisions: prevKbli,
        parsedKbli,
      });
      return nextKbli;
    });
    setKonfirmasiDrafts((prevKonf) => {
      const { konfirmasiDrafts: nextKonf } = filterDecisionsAgainstSourceDelta({
        konfirmasiDrafts: prevKonf,
        parsedKonf,
      });
      return nextKonf;
    });
  }, []);

  const loadFilesIntoSession = useCallback(
    async (entries) => {
      let loadedCount = 0;
      let totalRepairedUuids = 0;
      let totalAlignedExcel = 0;
      let parsedKbli = null;
      let parsedKonf = null;
      const updates = {};
      const syncedStatuses = {};
      const actor = normalizeActorName(actorName);

      setDbStatus((prev) => ({ ...prev, syncing: true, syncError: "" }));

      try {
        for (const { kind, file } of entries) {
          if (!kind || !file) continue;
          let buf = await file.arrayBuffer();
          const uploaded = await uploadSlotToNeon({
            kind,
            file,
            bytes: buf,
            name: file.name,
            lastModified: file.lastModified,
          });
          const repairedCount = Number(uploaded.repaired_uuid_count || 0);
          totalRepairedUuids += repairedCount;
          totalAlignedExcel += Number(uploaded.removed_kbli || 0) + Number(uploaded.removed_konfirmasi || 0);
          if (kind === "kbli" && repairedCount > 0) {
            const repaired = await repairKbliWorkbookBufferIfNeeded(buf);
            if (repaired.buffer) buf = repaired.buffer;
          }
          const parsed = uploaded.parsed || (await parseSingleSlot(kind, buf, file.name));
          if (uploaded.parsed) applyParsedDataset(kind, uploaded.parsed);
          if (kind === "kbli") parsedKbli = parsed;
          if (kind === "konfirmasi") parsedKonf = parsed;

          const st = uploaded.status;
          const meta = {
            kind,
            name: file.name,
            lastModified: file.lastModified,
            sha256: st?.file_sha256 || uploaded.file_sha256 || "",
            bytes: buf,
            parsed,
          };
          fileBuffersRef.current[kind] = meta;
          await saveInputFileIdb(kind, meta).catch(() => {});
          updates[kind] = {
            name: file.name,
            exists: true,
            lastModified: file.lastModified,
            syncedAt: st?.synced_at,
            syncedByName: st?.synced_by_name || actor,
            sha256: st?.file_sha256,
            deltaSummary: st?.delta_summary,
          };
          if (st) syncedStatuses[kind] = st;
          recordLocalLog(
            "source_sync",
            st?.delta_summary ? `Upload ${kind.toUpperCase()}: ${file.name} (${st.delta_summary})` : `Upload ${kind.toUpperCase()}: ${file.name}`,
            st?.synced_at,
            actor
          );
          loadedCount += 1;
        }

        setInputMeta((prev) => ({ ...prev, ...updates }));
        if (parsedKbli || parsedKonf) {
          applyDeltaLocally(parsedKbli, parsedKonf);
        }
        if (Object.keys(syncedStatuses).length > 0) {
          const latestSt = Object.values(syncedStatuses).sort((a, b) =>
            String(b.synced_at || "").localeCompare(String(a.synced_at || ""))
          )[0];
          setDbStatus((prev) => ({
            ...prev,
            connected: true,
            syncing: false,
            lastSourceSync: latestSt || prev.lastSourceSync,
            sourceSyncStatus: { ...prev.sourceSyncStatus, ...syncedStatuses },
          }));
        } else {
          setDbStatus((prev) => ({ ...prev, syncing: false }));
        }
        return { count: loadedCount, repairedUuids: totalRepairedUuids, alignedExcel: totalAlignedExcel };
      } catch (err) {
        setDbStatus((prev) => ({ ...prev, syncing: false, syncError: err?.message || "" }));
        throw err;
      }
    },
    [actorName, uploadSlotToNeon, parseSingleSlot, applyParsedDataset, applyDeltaLocally, recordLocalLog]
  );

  const executeSlotUpload = useCallback(
    async (items, isSingle = false) => {
      try {
        const res = await loadFilesIntoSession(items);
        const notes = [];
        if (res.repairedUuids > 0) notes.push(`${res.repairedUuids} ID penugasan rusak otomatis diperbaiki`);
        if (res.alignedExcel > 0) notes.push(`${res.alignedExcel} isian diselaraskan dengan Excel terbaru`);
        const suffix = notes.length > 0 ? ` (${notes.join(" · ")})` : "";
        if (isSingle && items[0]) {
          toast.success(`${INPUT_SLOT_LABELS[items[0].kind] || items[0].kind} disimpan: ${items[0].file.name}${suffix}`);
        } else {
          toast.success(`${res.count} file Excel disimpan ke penyimpanan tim${suffix}.`);
        }
        return res.count;
      } catch (err) {
        toast.error(err.message || "Gagal memuat file Excel.");
        return 0;
      }
    },
    [loadFilesIntoSession]
  );

  const loadSingleSlotFile = useCallback(
    async (kind, file) => {
      if (!file) return;
      const existingName =
        inputMeta?.[kind]?.exists
          ? inputMeta[kind]?.name || dbStatus.sourceSyncStatus?.[kind]?.file_name || kind
          : dbStatus.sourceSyncStatus?.[kind]?.file_name || "";
      if (existingName) {
        setPendingFileAction({
          type: "replace_slots",
          isSingle: true,
          items: [{ kind, file, existingName }],
        });
        return;
      }
      await executeSlotUpload([{ kind, file }], true);
    },
    [dbStatus.sourceSyncStatus, executeSlotUpload, inputMeta]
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
      const enriched = matched.map((m) => ({
        ...m,
        existingName:
          inputMeta?.[m.kind]?.exists
            ? inputMeta[m.kind]?.name || dbStatus.sourceSyncStatus?.[m.kind]?.file_name || m.kind
            : dbStatus.sourceSyncStatus?.[m.kind]?.file_name || "",
      }));
      if (enriched.some((m) => Boolean(m.existingName))) {
        setPendingFileAction({
          type: "replace_slots",
          isSingle: false,
          items: enriched,
        });
        return 0;
      }
      return executeSlotUpload(matched, false);
    },
    [dbStatus.sourceSyncStatus, executeSlotUpload, inputMeta]
  );

  const buildSyncedKonfirmasiDrafts = useCallback((rec, dec, currentDrafts, actor) => {
    const clean = currentDrafts.filter((d) => !(d.source === "kbli" && d.source_key === rec.row_key));
    if (!dec.sync_konfirmasi) return { nextDrafts: clean, newDraft: null };

    const kbliF = normalizeKbli(dec.kbli_final || rec.kbli_asal);
    const katF = normalizeCategory(dec.kategori_final || rec.kategori_asal);
    if (kbliF === rec.kbli_asal && katF === rec.kategori_asal) {
      return { nextDrafts: clean, newDraft: null };
    }

    const ubUmkm = rec.ub_umkm === "UB" ? "UB" : "UMKM";
    const varKbli = STD_VARS[ubUmkm].kbli;
    const routed = routeKbliToPjkSheet(katF, kbliF);

    const newDraft = {
      id: makeSyncId("kbli"),
      source: "kbli",
      source_key: rec.row_key,
      kab_kota: rec.kab_kota || SATKER_NAME,
      kecamatan: rec.kecamatan || "",
      desa: rec.desa || "",
      sls: "",
      sub_sls: "",
      id_assignment: rec.assignment_id,
      index_1: rec.index1,
      code_identity: rec.code_identity || "",
      nama_usaha: rec.nama_usaha,
      ub_umkm: ubUmkm,
      variabel: varKbli,
      deskripsi: formatKbliKonfirmasiDeskripsi({ rec, kbliFinal: kbliF, alasan: dec.alasan }),
      nilai_asal: rec.kbli_asal || rec.kbli_asal_raw || "",
      nilai_usulan: kbliF,
      tindak_lanjut: "Belum",
      keterangan: dec.alasan || "",
      kategori: katF,
      kbli: kbliF,
      target_sheet: dec.target_sheet || routed.sheet,
      updated_by_name: actor,
      updated_at: new Date().toISOString(),
    };

    return { nextDrafts: [...clean, newDraft], newDraft };
  }, []);

  const saveKbliDecision = useCallback(
    async (req) => {
      const rec = kbliByKey.get(req.row_key);
      if (!rec) throw new Error("Baris usaha tidak ditemukan.");
      const actor = normalizeActorName(actorName);
      const existingOwner = kbliDecisions[rec.row_key]?.updated_by_name;
      if (isOwnedByOtherActor(existingOwner, actor)) {
        throw new Error(
          `Baris KBLI ini sudah dikerjakan oleh ${existingOwner} dan tidak dapat dimodifikasi oleh ${actor}.`
        );
      }
      const nowIso = new Date().toISOString();

      const dec = {
        status_verifikasi: req.status_verifikasi || "Sudah Verifikasi",
        kategori_final: normalizeCategory(req.kategori_final || rec.rec_kategori || rec.kategori_asal),
        kbli_final: normalizeKbli(req.kbli_final || rec.rec_kbli || rec.kbli_asal),
        remark_code: req.remark_code || "#DC_01",
        alasan: req.alasan || "",
        sync_konfirmasi: req.sync_konfirmasi !== false,
        target_sheet: req.target_sheet || "",
        settled_in_excel: false,
        updated_by_name: actor,
        updated_at: nowIso,
      };

      const prevKbli = kbliDecisions;
      const prevKonf = konfirmasiDrafts;
      const nextKbli = { ...prevKbli, [rec.row_key]: dec };
      const { nextDrafts: nextKonf, newDraft } = buildSyncedKonfirmasiDrafts(rec, dec, prevKonf, actor);

      setKbliDecisions(nextKbli);
      setKonfirmasiDrafts(nextKonf);

      try {
        const res = await apiJson("/api/sync/kbli", {
          method: "POST",
          body: JSON.stringify({
            row_key: rec.row_key,
            nama_usaha: rec.nama_usaha,
            decision: {
              ...dec,
              assignment_id: rec.assignment_id,
              index1: rec.index1,
              nama_usaha: rec.nama_usaha,
              kbli_asal: rec.kbli_asal || rec.kbli_asal_raw || "",
              kategori_asal: rec.kategori_asal || "",
            },
            konfirmasi_draft: newDraft,
            expected_source_hashes: buildExpectedHashes(["kbli", "konfirmasi"]),
            actor_name: actor,
          }),
        });
        recordLocalLog(
          "kbli",
          `Cek KBLI: ${rec.nama_usaha} → ${dec.kategori_final} ${dec.kbli_final}`,
          res.updated_at,
          actor
        );
        setKbliHistory((prev) => [
          {
            id: makeSyncId("khist"),
            row_key: rec.row_key,
            assignment_id: rec.assignment_id,
            index1: rec.index1,
            nama_usaha: rec.nama_usaha,
            kbli_awal: rec.kbli_asal || rec.kbli_asal_raw || "",
            kategori_awal: rec.kategori_asal || "",
            kbli_final: dec.kbli_final,
            kategori_final: dec.kategori_final,
            status_verifikasi: dec.status_verifikasi,
            alasan: dec.alasan,
            changed_by_name: actor,
            changed_at: res.updated_at || nowIso,
          },
          ...prev,
        ]);
        return dec;
      } catch (err) {
        setKbliDecisions(prevKbli);
        setKonfirmasiDrafts(prevKonf);
        if (err?.status === 409 || err?.status === 403) {
          refreshFromNeon({ silent: true });
        }
        throw err;
      }
    },
    [
      kbliByKey,
      actorName,
      kbliDecisions,
      konfirmasiDrafts,
      buildSyncedKonfirmasiDrafts,
      buildExpectedHashes,
      refreshFromNeon,
      recordLocalLog,
    ]
  );

  const deleteKbliDecisionsBatch = useCallback(
    async (rowKeys = []) => {
      const actor = normalizeActorName(actorName);
      const keys = Array.from(new Set((rowKeys || []).map((k) => String(k)).filter(Boolean))).filter(
        (k) =>
          kbliDecisions[k] &&
          !kbliDecisions[k]?.settled_in_excel &&
          !isOwnedByOtherActor(kbliDecisions[k]?.updated_by_name, actor)
      );
      if (keys.length === 0) return { deleted: 0 };
      const prevKbli = kbliDecisions;
      const prevKonf = konfirmasiDrafts;
      const keySet = new Set(keys);
      const nextKbli = { ...prevKbli };
      for (const k of keys) delete nextKbli[k];
      const nextKonf = prevKonf.filter((d) => !(d.source === "kbli" && keySet.has(d.source_key)));

      setKbliDecisions(nextKbli);
      setKonfirmasiDrafts(nextKonf);

      try {
        const res = await apiJson("/api/sync/kbli", {
          method: "DELETE",
          body: JSON.stringify({ row_keys: keys, actor_name: actor }),
        });
        recordLocalLog("kbli", `Batalkan cek ${keys.length} usaha KBLI`, res.updated_at, actor);
        return { deleted: res.deleted || keys.length };
      } catch (err) {
        setKbliDecisions(prevKbli);
        setKonfirmasiDrafts(prevKonf);
        throw err;
      }
    },
    [actorName, kbliDecisions, konfirmasiDrafts, recordLocalLog]
  );

  const deleteKbliDecision = useCallback(
    async (rowKey) => {
      await deleteKbliDecisionsBatch([rowKey]);
    },
    [deleteKbliDecisionsBatch]
  );

  const applySelectedKbliDecisions = useCallback(
    async (rowKeys = [], actionType = "ACCEPT_SUGGEST") => {
      const keys = Array.from(new Set((rowKeys || []).map((k) => String(k)).filter(Boolean)));
      if (keys.length === 0) return { applied: 0 };
      const actor = normalizeActorName(actorName);
      const nowIso = new Date().toISOString();
      const prevKbli = kbliDecisions;
      const prevKonf = konfirmasiDrafts;

      let nextKbli = { ...prevKbli };
      let nextKonf = [...prevKonf];
      const addedDecisions = [];
      const addedKonfDrafts = [];
      const newlyReviewedKeys = [];
      let applied = 0;

      for (const rk of keys) {
        const rec = kbliByKey.get(rk);
        if (!rec) continue;
        if (isOwnedByOtherActor(nextKbli[rk]?.updated_by_name, actor)) continue;
        if (!prevKbli[rk]) newlyReviewedKeys.push(rk);

        let kbliTarget = "";
        let katTarget = "";
        let isSame = false;
        let reasonText = "";

        if (actionType === "KEEP_ORIGINAL") {
          if (rec.is_invalid_asal || !rec.kbli_asal) continue;
          kbliTarget = rec.kbli_asal;
          katTarget = rec.kategori_asal;
          isSame = true;
          reasonText = "Sesuai kondisi lapangan";
        } else {
          if (!rec.rec_kbli) continue;
          kbliTarget = rec.rec_kbli;
          katTarget = rec.rec_kategori || rec.kategori_asal;
          isSame = kbliTarget === rec.kbli_asal && katTarget === rec.kategori_asal;
          reasonText = rec.rec_reason || (isSame ? "Sesuai kondisi lapangan" : "Mengikuti saran");
        }

        const dec = {
          status_verifikasi: isSame ? "Sudah Verifikasi (Tetap)" : "Sudah Verifikasi (Usulan)",
          kategori_final: katTarget,
          kbli_final: kbliTarget,
          remark_code: isSame ? "#DC_00" : "#DC_01",
          alasan: reasonText,
          sync_konfirmasi: !isSame,
          settled_in_excel: false,
          updated_by_name: actor,
          updated_at: nowIso,
        };
        nextKbli[rk] = dec;
        addedDecisions.push({
          row_key: rk,
          assignment_id: rec.assignment_id,
          index1: rec.index1,
          nama_usaha: rec.nama_usaha,
          kbli_asal: rec.kbli_asal || rec.kbli_asal_raw || "",
          kategori_asal: rec.kategori_asal || "",
          ...dec,
        });

        const synced = buildSyncedKonfirmasiDrafts(rec, dec, nextKonf, actor);
        nextKonf = synced.nextDrafts;
        if (synced.newDraft) addedKonfDrafts.push(synced.newDraft);
        applied += 1;
      }

      if (applied === 0) return { applied: 0 };

      setKbliDecisions(nextKbli);
      setKonfirmasiDrafts(nextKonf);

      try {
        const label =
          actionType === "KEEP_ORIGINAL"
            ? `Tetapkan Tetap (${applied} usaha dipilih)`
            : `Terima Saran (${applied} usaha dipilih)`;
        const res = await apiJson("/api/sync/kbli/batch", {
          method: "POST",
          body: JSON.stringify({
            decisions: addedDecisions,
            konfirmasi_drafts: addedKonfDrafts,
            expected_source_hashes: buildExpectedHashes(["kbli", "konfirmasi"]),
            action_label: label,
            actor_name: actor,
          }),
        });
        recordLocalLog("kbli", label, res.updated_at, actor);
        setKbliHistory((prev) => [
          ...addedDecisions.map((d) => ({
            id: makeSyncId("khist"),
            row_key: d.row_key,
            assignment_id: d.assignment_id,
            index1: d.index1,
            nama_usaha: d.nama_usaha,
            kbli_awal: d.kbli_asal,
            kategori_awal: d.kategori_asal,
            kbli_final: d.kbli_final,
            kategori_final: d.kategori_final,
            status_verifikasi: d.status_verifikasi,
            alasan: d.alasan,
            changed_by_name: actor,
            changed_at: res.updated_at || nowIso,
          })),
          ...prev,
        ]);
        return { applied, newlyReviewedKeys };
      } catch (err) {
        setKbliDecisions(prevKbli);
        setKonfirmasiDrafts(prevKonf);
        if (err?.status === 409 || err?.status === 403) {
          refreshFromNeon({ silent: true });
        }
        throw err;
      }
    },
    [
      actorName,
      kbliDecisions,
      konfirmasiDrafts,
      kbliByKey,
      buildSyncedKonfirmasiDrafts,
      buildExpectedHashes,
      refreshFromNeon,
      recordLocalLog,
    ]
  );

  const bulkDeleteKbliDecisions = useCallback(
    async (bulkMode = "AUTO_KEEP") => {
      const actor = normalizeActorName(actorName);
      try {
        const res = await apiJson(`/api/sync/kbli?bulk_mode=${encodeURIComponent(bulkMode)}`, {
          method: "DELETE",
          body: JSON.stringify({ bulk_mode: bulkMode, actor_name: actor }),
        });
        await refreshFromNeon({ silent: true });
        return res.deleted || 0;
      } catch (err) {
        toast.error(err.message || "Gagal membatalkan keputusan KBLI.");
        return 0;
      }
    },
    [actorName, refreshFromNeon]
  );

  const batchApproveKbli = useCallback(
    async (mode, syncKonfirmasi = true, allowedRowKeys = null) => {
      const actor = normalizeActorName(actorName);
      const nowIso = new Date().toISOString();
      const prevKbli = kbliDecisions;
      const prevKonf = konfirmasiDrafts;
      const keyFilter = allowedRowKeys instanceof Set ? allowedRowKeys : null;

      let nextKbli = { ...prevKbli };
      let nextKonf = [...prevKonf];
      const addedDecisions = [];
      const addedKonfDrafts = [];
      let applied = 0;

      for (const rec of kbliData.records || []) {
        if (nextKbli[rec.row_key]) continue;
        if (keyFilter && !keyFilter.has(rec.row_key)) continue;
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
          settled_in_excel: false,
          updated_by_name: actor,
          updated_at: nowIso,
        };
        nextKbli[rec.row_key] = dec;
        addedDecisions.push({
          row_key: rec.row_key,
          assignment_id: rec.assignment_id,
          index1: rec.index1,
          nama_usaha: rec.nama_usaha,
          kbli_asal: rec.kbli_asal || rec.kbli_asal_raw || "",
          kategori_asal: rec.kategori_asal || "",
          ...dec,
        });

        const synced = buildSyncedKonfirmasiDrafts(rec, dec, nextKonf, actor);
        nextKonf = synced.nextDrafts;
        if (synced.newDraft) addedKonfDrafts.push(synced.newDraft);
        applied += 1;
      }

      if (applied === 0) return { applied: 0 };

      setKbliDecisions(nextKbli);
      setKonfirmasiDrafts(nextKonf);

      try {
        const res = await apiJson("/api/sync/kbli/batch", {
          method: "POST",
          body: JSON.stringify({
            decisions: addedDecisions,
            konfirmasi_drafts: addedKonfDrafts,
            expected_source_hashes: buildExpectedHashes(["kbli", "konfirmasi"]),
            action_label: `Batch KBLI (${mode}: ${applied} usaha)`,
            actor_name: actor,
          }),
        });
        recordLocalLog("kbli", `Batch KBLI (${mode}: ${applied} usaha)`, res.updated_at, actor);
        setKbliHistory((prev) => [
          ...addedDecisions.map((d) => ({
            id: makeSyncId("khist"),
            row_key: d.row_key,
            assignment_id: d.assignment_id,
            index1: d.index1,
            nama_usaha: d.nama_usaha,
            kbli_awal: d.kbli_asal,
            kategori_awal: d.kategori_asal,
            kbli_final: d.kbli_final,
            kategori_final: d.kategori_final,
            status_verifikasi: d.status_verifikasi,
            alasan: d.alasan,
            changed_by_name: actor,
            changed_at: res.updated_at || nowIso,
          })),
          ...prev,
        ]);
        return { applied };
      } catch (err) {
        setKbliDecisions(prevKbli);
        setKonfirmasiDrafts(prevKonf);
        if (err?.status === 409 || err?.status === 403) {
          refreshFromNeon({ silent: true });
        }
        toast.error(err.message || "Gagal menyimpan batch KBLI ke database.");
        return { applied: 0 };
      }
    },
    [
      actorName,
      kbliDecisions,
      konfirmasiDrafts,
      kbliData.records,
      buildSyncedKonfirmasiDrafts,
      buildExpectedHashes,
      refreshFromNeon,
      recordLocalLog,
    ]
  );

  const upsertKonfirmasiDraftsBatch = useCallback(
    async (items) => {
      const actor = normalizeActorName(actorName);
      const nowIso = new Date().toISOString();
      const list = Array.isArray(items) ? items : [items];
      const normalized = list.map((item) => {
        const id = item.id || makeSyncId("manual");
        const routed = routeKbliToPjkSheet(normalizeCategory(item.kategori), normalizeKbli(item.kbli));
        return {
          ...item,
          id,
          kab_kota: item.kab_kota || SATKER_NAME,
          target_sheet: item.target_sheet || routed.sheet,
          tindak_lanjut: item.tindak_lanjut || "Belum",
          nilai_asal: item.nilai_asal ?? null,
          updated_by_name: actor,
          updated_at: nowIso,
        };
      });

      const prevKonf = konfirmasiDrafts;
      for (const clean of normalized) {
        const existing = prevKonf.find((d) => d.id === clean.id);
        if (existing && isOwnedByOtherActor(existing.updated_by_name, actor)) {
          throw new Error(
            `Draft konfirmasi "${existing.nama_usaha || clean.id}" dibuat oleh ${existing.updated_by_name} dan tidak dapat dimodifikasi.`
          );
        }
      }
      const nextKonf = [...prevKonf];
      for (const clean of normalized) {
        const idx = nextKonf.findIndex((d) => d.id === clean.id);
        if (idx >= 0) nextKonf[idx] = clean;
        else nextKonf.push(clean);
      }
      setKonfirmasiDrafts(nextKonf);

      try {
        const res = await apiJson("/api/sync/konfirmasi", {
          method: "POST",
          body: JSON.stringify({
            items: normalized,
            expected_source_hashes: buildExpectedHashes(["konfirmasi", "ekstrim"]),
            actor_name: actor,
          }),
        });
        recordLocalLog("konfirmasi", `Simpan ${normalized.length} draft Konfirmasi Data`, res.updated_at, actor);
        return normalized;
      } catch (err) {
        setKonfirmasiDrafts(prevKonf);
        if (err?.status === 409 || err?.status === 403) {
          refreshFromNeon({ silent: true });
        }
        throw err;
      }
    },
    [actorName, konfirmasiDrafts, buildExpectedHashes, refreshFromNeon, recordLocalLog]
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
      const actor = normalizeActorName(actorName);
      const prevKonf = konfirmasiDrafts;
      const prevKbli = kbliDecisions;
      const prevEkstrim = ekstrimDecisions;
      const localResult = removeDraftFromLocalState({
        id,
        actorName: actor,
        konfirmasiDrafts: prevKonf,
        kbliDecisions: prevKbli,
        ekstrimDecisions: prevEkstrim,
      });
      if (!localResult.ok) {
        toast.error(localResult.reason);
        return { deleted: 0, canceled_kbli: false };
      }

      setKonfirmasiDrafts(localResult.konfirmasiDrafts);
      if (localResult.kbliDecisions !== prevKbli) setKbliDecisions(localResult.kbliDecisions);
      if (localResult.ekstrimDecisions !== prevEkstrim) setEkstrimDecisions(localResult.ekstrimDecisions);

      try {
        const res = await apiJson(`/api/sync/konfirmasi?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          body: JSON.stringify({ id, actor_name: actor }),
        });
        const actuallyCanceledKbli = localResult.canceledKbli || (res.deleted_kbli || 0) > 0;
        if (res.deleted_kbli_key) {
          setKbliDecisions((curr) => {
            if (!(res.deleted_kbli_key in curr)) return curr;
            const copy = { ...curr };
            delete copy[res.deleted_kbli_key];
            return copy;
          });
        }
        if (res.deleted_ekstrim_key) {
          setEkstrimDecisions((curr) => {
            if (!(res.deleted_ekstrim_key in curr)) return curr;
            const copy = { ...curr };
            delete copy[res.deleted_ekstrim_key];
            return copy;
          });
        }
        recordLocalLog(
          actuallyCanceledKbli ? "kbli" : "konfirmasi",
          actuallyCanceledKbli ? "Hapus draft & batalkan cek KBLI" : "Hapus draft Konfirmasi Data",
          res.updated_at,
          actor
        );
        return { deleted: res.deleted || 1, canceled_kbli: actuallyCanceledKbli };
      } catch (err) {
        setKonfirmasiDrafts(prevKonf);
        setKbliDecisions(prevKbli);
        setEkstrimDecisions(prevEkstrim);
        toast.error(err.message || "Gagal menghapus draft dari database.");
        return { deleted: 0, canceled_kbli: false, error: true };
      }
    },
    [actorName, konfirmasiDrafts, kbliDecisions, ekstrimDecisions, recordLocalLog]
  );

  const addIpasDraft = useCallback(
    async (item) => {
      const actor = normalizeActorName(actorName);
      const nowIso = new Date().toISOString();
      const rule = String(item.rule || "").trim();
      const satker = String(item.satker || SATKER_CODE).trim();
      if (!rule) throw new Error("Syarat filter IPAS tidak boleh kosong.");
      const exists = ipasDrafts.some((d) => d.rule === rule && (d.satker || SATKER_CODE) === satker);
      if (exists) throw new Error("Permintaan dengan syarat filter ini sudah ada di antrean.");

      const draft = {
        id: item.id || makeSyncId("ipas"),
        nama: item.nama || actor,
        satker,
        deskripsi: item.deskripsi || "",
        variabel: item.variabel || "semua variabel",
        rule,
        created_by_name: actor,
        created_at: nowIso,
      };

      const prevIpas = ipasDrafts;
      setIpasDrafts([...prevIpas, draft]);

      try {
        const res = await apiJson("/api/sync/ipas", {
          method: "POST",
          body: JSON.stringify({ draft, actor_name: actor }),
        });
        recordLocalLog("ipas", `Tambah permintaan IPAS: ${draft.deskripsi || draft.rule}`, res.draft?.created_at, actor);
      } catch (err) {
        setIpasDrafts(prevIpas);
        throw err;
      }
    },
    [actorName, ipasDrafts, recordLocalLog]
  );

  const addIpasDraftsBatch = useCallback(
    async (items = []) => {
      const actor = normalizeActorName(actorName);
      const nowIso = new Date().toISOString();
      const seen = new Set(ipasDrafts.map((d) => `${d.satker || SATKER_CODE}|${String(d.rule || "").trim()}`));
      const toCreate = [];
      for (const item of items || []) {
        const satker = String(item?.satker || SATKER_CODE).trim();
        const rule = String(item?.rule || "").trim();
        const key = `${satker}|${rule}`;
        if (!rule || seen.has(key)) continue;
        seen.add(key);
        toCreate.push({
          id: item.id || makeSyncId("ipas"),
          nama: item.nama || actor,
          satker,
          deskripsi: item.deskripsi || "",
          variabel: item.variabel || "semua variabel",
          rule,
          created_by_name: actor,
          created_at: nowIso,
        });
      }
      if (toCreate.length === 0) return { added: 0 };

      const prevIpas = ipasDrafts;
      setIpasDrafts([...prevIpas, ...toCreate]);

      try {
        const res = await apiJson("/api/sync/ipas", {
          method: "POST",
          body: JSON.stringify({ drafts: toCreate, actor_name: actor }),
        });
        recordLocalLog("ipas", `Tambah ${res.added?.length || toCreate.length} permintaan IPAS sekaligus`, res.updated_at, actor);
        return { added: res.added?.length || toCreate.length };
      } catch (err) {
        setIpasDrafts(prevIpas);
        throw err;
      }
    },
    [actorName, ipasDrafts, recordLocalLog]
  );

  const updateIpasDraft = useCallback(
    async (id, patch) => {
      const actor = normalizeActorName(actorName);
      const prevIpas = ipasDrafts;
      const target = prevIpas.find((d) => d.id === id);
      if (!target) throw new Error("Permintaan IPAS tidak ditemukan.");
      const owner = target.created_by_name || target.nama;
      if (isOwnedByOtherActor(owner, actor)) {
        throw new Error(`Permintaan IPAS ini dibuat oleh ${owner} dan tidak dapat diubah oleh ${actor}.`);
      }

      const rule = String(patch?.rule ?? target.rule ?? "").trim();
      if (!rule) throw new Error("Syarat filter IPAS tidak boleh kosong.");
      const deskripsi = String(patch?.deskripsi ?? target.deskripsi ?? "").trim();
      const variabel = String(patch?.variabel ?? target.variabel ?? "semua variabel").trim() || "semua variabel";
      const dup = prevIpas.some(
        (d) => d.id !== id && (d.satker || SATKER_CODE) === (target.satker || SATKER_CODE) && d.rule === rule
      );
      if (dup) throw new Error("Permintaan dengan syarat filter ini sudah ada di antrean.");

      const nextDraft = { ...target, deskripsi, variabel, rule };
      setIpasDrafts(prevIpas.map((d) => (d.id === id ? nextDraft : d)));

      try {
        const res = await apiJson("/api/sync/ipas", {
          method: "PATCH",
          body: JSON.stringify({ id, draft: nextDraft, actor_name: actor }),
        });
        recordLocalLog("ipas", `Ubah permintaan IPAS: ${deskripsi || rule.slice(0, 60)}`, res.updated_at, actor);
        return res.draft || nextDraft;
      } catch (err) {
        setIpasDrafts(prevIpas);
        throw err;
      }
    },
    [actorName, ipasDrafts, recordLocalLog]
  );

  const deleteIpasDraft = useCallback(
    async (id) => {
      const actor = normalizeActorName(actorName);
      const prevIpas = ipasDrafts;
      const target = prevIpas.find((d) => d.id === id);
      const owner = target?.created_by_name || target?.nama;
      if (target && isOwnedByOtherActor(owner, actor)) {
        toast.error(`Permintaan IPAS ini dibuat oleh ${owner} dan hanya bisa dihapus olehnya.`);
        return;
      }
      setIpasDrafts(prevIpas.filter((d) => d.id !== id));

      try {
        const res = await apiJson(`/api/sync/ipas?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          body: JSON.stringify({ id, actor_name: actor }),
        });
        recordLocalLog("ipas", "Hapus permintaan IPAS", res.updated_at, actor);
      } catch (err) {
        setIpasDrafts(prevIpas);
        toast.error(err.message || "Gagal menghapus permintaan IPAS dari database.");
      }
    },
    [actorName, ipasDrafts, recordLocalLog]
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
          updated_by_name: dec.updated_by_name,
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
          nilai_asal: d.nilai_asal,
          nilai_usulan: d.nilai_usulan,
          updated_by_name: d.updated_by_name,
          valid: val.valid,
        });
      }
    }

    return {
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
  }, [kbliDecisions, kbliByKey, konfirmasiData, konfirmasiDrafts, konfExistingKeysSet, ipasDrafts]);

  const openExportPreview = useCallback(() => {
    setPreviewData(buildExportPreview());
    setPreviewOpen(true);
  }, [buildExportPreview]);

  const ensureSourceBuffer = useCallback(
    async (kind) => {
      const expectedSha = dbStatus.sourceSyncStatus?.[kind]?.file_sha256 || "";
      const cached = fileBuffersRef.current[kind];
      if (cached?.bytes && (!expectedSha || cached?.sha256 === expectedSha)) return cached;

      const res = await fetch(`/api/sync/source/${encodeURIComponent(kind)}`, { cache: "no-store" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          errData.detail || `File sumber ${INPUT_SLOT_LABELS[kind] || kind} belum tersimpan di database.`
        );
      }
      const bytes = await res.arrayBuffer();
      const entry = {
        kind,
        name: inputMeta[kind]?.name || `${kind}.xlsx`,
        lastModified: inputMeta[kind]?.lastModified || null,
        sha256: expectedSha,
        bytes,
      };
      fileBuffersRef.current[kind] = entry;
      return entry;
    },
    [dbStatus.sourceSyncStatus, inputMeta]
  );

  const getPortalUrlForKind = useCallback((kind) => {
    if (kind === "konfirmasi") return SE2026_PORTAL_LINKS.konfirmasi;
    if (kind === "kbli") return SE2026_PORTAL_LINKS.kbli;
    if (kind === "ipas") return SE2026_PORTAL_LINKS.ipas;
    return SE2026_SOURCE_URL;
  }, []);

  const buildWorkbookForKind = useCallback(
    async ({
      kind,
      mode = "CEK",
      batch = null,
      markerItems = [],
      counts = null,
      byActor = [],
      lastDisetorBatch = null,
    }) => {
      const bufEntry = await ensureSourceBuffer(kind);
      if (kind === "kbli") {
        return exportVerifiedKbliBuffer(bufEntry.bytes, kbliData.records, kbliDecisions, {
          mode,
          batch,
          markerItems,
          counts,
          byActor,
          lastDisetorBatch,
          historyRows: kbliHistory,
        });
      }
      if (kind === "konfirmasi") {
        return exportKonfirmasiBuffer(
          bufEntry.bytes,
          konfirmasiDrafts,
          new Set(konfirmasiData.list_ub || []),
          new Set(konfirmasiData.list_umkm || []),
          { mode, batch, markerItems, counts, byActor, lastDisetorBatch }
        );
      }
      if (kind === "ipas") {
        return exportIpasBuffer(bufEntry.bytes, ipasDrafts, {
          mode,
          batch,
          markerItems,
          counts,
          byActor,
          lastDisetorBatch,
        });
      }
      throw new Error("Jenis file ekspor tidak dikenal.");
    },
    [ensureSourceBuffer, kbliData.records, kbliDecisions, kbliHistory, konfirmasiDrafts, konfirmasiData, ipasDrafts]
  );

  const triggerExport = useCallback(
    async (kind) => {
      try {
        await ensureSourceBuffer(kind);
        setExportWorkflow({
          stage: "CHOOSE_MODE",
          fileKind: kind,
          busy: false,
          duplicatePendingBatch: null,
          createdBatch: null,
          portalUrl: getPortalUrlForKind(kind),
        });
      } catch (err) {
        toast.error(err.message || "File sumber belum siap diekspor.");
      }
    },
    [ensureSourceBuffer, getPortalUrlForKind]
  );

  const runExportCheckMode = useCallback(async () => {
    const kind = exportWorkflow?.fileKind;
    if (!kind) return;
    setExportWorkflow((prev) => (prev ? { ...prev, busy: true } : prev));
    try {
      const lastDisetorBatch = findLatestDisetorBatch({ batches: exportBatches, fileKind: kind });
      const rawItems = collectCurrentExportItems({
        fileKind: kind,
        kbliRecords: kbliData.records,
        kbliDecisions,
        konfirmasiDrafts,
        ipasDrafts,
      });
      const classified = classifyBatchItems({
        fileKind: kind,
        rawItems,
        lastDisetorItemsMap: lastDisetorItemsByKind?.[kind] || {},
      });
      const res = await buildWorkbookForKind({
        kind,
        mode: "CEK",
        markerItems: classified.items,
        counts: classified.counts,
        byActor: classified.byActor,
        lastDisetorBatch,
      });
      const fileName = buildExportFileName({ fileKind: kind, mode: "CEK", date: new Date() });
      triggerBlobDownload(
        res.buffer,
        fileName,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      setExportWorkflow(null);
      toast.success(`Draft pengecekan "${fileName}" diunduh (tidak tercatat di riwayat setor).`);
    } catch (err) {
      setExportWorkflow((prev) => (prev ? { ...prev, busy: false } : prev));
      toast.error(err.message || "Gagal membuat file pengecekan.");
    }
  }, [
    exportWorkflow?.fileKind,
    exportBatches,
    kbliData.records,
    kbliDecisions,
    konfirmasiDrafts,
    ipasDrafts,
    lastDisetorItemsByKind,
    buildWorkbookForKind,
  ]);

  const runExportSetorMode = useCallback(
    async (forceDuplicate = false) => {
      const kind = exportWorkflow?.fileKind;
      if (!kind) return;
      const actor = normalizeActorName(actorName);

      if (!forceDuplicate) {
        const recent = findRecentPendingBatch({
          batches: exportBatches,
          fileKind: kind,
          nowMs: Date.now(),
          warnHours: EXPORT_DUPLICATE_WARN_HOURS,
        });
        if (recent) {
          setExportWorkflow((prev) =>
            prev ? { ...prev, stage: "DUPLICATE_WARN", duplicatePendingBatch: recent, busy: false } : prev
          );
          return;
        }
      }

      setExportWorkflow((prev) => (prev ? { ...prev, busy: true } : prev));
      try {
        const rawItems = collectCurrentExportItems({
          fileKind: kind,
          kbliRecords: kbliData.records,
          kbliDecisions,
          konfirmasiDrafts,
          ipasDrafts,
        });

        const batchRes = await apiJson("/api/sync/export-batches", {
          method: "POST",
          body: JSON.stringify({
            file_kind: kind,
            items: rawItems,
            actor_name: actor,
          }),
        });

        const batch = batchRes.batch;
        const workbookRes = await buildWorkbookForKind({
          kind,
          mode: "SETOR",
          batch,
          markerItems: batchRes.classified_items || [],
          counts: batchRes.counts || null,
          byActor: batchRes.by_actor || [],
        });

        triggerBlobDownload(
          workbookRes.buffer,
          batch.file_name,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );

        const portalUrl = getPortalUrlForKind(kind);
        if (typeof window !== "undefined") {
          window.open(portalUrl, "_blank", "noopener,noreferrer");
        }

        if (Array.isArray(batchRes.batches)) {
          setExportBatches(batchRes.batches);
        }
        setExportWorkflow({
          stage: "CONFIRM_PANEL",
          fileKind: kind,
          busy: false,
          duplicatePendingBatch: null,
          createdBatch: batch,
          portalUrl,
        });
        toast.success(
          `${EXPORT_KIND_LABELS[kind] || kind} Batch #${batch.batch_number} diunduh (${batch.row_count} baris).`
        );
      } catch (err) {
        setExportWorkflow((prev) => (prev ? { ...prev, busy: false } : prev));
        toast.error(err.message || "Gagal membuat batch setor.");
      }
    },
    [
      exportWorkflow?.fileKind,
      actorName,
      exportBatches,
      kbliData.records,
      kbliDecisions,
      konfirmasiDrafts,
      ipasDrafts,
      buildWorkbookForKind,
      getPortalUrlForKind,
    ]
  );

  const confirmExportBatchDisetor = useCallback(
    async (batchId) => {
      const actor = normalizeActorName(actorName);
      setExportWorkflow((prev) => (prev ? { ...prev, busy: true } : prev));
      try {
        const res = await apiJson("/api/sync/export-batches", {
          method: "PATCH",
          body: JSON.stringify({
            batch_id: batchId,
            action: "confirm",
            actor_name: actor,
          }),
        });
        if (Array.isArray(res.batches)) setExportBatches(res.batches);
        setExportWorkflow(null);
        await refreshFromNeon({ silent: true });
        const replacedMsg =
          res.superseded_batches?.length > 0
            ? ` (Batch ${res.superseded_batches.map((n) => `#${n}`).join(", ")} otomatis menjadi Digantikan)`
            : "";
        toast.success(`Batch #${res.batch?.batch_number || ""} dikonfirmasi Disetor${replacedMsg}.`);
        return res;
      } catch (err) {
        setExportWorkflow((prev) => (prev ? { ...prev, busy: false } : prev));
        toast.error(err.message || "Gagal mengonfirmasi status setor.");
        throw err;
      }
    },
    [actorName, refreshFromNeon]
  );

  const cancelExportBatch = useCallback(
    async (batchId) => {
      const actor = normalizeActorName(actorName);
      try {
        const res = await apiJson("/api/sync/export-batches", {
          method: "PATCH",
          body: JSON.stringify({
            batch_id: batchId,
            action: "cancel",
            actor_name: actor,
          }),
        });
        if (Array.isArray(res.batches)) setExportBatches(res.batches);
        await refreshFromNeon({ silent: true });
        toast.success(`Batch #${res.batch?.batch_number || ""} dibatalkan.`);
        return res;
      } catch (err) {
        toast.error(err.message || "Gagal membatalkan batch.");
        throw err;
      }
    },
    [actorName, refreshFromNeon]
  );

  const returnExportToChooseMode = useCallback(() => {
    setExportWorkflow((prev) =>
      prev ? { ...prev, stage: "CHOOSE_MODE", duplicatePendingBatch: null, busy: false } : prev
    );
  }, []);

  const deferExportBatchPanel = useCallback(() => {
    const batchNo = exportWorkflow?.createdBatch?.batch_number;
    setExportWorkflow(null);
    if (batchNo) {
      toast.info(`Batch #${batchNo} tetap berstatus Menunggu disetor. Konfirmasi nanti lewat tabel Riwayat.`);
    }
  }, [exportWorkflow?.createdBatch?.batch_number]);

  const appendMicrodataFile = useCallback(
    async (file) => {
      if (!file) return 0;
      const actor = normalizeActorName(actorName);
      try {
        const buf = await file.arrayBuffer();
        const parsed = await parseEkstrimWorkbook(buf);
        const recs = (parsed.records || []).map((r) => ({ ...r, from_ipas: true, source_file: file.name }));
        if (recs.length === 0) {
          toast.error(`Tidak ditemukan baris usaha Satker 3206 pada ${file.name}.`);
          return 0;
        }
        let sha256 = "";
        if (typeof crypto !== "undefined" && crypto.subtle) {
          const hashBuf = await crypto.subtle.digest("SHA-256", buf);
          sha256 = Array.from(new Uint8Array(hashBuf))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        }

        const saved = await apiJson("/api/sync/ipas-results", {
          method: "POST",
          body: JSON.stringify({
            file_name: file.name,
            sha256,
            records: recs,
            actor_name: actor,
          }),
        });
        setIpasResultFiles(saved.ipas_result_files || []);
        recordLocalLog(
          "ipas_result",
          `Upload Hasil IPAS: ${file.name} (${saved.row_count || recs.length} usaha)`,
          saved.uploaded_at,
          actor
        );
        toast.success(`${saved.row_count || recs.length} usaha dari ${file.name} disimpan ke database tim.`);
        return saved.row_count || recs.length;
      } catch (err) {
        toast.error(err.message || "Gagal menyimpan file Hasil IPAS ke database.");
        return 0;
      }
    },
    [actorName, recordLocalLog]
  );

  const executeDeleteIpasResultFile = useCallback(
    async (id) => {
      if (!id) return;
      const actor = normalizeActorName(actorName);
      try {
        const res = await apiJson(`/api/sync/ipas-results?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          body: JSON.stringify({ id, actor_name: actor }),
        });
        setIpasResultFiles(res.ipas_result_files || []);
        toast.success("File Hasil IPAS dihapus dari database.");
      } catch (err) {
        toast.error(err.message || "Gagal menghapus file Hasil IPAS.");
      }
    },
    [actorName]
  );

  const deleteIpasResultFile = useCallback(
    async (id, { bypassConfirm = false } = {}) => {
      if (!id) return;
      const actor = normalizeActorName(actorName);
      const target = ipasResultFiles.find((f) => f.id === id);
      if (target && isOwnedByOtherActor(target.uploaded_by_name, actor)) {
        toast.error(`File Hasil IPAS ini diunggah oleh ${target.uploaded_by_name} dan hanya bisa dihapus olehnya.`);
        return;
      }
      if (!bypassConfirm) {
        setPendingFileAction({
          type: "delete_ipas_result",
          id,
          fileName: target?.file_name || id,
          rowCount: target?.row_count || 0,
        });
        return;
      }
      await executeDeleteIpasResultFile(id);
    },
    [actorName, executeDeleteIpasResultFile, ipasResultFiles]
  );

  const downloadBackupSnapshot = useCallback(
    async ({ prefix = "SE2026_Snapshot_Cadangan", recordLog = true, silent = false } = {}) => {
      const actor = normalizeActorName(actorName);
      setBackupBusy(true);
      try {
        const res = await fetch("/api/sync/backup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor_name: actor, prefix, record_log: recordLog }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || `Gagal mengunduh cadangan (${res.status}).`);
        }
        const gzBytes = await res.arrayBuffer();
        const backupAt = res.headers.get("X-Backup-Created-At") || new Date().toISOString();
        const filename =
          res.headers.get("X-Backup-Filename") || buildBackupFileName(backupAt, { gzip: true, prefix });
        triggerBlobDownload(new Blob([gzBytes], { type: "application/gzip" }), filename);

        if (recordLog) {
          setDbStatus((prev) => ({
            ...prev,
            lastBackupSync: {
              created_at: backupAt,
              actor_name: actor,
              summary: "Unduh Cadangan Snapshot JSON",
            },
          }));
          recordLocalLog("backup_snapshot", "Unduh Cadangan Snapshot JSON", backupAt, actor);
        }
        if (!silent) {
          const sizeMb = (gzBytes.byteLength / (1024 * 1024)).toFixed(2);
          toast.success(`Cadangan Snapshot (.json.gz, ${sizeMb} MB) diunduh (${filename}). Simpan aman & rahasia.`);
        }
        return { filename, created_at: backupAt, byteLength: gzBytes.byteLength };
      } catch (err) {
        if (!silent) toast.error(err?.message || "Gagal membuat cadangan snapshot JSON.");
        return null;
      } finally {
        setBackupBusy(false);
      }
    },
    [actorName, recordLocalLog]
  );

  const executeRestoreBackup = useCallback(
    async (snapshot) => {
      const actor = normalizeActorName(actorName);
      setBackupBusy(true);
      try {
        // Pengaman 3(a): wajib simpan cadangan kondisi sekarang sebelum menimpa database
        const preBackup = await downloadBackupSnapshot({
          prefix: "SE2026_Cadangan_PraPulih",
          recordLog: true,
          silent: true,
        });
        if (!preBackup) {
          throw new Error("Pemulihan dibatalkan: gagal mengunduh cadangan kondisi sekarang sebagai pengaman.");
        }

        const compactPayload = stripRedundantParsedJsonForUpload(snapshot);
        const bodyJson = JSON.stringify({ actor_name: actor, snapshot: compactPayload });
        const { bytes, isGzip } = await gzipCompressJsonString(bodyJson);
        if (bytes.byteLength > VERCEL_SAFE_UPLOAD_LIMIT_BYTES) {
          throw new Error(
            `Ukuran unggah terkompresi (${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB) melebihi batas payload web 4,5 MB Vercel. Jalankan pemulihan melalui CLI: node scripts/pulihkan-cadangan.mjs`
          );
        }

        const res = await fetch("/api/sync/restore", {
          method: "POST",
          headers: {
            "Content-Type": isGzip ? "application/gzip" : "application/json",
            ...(isGzip ? { "Content-Encoding": "gzip" } : {}),
            "X-Actor-Name": encodeURIComponent(actor),
          },
          body: bytes,
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(result.detail || `Gagal memulihkan database (${res.status}).`);
        }

        await refreshFromNeon({ silent: true });
        toast.success(`Database berhasil dipulihkan. Cadangan kondisi sebelumnya tersimpan: ${preBackup.filename}`);
        return result;
      } catch (err) {
        toast.error(err?.message || "Gagal memulihkan database dari cadangan.");
        return null;
      } finally {
        setBackupBusy(false);
      }
    },
    [actorName, downloadBackupSnapshot, refreshFromNeon]
  );

  const restoreBackupFromFile = useCallback(
    async (file) => {
      if (!file) return;
      try {
        const text = await readBackupTextFromFile(file);
        const parsed = JSON.parse(text);
        const valid = validateBackupSnapshot(parsed);

        const compactPayload = stripRedundantParsedJsonForUpload(valid);
        const compactJson = JSON.stringify({ actor_name: normalizeActorName(actorName), snapshot: compactPayload });
        const { bytes } = await gzipCompressJsonString(compactJson);
        const estimatedUploadBytes = bytes.byteLength;
        const overVercelLimit = estimatedUploadBytes > VERCEL_SAFE_UPLOAD_LIMIT_BYTES;

        // Ambil jumlah baris terkini agar perbandingan Sekarang vs Cadangan akurat
        const liveState = await apiJson("/api/sync/state", { method: "GET" }).catch(() => null);
        const currentCounts = liveState?.table_counts || dbStatus.tableCounts || {};

        setPendingFileAction({
          type: "restore_backup",
          fileName: file.name,
          createdAt: valid.created_at,
          createdByName: valid.created_by_name,
          counts: valid.counts,
          currentCounts,
          estimatedUploadBytes,
          overVercelLimit,
          snapshot: valid,
        });
      } catch (err) {
        toast.error(err?.message || "File cadangan JSON tidak valid atau rusak.");
      }
    },
    [actorName, dbStatus.tableCounts]
  );

  const confirmPendingFileAction = useCallback(async () => {
    if (!pendingFileAction || pendingFileBusy) return;
    setPendingFileBusy(true);
    try {
      if (pendingFileAction.type === "replace_slots") {
        await executeSlotUpload(
          pendingFileAction.items.map(({ kind, file }) => ({ kind, file })),
          Boolean(pendingFileAction.isSingle)
        );
      } else if (pendingFileAction.type === "delete_ipas_result") {
        await executeDeleteIpasResultFile(pendingFileAction.id);
      } else if (pendingFileAction.type === "restore_backup") {
        await executeRestoreBackup(pendingFileAction.snapshot);
      }
      setPendingFileAction(null);
    } finally {
      setPendingFileBusy(false);
    }
  }, [executeDeleteIpasResultFile, executeRestoreBackup, executeSlotUpload, pendingFileAction, pendingFileBusy]);

  const cancelPendingFileAction = useCallback(() => {
    if (pendingFileBusy) return;
    setPendingFileAction(null);
  }, [pendingFileBusy]);

  const logout = useCallback(async () => {
    actorPromptDismissedRef.current = false;
    setActorModalOpenState(false);
    setActorName("");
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
    const pendingKonfDrafts = konfirmasiDrafts.filter((d) => !d?.settled_in_excel);
    const draftAids = new Set(pendingKonfDrafts.map((d) => d.id_assignment).filter(Boolean));
    const draftOwnersBySourceKey = new Map();
    const draftOwnersByAid = new Map();
    for (const d of konfirmasiDrafts) {
      const owner = d?.updated_by_name;
      if (!owner) continue;
      if (d.source_key) {
        if (!draftOwnersBySourceKey.has(d.source_key)) draftOwnersBySourceKey.set(d.source_key, new Set());
        draftOwnersBySourceKey.get(d.source_key).add(owner);
      }
      if (d.id_assignment) {
        if (!draftOwnersByAid.has(d.id_assignment)) draftOwnersByAid.set(d.id_assignment, new Set());
        draftOwnersByAid.get(d.id_assignment).add(owner);
      }
    }

    const enrichedKonfDrafts = konfirmasiDrafts.map((d) => ({
      ...d,
      validation: validateKonfirmasiDraft(
        d,
        new Set(konfirmasiData.list_ub || []),
        new Set(konfirmasiData.list_umkm || []),
        konfExistingKeysSet
      ),
    }));

    const activeKbliReviewed = countActiveKbliReviewed(kRecs, kbliDecisions);
    const kbliPendingExportCount = kRecs.reduce((acc, r) => {
      const dec = kbliDecisions[r.row_key];
      return acc + (dec && !dec.settled_in_excel ? 1 : 0);
    }, 0);

    return {
      satker: SATKER_CODE,
      satker_name: SATKER_NAME,
      last_saved_at: lastSavedAt,
      raw_actor_name: actorName,
      actor_name: normalizeActorName(actorName),
      team_actors: teamActors,
      db_status: dbStatus,
      inputs: inputMeta,
      kbli: {
        ...(kbliData.summary || {}),
        reviewed_in_session: activeKbliReviewed,
        pending_export_count: kbliPendingExportCount,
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
        drafts_count: pendingKonfDrafts.length,
        sheets: PJK_SHEETS,
      },
      constants: {
        remark_codes: REMARK_CODES,
        std_vars: STD_VARS,
        list_ub: konfirmasiData.list_ub || [],
        list_umkm: konfirmasiData.list_umkm || [],
        vars_ub: ipasData.vars_ub || [],
        vars_umkm: ipasData.vars_umkm || [],
        pjk_sheets: PJK_SHEETS,
      },
      datasets: {
        kbliRecords: kRecs.map((r) => ({ ...r, decision: kbliDecisions[r.row_key] || null })),
        kbliDecisions,
        ntbItems: (ntbData.items || []).map((it) => ({
          ...it,
          ipas_rule: buildDefaultIpasRule({
            kbli: it.kbli,
            kat: it.kategori,
            nUsaha: it.n_usaha,
            ntb: it.ntb,
            beli: it.biaya_pembelian,
            flags: it.flags || [],
          }),
        })),
        ekstrimRecords: eRecs.map((r) => {
          const owners = Array.from(
            new Set([
              ...(draftOwnersBySourceKey.get(r.row_key) || []),
              ...(r.assignment_id ? draftOwnersByAid.get(r.assignment_id) || [] : []),
            ])
          );
          const lockedBy = owners.find((o) => isOwnedByOtherActor(o, actorName)) || "";
          const freshAudit = auditBusinessMetrics(r);
          const isUb = String(r.ub_umkm || "UMKM").toUpperCase() === "UB";
          const freshSuggestion = isUb ? null : simulateHealthyFix(r);
          return {
            ...r,
            audit: freshAudit,
            suggestion: freshSuggestion,
            already_in_konfirmasi_excel: existingKonfAids.has(r.assignment_id),
            in_konfirmasi_drafts: draftAids.has(r.assignment_id),
            draft_owners: owners,
            locked_by_name: lockedBy,
          };
        }),
        konfirmasiDrafts: enrichedKonfDrafts,
        konfirmasiExistingBySheet: existingKonfBySheet,
        ipasExisting: ipasData.existing || [],
        ipasDrafts,
        ipasResultFiles,
        exportBatches,
        lastDisetorItemsByKind,
        kbliHistory,
        dashboardTables,
      },
    };
  }, [
    kbliData,
    ntbData,
    ekstrimData,
    extraMicrodataRecords,
    ipasResultFiles,
    exportBatches,
    lastDisetorItemsByKind,
    kbliHistory,
    konfirmasiData,
    ipasData,
    dashboardTables,
    kbliDecisions,
    konfirmasiDrafts,
    ipasDrafts,
    konfExistingKeysSet,
    lastSavedAt,
    actorName,
    teamActors,
    dbStatus,
    inputMeta,
  ]);

  return (
    <SessionContext.Provider
      value={{
        summary,
        loading,
        actorName,
        teamActors,
        actorModalOpen,
        setActorModalOpen,
        selectTeamActor,
        addTeamActor,
        renameTeamActor,
        removeTeamActor,
        refreshFromNeon,
        previewOpen,
        setPreviewOpen,
        previewData,
        openExportPreview,
        triggerExport,
        exportWorkflow,
        runExportCheckMode,
        runExportSetorMode,
        confirmExportBatchDisetor,
        cancelExportBatch,
        returnExportToChooseMode,
        deferExportBatchPanel,
        guideOpen,
        setGuideOpen,
        loadSingleSlotFile,
        loadMultipleFilesAuto,
        appendMicrodataFile,
        deleteIpasResultFile,
        pendingFileAction,
        pendingFileBusy,
        confirmPendingFileAction,
        cancelPendingFileAction,
        downloadBackupSnapshot,
        restoreBackupFromFile,
        backupBusy,
        saveKbliDecision,
        deleteKbliDecision,
        deleteKbliDecisionsBatch,
        applySelectedKbliDecisions,
        bulkDeleteKbliDecisions,
        batchApproveKbli,
        runEkstrimSimulation: simulateHealthyFix,
        auditEkstrimMetrics: auditBusinessMetrics,
        upsertKonfirmasiDraft,
        upsertKonfirmasiDraftsBatch,
        deleteKonfirmasiDraft,
        addIpasDraft,
        addIpasDraftsBatch,
        updateIpasDraft,
        deleteIpasDraft,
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
