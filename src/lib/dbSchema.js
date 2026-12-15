/** Idempotent Lakebase Postgres DDL runner using direct (unpooled) Neon connection. */

import { createDirectClient } from "./db.js";

const SCHEMA_PROMISE_KEY = "__se2026DbSchemaPromise";

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS source_sync_status (
    slot_key TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    file_name TEXT NOT NULL,
    file_last_modified TIMESTAMPTZ,
    file_sha256 TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL DEFAULT 0,
    row_count INTEGER NOT NULL DEFAULT 0,
    delta_summary TEXT NOT NULL DEFAULT '',
    synced_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS source_files (
    slot_key TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    file_name TEXT NOT NULL,
    file_last_modified TIMESTAMPTZ,
    file_bytes BYTEA NOT NULL,
    parsed_json JSONB NOT NULL,
    synced_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS kbli_decisions (
    row_key TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    assignment_id TEXT NOT NULL DEFAULT '',
    index1 TEXT NOT NULL DEFAULT '',
    status_verifikasi TEXT NOT NULL,
    kategori_final TEXT NOT NULL,
    kbli_final TEXT NOT NULL,
    remark_code TEXT NOT NULL DEFAULT '#DC_01',
    alasan TEXT NOT NULL DEFAULT '',
    sync_konfirmasi BOOLEAN NOT NULL DEFAULT TRUE,
    target_sheet TEXT NOT NULL DEFAULT '',
    settled_in_excel BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS ekstrim_decisions (
    row_key TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS konfirmasi_drafts (
    id TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    source TEXT NOT NULL DEFAULT 'manual',
    source_key TEXT NOT NULL DEFAULT '',
    target_sheet TEXT NOT NULL DEFAULT '',
    kab_kota TEXT NOT NULL DEFAULT '',
    kecamatan TEXT NOT NULL DEFAULT '',
    desa TEXT NOT NULL DEFAULT '',
    sls TEXT NOT NULL DEFAULT '',
    sub_sls TEXT NOT NULL DEFAULT '',
    id_assignment TEXT NOT NULL DEFAULT '',
    index_1 TEXT NOT NULL DEFAULT '',
    code_identity TEXT NOT NULL DEFAULT '',
    nama_usaha TEXT NOT NULL DEFAULT '',
    ub_umkm TEXT NOT NULL DEFAULT 'UMKM',
    variabel TEXT NOT NULL DEFAULT '',
    deskripsi TEXT NOT NULL DEFAULT '',
    nilai_usulan JSONB NOT NULL DEFAULT '""'::jsonb,
    tindak_lanjut TEXT NOT NULL DEFAULT 'Belum',
    keterangan TEXT NOT NULL DEFAULT '',
    kategori TEXT NOT NULL DEFAULT '',
    kbli TEXT NOT NULL DEFAULT '',
    nilai_asal JSONB DEFAULT 'null'::jsonb,
    settled_in_excel BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE kbli_decisions ADD COLUMN IF NOT EXISTS settled_in_excel BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE konfirmasi_drafts ADD COLUMN IF NOT EXISTS settled_in_excel BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE konfirmasi_drafts ADD COLUMN IF NOT EXISTS nilai_asal JSONB DEFAULT 'null'::jsonb`,
  `CREATE TABLE IF NOT EXISTS ipas_drafts (
    id TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    nama TEXT NOT NULL DEFAULT 'Tim 3206',
    deskripsi TEXT NOT NULL DEFAULT '',
    variabel TEXT NOT NULL DEFAULT 'semua variabel',
    rule TEXT NOT NULL,
    created_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS team_actors (
    name TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE team_actors ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  `CREATE TABLE IF NOT EXISTS ipas_result_files (
    id TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    file_name TEXT NOT NULL,
    file_sha256 TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    records_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    uploaded_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS sync_logs (
    id TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    actor_name TEXT NOT NULL DEFAULT 'Tim 3206',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS export_batches (
    id TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    file_kind TEXT NOT NULL,
    batch_number INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'MENUNGGU_DISETOR',
    superseded_by_batch_no INTEGER,
    file_name TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    downloaded_by_name TEXT NOT NULL,
    downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_export_batches_kind_number ON export_batches (satker, file_kind, batch_number)`,
  `CREATE INDEX IF NOT EXISTS idx_export_batches_satker_kind_dl ON export_batches (satker, file_kind, downloaded_at DESC)`,
  `CREATE TABLE IF NOT EXISTS export_batch_items (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL REFERENCES export_batches(id) ON DELETE CASCADE,
    satker TEXT NOT NULL DEFAULT '3206',
    file_kind TEXT NOT NULL,
    item_key TEXT NOT NULL,
    actor_name TEXT NOT NULL DEFAULT 'Tim 3206',
    marker_status TEXT NOT NULL DEFAULT 'BARU',
    content_hash TEXT NOT NULL,
    snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_export_batch_items_unique ON export_batch_items (batch_id, item_key)`,
  `CREATE INDEX IF NOT EXISTS idx_export_batch_items_lookup ON export_batch_items (satker, file_kind, item_key)`,
  `CREATE TABLE IF NOT EXISTS kbli_decision_history (
    id TEXT PRIMARY KEY,
    satker TEXT NOT NULL DEFAULT '3206',
    row_key TEXT NOT NULL,
    assignment_id TEXT NOT NULL DEFAULT '',
    index1 TEXT NOT NULL DEFAULT '',
    nama_usaha TEXT NOT NULL DEFAULT '',
    kbli_awal TEXT NOT NULL DEFAULT '',
    kategori_awal TEXT NOT NULL DEFAULT '',
    kbli_final TEXT NOT NULL,
    kategori_final TEXT NOT NULL,
    status_verifikasi TEXT NOT NULL,
    alasan TEXT NOT NULL DEFAULT '',
    changed_by_name TEXT NOT NULL DEFAULT 'Tim 3206',
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_kbli_decision_history_satker_time ON kbli_decision_history (satker, changed_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_kbli_decisions_satker_updated ON kbli_decisions (satker, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_konfirmasi_drafts_satker_source ON konfirmasi_drafts (satker, source, source_key)`,
  `CREATE INDEX IF NOT EXISTS idx_ipas_drafts_satker_rule ON ipas_drafts (satker, rule)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_logs_satker_created ON sync_logs (satker, created_at DESC)`,
];

/** Ensures all Neon schema tables & indexes exist using direct connection. */
export async function ensureDbSchema() {
  if (globalThis[SCHEMA_PROMISE_KEY]) {
    return globalThis[SCHEMA_PROMISE_KEY];
  }
  const run = (async () => {
    const client = createDirectClient();
    await client.connect();
    try {
      for (const sql of DDL_STATEMENTS) {
        await client.query(sql);
      }
    } finally {
      await client.end().catch(() => {});
    }
  })();
  globalThis[SCHEMA_PROMISE_KEY] = run.catch((err) => {
    delete globalThis[SCHEMA_PROMISE_KEY];
    throw err;
  });
  return globalThis[SCHEMA_PROMISE_KEY];
}
