/** Pure helpers for export batch numbering, snapshots, BARU/LAMA/REVISI classification, and duplicate warnings. */

import { EXPORT_DUPLICATE_WARN_HOURS, SATKER_CODE } from "./engines/constants.js";
import { cleanActorName, DEFAULT_ACTOR_NAME, isSameActor } from "./syncState.js";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Browser- and Node-safe deterministic SHA-256 hex digest for row content fingerprinting. */
export function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input ?? ""));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h)
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

export const VALID_EXPORT_KINDS = new Set(["konfirmasi", "kbli", "ipas"]);

export function formatBatchNumberLabel(batchNumber) {
  const n = Number(batchNumber || 0);
  return `#${n}`;
}

export function formatBatchDateStamp(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

export function buildExportFileName({ fileKind, mode = "SETOR", batchNumber = 1, date = new Date() }) {
  const datePart = formatBatchDateStamp(date);
  const baseMap = {
    konfirmasi: `${SATKER_CODE}_Konfirmasi_Data`,
    kbli: `${SATKER_CODE}_KBLI_Terverifikasi`,
    ipas: `Permintaan_Eksplorasi_data_IPAS_${SATKER_CODE}`,
  };
  const base = baseMap[fileKind] || `${SATKER_CODE}_Export`;
  if (mode === "CEK") {
    return `${base}_${datePart}_CEK.xlsx`;
  }
  const bStr = String(Number(batchNumber || 1)).padStart(2, "0");
  return `${base}_Batch-${bStr}_${datePart}.xlsx`;
}

export function buildKonfirmasiStableKey(item = {}) {
  if (item.source === "kbli" && item.source_key) {
    return `kbli:${String(item.source_key).trim()}`;
  }
  const aid = String(item.id_assignment || "").trim();
  const idx = String(item.index_1 || "").trim();
  const varName = String(item.variabel || "").trim();
  if (aid && varName) {
    return `row:${aid}|${idx}|${varName.toLowerCase()}`;
  }
  return String(item.item_key || item.id || "").trim();
}

export function canonicalizeBatchItem(fileKind, item) {
  if (fileKind === "kbli") {
    return {
      item_key: String(item.item_key || item.row_key || "").trim(),
      id_assignment: String(item.id_assignment || item.assignment_id || "").trim(),
      index_1: String(item.index_1 || item.index1 || "").trim(),
      label: String(item.nama_usaha || item.label || "").trim(),
      actor_name: cleanActorName(item.actor_name || item.updated_by_name) || DEFAULT_ACTOR_NAME,
      payload: {
        status_verifikasi: String(item.status_verifikasi || "").trim(),
        kategori_final: String(item.kategori_final || "").trim(),
        kbli_final: String(item.kbli_final || "").trim(),
        remark_code: String(item.remark_code || "").trim(),
        alasan: String(item.alasan || "").trim(),
        target_sheet: String(item.target_sheet || "").trim(),
      },
    };
  }
  if (fileKind === "konfirmasi") {
    const stableKey =
      item.item_key && !String(item.item_key).startsWith("kbli_") && !String(item.item_key).startsWith("manual_")
        ? String(item.item_key).trim()
        : buildKonfirmasiStableKey(item);
    return {
      item_key: stableKey,
      id_assignment: String(item.id_assignment || "").trim(),
      index_1: String(item.index_1 || "").trim(),
      label: `${String(item.nama_usaha || "").trim()} — ${String(item.variabel || "").trim()}`.trim(),
      actor_name: cleanActorName(item.actor_name || item.updated_by_name) || DEFAULT_ACTOR_NAME,
      payload: {
        id_assignment: String(item.id_assignment || "").trim(),
        index_1: String(item.index_1 || "").trim(),
        nama_usaha: String(item.nama_usaha || "").trim(),
        ub_umkm: String(item.ub_umkm || "UMKM").trim().toUpperCase(),
        variabel: String(item.variabel || "").trim(),
        deskripsi: String(item.deskripsi || "").trim(),
        nilai_usulan: item.nilai_usulan ?? "",
        target_sheet: String(item.target_sheet || "").trim(),
        keterangan: String(item.keterangan || "").trim(),
      },
    };
  }
  return {
    item_key: String(item.item_key || item.id || "").trim(),
    id_assignment: "",
    index_1: "",
    label: String(item.deskripsi || item.rule || "").trim().slice(0, 140),
    actor_name: cleanActorName(item.actor_name || item.created_by_name || item.nama) || DEFAULT_ACTOR_NAME,
    payload: {
      satker: String(item.satker || SATKER_CODE).trim(),
      deskripsi: String(item.deskripsi || "").trim(),
      variabel: String(item.variabel || "semua variabel").trim(),
      rule: String(item.rule || "").trim(),
    },
  };
}

export function buildBatchItemsSnapshot(fileKind, rawItems = []) {
  const out = [];
  const seen = new Set();
  for (const raw of rawItems || []) {
    const c = canonicalizeBatchItem(fileKind, raw);
    if (!c.item_key || seen.has(c.item_key)) continue;
    seen.add(c.item_key);
    const contentHash = sha256Hex(JSON.stringify(c.payload));
    out.push({
      ...c,
      content_hash: contentHash,
      snapshot_json: {
        id_assignment: c.id_assignment,
        index_1: c.index_1,
        label: c.label,
        ...c.payload,
      },
    });
  }
  return out;
}

/** Classifies active items into BARU / LAMA / REVISI against the latest DISETOR batch snapshot. */
export function classifyBatchItems({ fileKind, rawItems = [], lastDisetorItemsMap = new Map() }) {
  const snapshots = buildBatchItemsSnapshot(fileKind, rawItems);
  const counts = { BARU: 0, LAMA: 0, REVISI: 0 };
  const byActor = {};

  const items = snapshots.map((snap) => {
    const prev = lastDisetorItemsMap instanceof Map
      ? lastDisetorItemsMap.get(snap.item_key)
      : lastDisetorItemsMap?.[snap.item_key];
    let markerStatus = "BARU";
    if (prev) {
      const prevHash = typeof prev === "string" ? prev : prev.content_hash;
      markerStatus = prevHash === snap.content_hash ? "LAMA" : "REVISI";
    }
    counts[markerStatus] += 1;

    const actor = snap.actor_name || DEFAULT_ACTOR_NAME;
    if (!byActor[actor]) {
      byActor[actor] = { actor_name: actor, BARU: 0, LAMA: 0, REVISI: 0, total: 0 };
    }
    byActor[actor][markerStatus] += 1;
    byActor[actor].total += 1;

    return {
      ...snap,
      marker_status: markerStatus,
    };
  });

  return {
    items,
    counts,
    total: items.length,
    byActor: Object.values(byActor).sort((a, b) => b.total - a.total || a.actor_name.localeCompare(b.actor_name)),
  };
}

/** Finds any MENUNGGU_DISETOR batch of the same kind younger than warnHours (returns null if >= warnHours). */
export function findRecentPendingBatch({
  batches = [],
  fileKind,
  nowMs = Date.now(),
  warnHours = EXPORT_DUPLICATE_WARN_HOURS,
}) {
  const limitMs = Math.max(0, Number(warnHours || EXPORT_DUPLICATE_WARN_HOURS)) * 3600 * 1000;
  const matches = (batches || [])
    .filter((b) => b && b.file_kind === fileKind && b.status === "MENUNGGU_DISETOR")
    .filter((b) => {
      const dlMs = Date.parse(b.downloaded_at || "");
      return Number.isFinite(dlMs) && nowMs - dlMs < limitMs;
    })
    .sort((a, b) => Number(b.batch_number || 0) - Number(a.batch_number || 0));
  return matches[0] || null;
}

/** Finds a newer MENUNGGU_DISETOR batch of the same kind when confirming an older pending batch. */
export function findNewerPendingBatch({ batches = [], targetBatch }) {
  if (!targetBatch) return null;
  const targetNo = Number(targetBatch.batch_number || 0);
  const newer = (batches || [])
    .filter(
      (b) =>
        b &&
        b.file_kind === targetBatch.file_kind &&
        b.status === "MENUNGGU_DISETOR" &&
        b.id !== targetBatch.id &&
        Number(b.batch_number || 0) > targetNo
    )
    .sort((a, b) => Number(b.batch_number || 0) - Number(a.batch_number || 0));
  return newer[0] || null;
}

/** Strict ownership check: ONLY the original downloader can confirm or cancel a pending batch. */
export function canActorManageBatch(batch, actorName) {
  if (!batch || batch.status !== "MENUNGGU_DISETOR") return false;
  return isSameActor(batch.downloaded_by_name, actorName);
}

/** Finds the latest DISETOR batch for a given file kind (highest batch_number). */
export function findLatestDisetorBatch({ batches = [], fileKind }) {
  return (
    (batches || [])
      .filter((b) => b && b.file_kind === fileKind && b.status === "DISETOR")
      .sort((a, b) => Number(b.batch_number || 0) - Number(a.batch_number || 0))[0] || null
  );
}

/** Resolves read-only BARU/LAMA/REVISI classification options for CEK exports without creating batches. */
export function resolveCheckMarkerOptions({ fileKind, rawItems = [], options = {} }) {
  if (Array.isArray(options.markerItems)) {
    return {
      markerItems: options.markerItems,
      counts: options.counts || null,
      byActor: options.byActor || [],
      lastDisetorBatch: options.lastDisetorBatch || null,
    };
  }
  const classified = classifyBatchItems({
    fileKind,
    rawItems,
    lastDisetorItemsMap: options.lastDisetorItemsMap || new Map(),
  });
  return {
    markerItems: classified.items,
    counts: classified.counts,
    byActor: classified.byActor,
    lastDisetorBatch: options.lastDisetorBatch || null,
  };
}

/** Builds active exportable item inputs from current workspace state so client & server stay consistent. */
export function collectCurrentExportItems({ fileKind, kbliRecords = [], kbliDecisions = {}, konfirmasiDrafts = [], ipasDrafts = [] }) {
  if (fileKind === "kbli") {
    const out = [];
    for (const rec of kbliRecords || []) {
      const dec = kbliDecisions?.[rec.row_key];
      if (!dec || dec.settled_in_excel) continue;
      out.push({
        item_key: rec.row_key,
        id_assignment: rec.assignment_id,
        index_1: rec.index1,
        nama_usaha: rec.nama_usaha,
        status_verifikasi: dec.status_verifikasi || "Sudah Verifikasi",
        kategori_final: dec.kategori_final || rec.kategori_asal,
        kbli_final: dec.kbli_final || rec.kbli_asal,
        remark_code: dec.remark_code || "#DC_01",
        alasan: dec.alasan || "",
        target_sheet: dec.target_sheet || rec.suggested_pjk_sheet || "",
        updated_by_name: dec.updated_by_name || DEFAULT_ACTOR_NAME,
      });
    }
    return out;
  }
  if (fileKind === "konfirmasi") {
    return (konfirmasiDrafts || [])
      .filter((d) => !d?.settled_in_excel)
      .map((d) => ({
      item_key: buildKonfirmasiStableKey(d),
      source: d.source,
      source_key: d.source_key,
      id_assignment: d.id_assignment,
      index_1: d.index_1,
      nama_usaha: d.nama_usaha,
      ub_umkm: d.ub_umkm,
      variabel: d.variabel,
      deskripsi: d.deskripsi,
      nilai_usulan: d.nilai_usulan,
      target_sheet: d.validation?.target_sheet || d.target_sheet || "",
      keterangan: d.keterangan || "",
      updated_by_name: d.updated_by_name || DEFAULT_ACTOR_NAME,
    }));
  }
  if (fileKind === "ipas") {
    return (ipasDrafts || []).map((d) => ({
      item_key: d.id,
      satker: d.satker || SATKER_CODE,
      deskripsi: d.deskripsi,
      variabel: d.variabel,
      rule: d.rule,
      created_by_name: d.created_by_name || d.nama || DEFAULT_ACTOR_NAME,
    }));
  }
  return [];
}
