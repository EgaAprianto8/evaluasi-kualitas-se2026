/** Portable JSON snapshot serializer & validator for SE2026 Satker 3206 database backup & recovery. */

import { SATKER_CODE } from "./engines/constants.js";

export const BACKUP_FORMAT = "se2026-3206-backup";
export const BACKUP_VERSION = 1;
export const VERCEL_SAFE_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024; // Safety margin below Vercel 4.5 MB Serverless payload limit

export const BACKUP_TABLE_LABELS = {
  kbli_decisions: "Keputusan KBLI",
  konfirmasi_drafts: "Draf Konfirmasi",
  ipas_drafts: "Draf Permintaan IPAS",
  source_files: "File Sumber (.xlsx)",
  source_sync_status: "Status File Sumber",
  export_batches: "Riwayat Batch Setor",
  export_batch_items: "Item Batch Setor",
  team_actors: "Pemegang Akun Tim",
  ekstrim_decisions: "Keputusan Data Ekstrim",
  ipas_result_files: "File Hasil IPAS",
  kbli_decision_history: "Histori KBLI",
  sync_logs: "Log Aktivitas Tim",
};

export const BACKUP_TABLE_NAMES = [
  "team_actors",
  "source_sync_status",
  "source_files",
  "kbli_decisions",
  "ekstrim_decisions",
  "konfirmasi_drafts",
  "ipas_drafts",
  "ipas_result_files",
  "kbli_decision_history",
  "export_batches",
  "export_batch_items",
  "sync_logs",
];

function toIsoStringOrNull(val) {
  if (!val) return null;
  if (typeof val === "string") return val;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function encodeBinaryToBase64(val) {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (Buffer.isBuffer(val)) return val.toString("base64");
  if (val instanceof Uint8Array) return Buffer.from(val).toString("base64");
  if (val instanceof ArrayBuffer) return Buffer.from(new Uint8Array(val)).toString("base64");
  if (val?.type === "Buffer" && Array.isArray(val.data)) {
    return Buffer.from(val.data).toString("base64");
  }
  return "";
}

export function decodeBackupSourceFileBytes(row) {
  if (!row || typeof row !== "object") {
    throw new Error("Baris source_files pada snapshot tidak valid.");
  }
  const b64 = row.file_bytes_b64;
  if (typeof b64 === "string" && b64.length > 0) {
    return Buffer.from(b64, "base64");
  }
  if (row.file_bytes) {
    const encoded = encodeBinaryToBase64(row.file_bytes);
    if (encoded) return Buffer.from(encoded, "base64");
  }
  throw new Error(`File sumber "${row.slot_key || row.file_name || "?"}" tidak memiliki data biner (file_bytes_b64).`);
}

function normalizeSnapshotRow(tableName, row) {
  const r = { ...row };
  for (const key of [
    "created_at",
    "updated_at",
    "synced_at",
    "last_active_at",
    "uploaded_at",
    "downloaded_at",
    "confirmed_at",
    "changed_at",
    "file_last_modified",
  ]) {
    if (key in r) {
      r[key] = toIsoStringOrNull(r[key]);
    }
  }
  if (tableName === "source_files") {
    const b64 = r.file_bytes_b64 || encodeBinaryToBase64(r.file_bytes);
    delete r.file_bytes;
    r.file_bytes_b64 = b64;
  }
  return r;
}

export function summarizeBackupCounts(tables = {}) {
  const counts = {};
  for (const tbl of BACKUP_TABLE_NAMES) {
    counts[tbl] = Array.isArray(tables?.[tbl]) ? tables[tbl].length : 0;
  }
  return counts;
}

export function buildBackupSnapshotPayload({
  satker = SATKER_CODE,
  actorName = `Tim ${SATKER_CODE}`,
  createdAt = new Date().toISOString(),
  tables = {},
} = {}) {
  const normalizedTables = {};
  for (const tbl of BACKUP_TABLE_NAMES) {
    const rows = Array.isArray(tables?.[tbl]) ? tables[tbl] : [];
    normalizedTables[tbl] = rows.map((row) => normalizeSnapshotRow(tbl, row));
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    satker: String(satker || SATKER_CODE),
    created_at: toIsoStringOrNull(createdAt) || new Date().toISOString(),
    created_by_name: String(actorName || `Tim ${SATKER_CODE}`),
    counts: summarizeBackupCounts(normalizedTables),
    tables: normalizedTables,
  };
}

export function validateBackupSnapshot(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("File cadangan harus berupa objek JSON yang valid.");
  }
  if (payload.format !== BACKUP_FORMAT) {
    throw new Error(`Format cadangan tidak dikenali ("${payload.format || "-"}"). Gunakan snapshot resmi SE2026.`);
  }
  if (Number(payload.version) !== BACKUP_VERSION) {
    throw new Error(`Versi cadangan (${payload.version}) tidak didukung.`);
  }
  if (String(payload.satker || "") !== SATKER_CODE) {
    throw new Error(`Cadangan ini milik satker "${payload.satker || "-"}", bukan "${SATKER_CODE}".`);
  }
  if (!payload.tables || typeof payload.tables !== "object" || Array.isArray(payload.tables)) {
    throw new Error("Struktur tables pada file cadangan tidak ditemukan.");
  }
  const requiredTables = [
    "kbli_decisions",
    "konfirmasi_drafts",
    "ipas_drafts",
    "source_files",
    "export_batches",
    "export_batch_items",
    "team_actors",
  ];
  for (const tbl of requiredTables) {
    if (!Array.isArray(payload.tables[tbl])) {
      throw new Error(`Tabel wajib "${tbl}" hilang atau bukan array dalam file cadangan.`);
    }
  }
  const batchIds = new Set(payload.tables.export_batches.map((b) => String(b?.id || "")));
  for (const sf of payload.tables.source_files) {
    if (!sf?.slot_key || !sf?.file_name) {
      throw new Error("Entri source_files dalam cadangan tidak lengkap (slot_key/file_name kosong).");
    }
    decodeBackupSourceFileBytes(sf);
  }
  for (const item of payload.tables.export_batch_items) {
    if (!batchIds.has(String(item?.batch_id || ""))) {
      throw new Error(`Item batch "${item?.id || "?"}" merujuk batch "${item?.batch_id || "?"}" yang tidak ada.`);
    }
  }
  return payload;
}

/** Strips redundant parsed_json from large source_files rows so HTTP upload stays under Vercel 4.5 MB limit (rebuilt server-side from file_bytes). */
export function stripRedundantParsedJsonForUpload(snapshot) {
  const valid = validateBackupSnapshot(snapshot);
  return {
    ...valid,
    tables: {
      ...valid.tables,
      source_files: (valid.tables.source_files || []).map((sf) => {
        const clone = { ...sf };
        delete clone.parsed_json;
        return clone;
      }),
    },
  };
}

export function buildBackupFileName(createdAt = new Date(), { gzip = true, prefix = "SE2026_Snapshot_Cadangan" } = {}) {
  const d = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${wib.getUTCFullYear()}${pad(wib.getUTCMonth() + 1)}${pad(wib.getUTCDate())}-${pad(wib.getUTCHours())}${pad(wib.getUTCMinutes())}${pad(wib.getUTCSeconds())}`;
  const ext = gzip ? "json.gz" : "json";
  return `${SATKER_CODE}_${prefix}_${stamp}.${ext}`;
}
