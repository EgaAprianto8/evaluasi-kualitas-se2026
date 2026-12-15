/** Lakebase Postgres repository for synced SE2026 sources, team decisions, drafts, and activity logs. */

import { query, withTransaction } from "./db.js";
import { ensureDbSchema } from "./dbSchema.js";
import {
  buildBackupSnapshotPayload,
  decodeBackupSourceFileBytes,
  summarizeBackupCounts,
  validateBackupSnapshot,
} from "./backupSnapshot.js";
import { parseSourceWorkbookBySlot } from "./sourceParser.js";
import { EXPORT_KIND_LABELS, INPUT_SLOT_LABELS, SATKER_CODE, SATKER_NAME } from "./engines/constants.js";
import {
  buildEkstrimVariableDeskripsi,
  isKonfirmasiDeskripsiMismatch,
  resolveEkstrimVarKeyFromLabel,
} from "./engines/ntbEkstrimEngine.js";
import { buildExportFileName, classifyBatchItems, VALID_EXPORT_KINDS } from "./exportBatchUtils.js";
import {
  buildEmptyInputsMeta,
  buildKbliExcelSettledMap,
  computeExistingKonfirmasiPairs,
  computeVerifiedKbliKeys,
  DEFAULT_ACTOR_NAME,
  isOwnedByOtherActor,
  isSameActor,
  makeSyncId,
  normalizeActorName,
} from "./syncState.js";

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function touchActorLastActive(client, actorName) {
  const clean = String(actorName || "").trim();
  if (!clean || clean.toLowerCase() === DEFAULT_ACTOR_NAME.toLowerCase()) return;
  await client.query(
    `UPDATE team_actors SET last_active_at = NOW() WHERE satker = $1 AND LOWER(name) = LOWER($2)`,
    [SATKER_CODE, clean]
  );
}

function toIsoOrNull(val) {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function getSlotRowCount(slot, parsed) {
  if (!parsed || typeof parsed !== "object") return 0;
  if (slot === "kbli") return parsed.summary?.total || parsed.records?.length || 0;
  if (slot === "ntb") return parsed.summary?.total_kbli || parsed.items?.length || 0;
  if (slot === "ekstrim") return parsed.summary?.total_3206 || parsed.records?.length || 0;
  if (slot === "konfirmasi") return parsed.total_existing_rows || 0;
  if (slot === "ipas") return parsed.existing?.length || 0;
  if (slot === "dashboard") return parsed ? 1 : 0;
  return 0;
}

async function appendSyncLog(client, { actionType, summary, actorName }) {
  const actor = normalizeActorName(actorName);
  await client.query(
    `INSERT INTO sync_logs (id, satker, action_type, summary, actor_name, created_at)
     VALUES ($1, $2, $3, $4, $5, NOW())`,
    [makeSyncId("log"), SATKER_CODE, String(actionType || "update"), String(summary || ""), actor]
  );
}

function ownershipSqlGuard(tableAlias, defaultParamIdx) {
  return `(
    TRIM(${tableAlias}.updated_by_name) = ''
    OR LOWER(${tableAlias}.updated_by_name) = LOWER($${defaultParamIdx})
    OR (
      LOWER(EXCLUDED.updated_by_name) <> LOWER($${defaultParamIdx})
      AND LOWER(${tableAlias}.updated_by_name) = LOWER(EXCLUDED.updated_by_name)
    )
  )`;
}

async function assertSourceFilesNotStale(client, expectedHashes = {}) {
  if (!expectedHashes || typeof expectedHashes !== "object") return;
  const entries = Object.entries(expectedHashes)
    .map(([slot, sha]) => [String(slot || "").trim(), String(sha || "").trim()])
    .filter(([slot, sha]) => Boolean(slot && sha));
  if (entries.length === 0) return;

  for (const [slot, expectedSha] of entries) {
    const res = await client.query(
      `SELECT file_name, file_sha256, synced_by_name
       FROM source_sync_status
       WHERE satker = $1 AND slot_key = $2
       LIMIT 1`,
      [SATKER_CODE, slot]
    );
    const cur = res.rows[0];
    if (cur && cur.file_sha256 && cur.file_sha256 !== expectedSha) {
      const label = INPUT_SLOT_LABELS[slot] || slot;
      throw httpError(
        409,
        `File sumber "${label}" telah diperbarui menjadi "${cur.file_name}" oleh ${cur.synced_by_name}. Daftar otomatis disinkronkan ulang — silakan cek kembali sebelum menyimpan.`
      );
    }
  }
}

function sanitizeKonfirmasiDraftItem(d) {
  if (!d || typeof d !== "object") return d;
  const vk = resolveEkstrimVarKeyFromLabel(d.variabel);
  if (!vk || vk === "kbli" || vk === "kategori") return d;
  const isSimSource = d.source === "ekstrim" || d.source === "ipas";
  if (!isSimSource) return d;
  if (!isKonfirmasiDeskripsiMismatch(d.variabel, d.deskripsi)) return d;

  const fixedDesc = buildEkstrimVariableDeskripsi({
    varKey: vk,
    variabel: d.variabel,
    origRec: { kategori: d.kategori, kbli_akhir: d.kbli },
    origVal: d.nilai_asal ?? null,
    nextVal: d.nilai_usulan ?? null,
    customNote: "",
  });
  return {
    ...d,
    deskripsi: fixedDesc,
    keterangan: isKonfirmasiDeskripsiMismatch(d.variabel, d.keterangan) ? fixedDesc : d.keterangan,
  };
}

async function bulkInsertKonfirmasiDrafts(client, rawItems, actorName) {
  if (!rawItems || rawItems.length === 0) return;
  const items = rawItems.map(sanitizeKonfirmasiDraftItem);
  const actor = normalizeActorName(actorName);
  const res = await client.query(
    `INSERT INTO konfirmasi_drafts (
      id, satker, source, source_key, target_sheet, kab_kota, kecamatan, desa,
      sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm,
      variabel, deskripsi, nilai_asal, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli,
      settled_in_excel, updated_by_name, updated_at
    )
    SELECT * FROM UNNEST(
      $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
      $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[], $15::text[],
      $16::text[], $17::text[], $18::jsonb[], $19::jsonb[], $20::text[], $21::text[], $22::text[], $23::text[],
      $24::boolean[], $25::text[]
    ) AS t(
      id, satker, source, source_key, target_sheet, kab_kota, kecamatan, desa,
      sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm,
      variabel, deskripsi, nilai_asal, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli,
      settled_in_excel, updated_by_name
    ), LATERAL (SELECT NOW() AS updated_at) ts
    ON CONFLICT (id) DO UPDATE SET
      source = EXCLUDED.source,
      source_key = EXCLUDED.source_key,
      target_sheet = EXCLUDED.target_sheet,
      kab_kota = EXCLUDED.kab_kota,
      kecamatan = EXCLUDED.kecamatan,
      desa = EXCLUDED.desa,
      sls = EXCLUDED.sls,
      sub_sls = EXCLUDED.sub_sls,
      id_assignment = EXCLUDED.id_assignment,
      index_1 = EXCLUDED.index_1,
      code_identity = EXCLUDED.code_identity,
      nama_usaha = EXCLUDED.nama_usaha,
      ub_umkm = EXCLUDED.ub_umkm,
      variabel = EXCLUDED.variabel,
      deskripsi = EXCLUDED.deskripsi,
      nilai_asal = EXCLUDED.nilai_asal,
      nilai_usulan = EXCLUDED.nilai_usulan,
      tindak_lanjut = EXCLUDED.tindak_lanjut,
      keterangan = EXCLUDED.keterangan,
      kategori = EXCLUDED.kategori,
      kbli = EXCLUDED.kbli,
      settled_in_excel = EXCLUDED.settled_in_excel,
      updated_by_name = EXCLUDED.updated_by_name,
      updated_at = NOW()
    WHERE ${ownershipSqlGuard("konfirmasi_drafts", 26)}
    RETURNING id`,
    [
      items.map((d) => String(d.id || makeSyncId("konf"))),
      items.map(() => SATKER_CODE),
      items.map((d) => String(d.source || "manual")),
      items.map((d) => String(d.source_key || "")),
      items.map((d) => String(d.target_sheet || "")),
      items.map((d) => String(d.kab_kota || SATKER_NAME)),
      items.map((d) => String(d.kecamatan || "")),
      items.map((d) => String(d.desa || "")),
      items.map((d) => String(d.sls || "")),
      items.map((d) => String(d.sub_sls || "")),
      items.map((d) => String(d.id_assignment || "")),
      items.map((d) => String(d.index_1 || "")),
      items.map((d) => String(d.code_identity || "")),
      items.map((d) => String(d.nama_usaha || "")),
      items.map((d) => String(d.ub_umkm || "UMKM")),
      items.map((d) => String(d.variabel || "")),
      items.map((d) => String(d.deskripsi || "")),
      items.map((d) => JSON.stringify(d.nilai_asal ?? null)),
      items.map((d) => JSON.stringify(d.nilai_usulan ?? "")),
      items.map((d) => String(d.tindak_lanjut || "Belum")),
      items.map((d) => String(d.keterangan || "")),
      items.map((d) => String(d.kategori || "")),
      items.map((d) => String(d.kbli || "")),
      items.map((d) => Boolean(d.settled_in_excel)),
      items.map(() => actor),
      DEFAULT_ACTOR_NAME,
    ]
  );
  if ((res.rowCount || 0) < items.length) {
    throw httpError(
      409,
      "Sebagian draft Konfirmasi Data baru saja diklaim oleh petugas lain. Daftar otomatis disinkronkan ulang."
    );
  }
}

async function bulkInsertKbliDecisions(client, entries, actorName) {
  if (!entries || entries.length === 0) return;
  const actor = normalizeActorName(actorName);
  const uniqueKeys = Array.from(new Set(entries.map((d) => String(d.row_key))));
  const res = await client.query(
    `INSERT INTO kbli_decisions (
      row_key, satker, assignment_id, index1, status_verifikasi, kategori_final,
      kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet,
      settled_in_excel, updated_by_name, updated_at
    )
    SELECT * FROM UNNEST(
      $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
      $7::text[], $8::text[], $9::text[], $10::boolean[], $11::text[], $12::boolean[], $13::text[]
    ) AS t(
      row_key, satker, assignment_id, index1, status_verifikasi, kategori_final,
      kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet, settled_in_excel, updated_by_name
    ), LATERAL (SELECT NOW() AS updated_at) ts
    ON CONFLICT (row_key) DO UPDATE SET
      assignment_id = EXCLUDED.assignment_id,
      index1 = EXCLUDED.index1,
      status_verifikasi = EXCLUDED.status_verifikasi,
      kategori_final = EXCLUDED.kategori_final,
      kbli_final = EXCLUDED.kbli_final,
      remark_code = EXCLUDED.remark_code,
      alasan = EXCLUDED.alasan,
      sync_konfirmasi = EXCLUDED.sync_konfirmasi,
      target_sheet = EXCLUDED.target_sheet,
      settled_in_excel = EXCLUDED.settled_in_excel,
      updated_by_name = EXCLUDED.updated_by_name,
      updated_at = NOW()
    WHERE ${ownershipSqlGuard("kbli_decisions", 14)}
    RETURNING row_key`,
    [
      entries.map((d) => String(d.row_key)),
      entries.map(() => SATKER_CODE),
      entries.map((d) => String(d.assignment_id || "")),
      entries.map((d) => String(d.index1 || "")),
      entries.map((d) => String(d.status_verifikasi || "Sudah Verifikasi")),
      entries.map((d) => String(d.kategori_final || "")),
      entries.map((d) => String(d.kbli_final || "")),
      entries.map((d) => String(d.remark_code || "#DC_01")),
      entries.map((d) => String(d.alasan || "")),
      entries.map((d) => d.sync_konfirmasi !== false),
      entries.map((d) => String(d.target_sheet || "")),
      entries.map((d) => Boolean(d.settled_in_excel)),
      entries.map(() => actor),
      DEFAULT_ACTOR_NAME,
    ]
  );
  if ((res.rowCount || 0) < uniqueKeys.length) {
    const ownerRes = await client.query(
      `SELECT updated_by_name
       FROM kbli_decisions
       WHERE satker = $1 AND row_key = ANY($2::text[])
       LIMIT 1`,
      [SATKER_CODE, uniqueKeys]
    );
    const winner = ownerRes.rows[0]?.updated_by_name;
    throw httpError(
      409,
      winner
        ? `Baris KBLI ini baru saja diklaim oleh ${winner}. Data otomatis disinkronkan ulang.`
        : "Sebagian baris KBLI baru saja dikerjakan oleh petugas lain. Data otomatis disinkronkan ulang."
    );
  }

  // Append-only log ke kbli_decision_history untuk sheet Riwayat Perubahan KBLI
  await client.query(
    `INSERT INTO kbli_decision_history (
      id, satker, row_key, assignment_id, index1, nama_usaha, kbli_awal, kategori_awal,
      kbli_final, kategori_final, status_verifikasi, alasan, changed_by_name, changed_at
    )
    SELECT * FROM UNNEST(
      $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
      $9::text[], $10::text[], $11::text[], $12::text[], $13::text[]
    ) AS t(
      id, satker, row_key, assignment_id, index1, nama_usaha, kbli_awal, kategori_awal,
      kbli_final, kategori_final, status_verifikasi, alasan, changed_by_name
    ), LATERAL (SELECT NOW() AS changed_at) ts`,
    [
      entries.map(() => makeSyncId("khist")),
      entries.map(() => SATKER_CODE),
      entries.map((d) => String(d.row_key)),
      entries.map((d) => String(d.assignment_id || "")),
      entries.map((d) => String(d.index1 || "")),
      entries.map((d) => String(d.nama_usaha || "")),
      entries.map((d) => String(d.kbli_asal || d.kbli_awal || "")),
      entries.map((d) => String(d.kategori_asal || d.kategori_awal || "")),
      entries.map((d) => String(d.kbli_final || "")),
      entries.map((d) => String(d.kategori_final || "")),
      entries.map((d) => String(d.status_verifikasi || "Sudah Verifikasi")),
      entries.map((d) => String(d.alasan || "")),
      entries.map(() => actor),
    ]
  );
}

/** Fetches parsed source datasets + metadata (omitting file_bytes for zero wasted egress) and team decisions. */
export async function getWorkspaceState({ requestedActor = "" } = {}) {
  await ensureDbSchema();

  const [
    sourceRes,
    statusRes,
    kbliRes,
    ekstrimRes,
    konfRes,
    ipasRes,
    ipasResultsRes,
    logsRes,
    actorsRes,
    batchesRes,
    disetorItemsRes,
    kbliHistoryRes,
    lastBackupRes,
    tableCountsRes,
  ] = await Promise.all([
      // Omit parsed_json for large slots (kbli, ntb) so /api/sync/state stays well below Vercel's 4.5 MB payload limit;
      // clients hydrate those slots from IndexedDB by file_sha256 or fetch raw .xlsx via /api/sync/source/[slot].
      query(
        `SELECT slot_key, file_name, file_last_modified,
                CASE WHEN slot_key IN ('kbli', 'ntb') THEN NULL ELSE parsed_json END AS parsed_json,
                synced_by_name, updated_at
         FROM source_files
         WHERE satker = $1`,
        [SATKER_CODE]
      ),
      query(
        `SELECT slot_key, file_name, file_last_modified, file_sha256, file_size_bytes,
                row_count, delta_summary, synced_by_name, synced_at
         FROM source_sync_status
         WHERE satker = $1`,
        [SATKER_CODE]
      ),
      query(
        `SELECT row_key, assignment_id, index1, status_verifikasi, kategori_final,
                kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet,
                settled_in_excel, updated_by_name, updated_at
         FROM kbli_decisions
         WHERE satker = $1`,
        [SATKER_CODE]
      ),
      query(
        `SELECT row_key, payload, updated_by_name, updated_at
         FROM ekstrim_decisions
         WHERE satker = $1`,
        [SATKER_CODE]
      ),
      query(
        `SELECT id, source, source_key, target_sheet, kab_kota, kecamatan, desa,
                sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm,
                variabel, deskripsi, nilai_asal, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli,
                settled_in_excel, updated_by_name, updated_at
         FROM konfirmasi_drafts
         WHERE satker = $1
         ORDER BY updated_at ASC`,
        [SATKER_CODE]
      ),
      query(
        `SELECT id, satker, nama, deskripsi, variabel, rule, created_by_name, created_at
         FROM ipas_drafts
         WHERE satker = $1
         ORDER BY created_at ASC`,
        [SATKER_CODE]
      ),
      query(
        `SELECT id, file_name, file_sha256, row_count, records_json, uploaded_by_name, uploaded_at
         FROM ipas_result_files
         WHERE satker = $1
         ORDER BY uploaded_at DESC`,
        [SATKER_CODE]
      ),
      query(
        `SELECT id, action_type, summary, actor_name, created_at
         FROM sync_logs
         WHERE satker = $1
         ORDER BY created_at DESC
         LIMIT 150`,
        [SATKER_CODE]
      ),
      query(
        `SELECT name, created_at, last_active_at
         FROM team_actors
         WHERE satker = $1
         ORDER BY LOWER(name) ASC, created_at ASC`,
        [SATKER_CODE]
      ),
      query(
        `SELECT id, file_kind, batch_number, status, superseded_by_batch_no, file_name,
                row_count, summary_json, downloaded_by_name, downloaded_at, confirmed_at, updated_at
         FROM export_batches
         WHERE satker = $1
         ORDER BY downloaded_at DESC, batch_number DESC`,
        [SATKER_CODE]
      ),
      query(
        `SELECT eb.file_kind, ebi.item_key, ebi.content_hash, ebi.actor_name, eb.batch_number, eb.confirmed_at
         FROM export_batches eb
         JOIN export_batch_items ebi ON ebi.batch_id = eb.id
         WHERE eb.satker = $1
           AND eb.status = 'DISETOR'
           AND eb.batch_number = (
             SELECT MAX(b2.batch_number)
             FROM export_batches b2
             WHERE b2.satker = eb.satker AND b2.file_kind = eb.file_kind AND b2.status = 'DISETOR'
           )`,
        [SATKER_CODE]
      ),
      query(
        `SELECT id, row_key, assignment_id, index1, nama_usaha, kbli_awal, kategori_awal,
                kbli_final, kategori_final, status_verifikasi, alasan, changed_by_name, changed_at
         FROM kbli_decision_history
         WHERE satker = $1
         ORDER BY changed_at DESC, id DESC`,
        [SATKER_CODE]
      ),
      query(
        `SELECT action_type, summary, actor_name, created_at
         FROM sync_logs
         WHERE satker = $1 AND action_type = 'backup_snapshot'
         ORDER BY created_at DESC
         LIMIT 1`,
        [SATKER_CODE]
      ),
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM team_actors WHERE satker = $1) AS team_actors,
           (SELECT COUNT(*)::int FROM source_sync_status WHERE satker = $1) AS source_sync_status,
           (SELECT COUNT(*)::int FROM source_files WHERE satker = $1) AS source_files,
           (SELECT COUNT(*)::int FROM kbli_decisions WHERE satker = $1) AS kbli_decisions,
           (SELECT COUNT(*)::int FROM ekstrim_decisions WHERE satker = $1) AS ekstrim_decisions,
           (SELECT COUNT(*)::int FROM konfirmasi_drafts WHERE satker = $1) AS konfirmasi_drafts,
           (SELECT COUNT(*)::int FROM ipas_drafts WHERE satker = $1) AS ipas_drafts,
           (SELECT COUNT(*)::int FROM ipas_result_files WHERE satker = $1) AS ipas_result_files,
           (SELECT COUNT(*)::int FROM kbli_decision_history WHERE satker = $1) AS kbli_decision_history,
           (SELECT COUNT(*)::int FROM export_batches WHERE satker = $1) AS export_batches,
           (SELECT COUNT(*)::int FROM export_batch_items WHERE satker = $1) AS export_batch_items,
           (SELECT COUNT(*)::int FROM sync_logs WHERE satker = $1) AS sync_logs`,
        [SATKER_CODE]
      ),
    ]);

  const inputs = buildEmptyInputsMeta();
  const datasets = {};
  for (const row of sourceRes.rows) {
    inputs[row.slot_key] = {
      name: row.file_name,
      exists: true,
      lastModified: row.file_last_modified ? new Date(row.file_last_modified).getTime() : null,
      syncedAt: toIsoOrNull(row.updated_at),
      syncedByName: row.synced_by_name,
    };
    if (row.parsed_json) {
      datasets[row.slot_key] = row.parsed_json;
    }
  }

  const sourceSyncStatus = {};
  let lastSourceSync = null;
  for (const row of statusRes.rows) {
    const entry = {
      slot_key: row.slot_key,
      file_name: row.file_name,
      file_last_modified: toIsoOrNull(row.file_last_modified),
      file_sha256: row.file_sha256,
      file_size_bytes: Number(row.file_size_bytes || 0),
      row_count: Number(row.row_count || 0),
      delta_summary: row.delta_summary || "",
      synced_by_name: row.synced_by_name || `Tim ${SATKER_CODE}`,
      synced_at: toIsoOrNull(row.synced_at),
    };
    sourceSyncStatus[row.slot_key] = entry;
    if (inputs[row.slot_key]) {
      inputs[row.slot_key] = {
        ...inputs[row.slot_key],
        sha256: entry.file_sha256,
        syncedAt: entry.synced_at,
        syncedByName: entry.synced_by_name,
        deltaSummary: entry.delta_summary,
      };
    }
    if (!lastSourceSync || (entry.synced_at && entry.synced_at > lastSourceSync.synced_at)) {
      lastSourceSync = entry;
    }
  }

  const kbliDecisions = {};
  for (const r of kbliRes.rows) {
    kbliDecisions[r.row_key] = {
      status_verifikasi: r.status_verifikasi,
      kategori_final: r.kategori_final,
      kbli_final: r.kbli_final,
      remark_code: r.remark_code,
      alasan: r.alasan,
      sync_konfirmasi: r.sync_konfirmasi !== false,
      target_sheet: r.target_sheet || "",
      settled_in_excel: Boolean(r.settled_in_excel),
      updated_by_name: r.updated_by_name || `Tim ${SATKER_CODE}`,
      updated_at: toIsoOrNull(r.updated_at),
    };
  }

  const ekstrimDecisions = {};
  for (const r of ekstrimRes.rows) {
    ekstrimDecisions[r.row_key] = {
      ...(r.payload || {}),
      updated_by_name: r.updated_by_name || `Tim ${SATKER_CODE}`,
      updated_at: toIsoOrNull(r.updated_at),
    };
  }

  const repairedIds = [];
  const konfirmasiDrafts = konfRes.rows.map((r) => {
    const raw = {
      id: r.id,
      source: r.source,
      source_key: r.source_key,
      target_sheet: r.target_sheet,
      kab_kota: r.kab_kota,
      kecamatan: r.kecamatan,
      desa: r.desa,
      sls: r.sls,
      sub_sls: r.sub_sls,
      id_assignment: r.id_assignment,
      index_1: r.index_1,
      code_identity: r.code_identity,
      nama_usaha: r.nama_usaha,
      ub_umkm: r.ub_umkm,
      variabel: r.variabel,
      deskripsi: r.deskripsi,
      nilai_asal: r.nilai_asal ?? null,
      nilai_usulan: r.nilai_usulan,
      tindak_lanjut: r.tindak_lanjut,
      keterangan: r.keterangan,
      kategori: r.kategori,
      kbli: r.kbli,
      settled_in_excel: Boolean(r.settled_in_excel),
      updated_by_name: r.updated_by_name || `Tim ${SATKER_CODE}`,
      updated_at: toIsoOrNull(r.updated_at),
    };
    const fixed = sanitizeKonfirmasiDraftItem(raw);
    if (fixed.deskripsi !== raw.deskripsi) {
      repairedIds.push(fixed);
    }
    return fixed;
  });

  if (repairedIds.length > 0) {
    await query(
      `UPDATE konfirmasi_drafts AS kd
       SET deskripsi = t.deskripsi,
           keterangan = t.keterangan
       FROM UNNEST($1::text[], $2::text[], $3::text[]) AS t(id, deskripsi, keterangan)
       WHERE kd.id = t.id AND kd.satker = $4`,
      [
        repairedIds.map((x) => x.id),
        repairedIds.map((x) => x.deskripsi),
        repairedIds.map((x) => x.keterangan),
        SATKER_CODE,
      ]
    ).catch(() => {});
  }

  const ipasDrafts = ipasRes.rows.map((r) => ({
    id: r.id,
    satker: r.satker,
    nama: r.nama,
    deskripsi: r.deskripsi,
    variabel: r.variabel,
    rule: r.rule,
    created_by_name: r.created_by_name || `Tim ${SATKER_CODE}`,
    created_at: toIsoOrNull(r.created_at),
  }));

  const syncLogs = logsRes.rows.map((r) => ({
    id: r.id,
    action_type: r.action_type,
    summary: r.summary,
    actor_name: r.actor_name,
    created_at: toIsoOrNull(r.created_at),
  }));

  const workLogs = syncLogs.filter((l) => l.action_type !== "source_sync");
  const lastDecisionSync = workLogs[0]
    ? {
        updated_at: workLogs[0].created_at,
        actor_name: workLogs[0].actor_name,
        action_type: workLogs[0].action_type,
        summary: workLogs[0].summary,
      }
    : null;

  const teamActors = actorsRes.rows.map((r) => ({
    name: r.name,
    created_at: toIsoOrNull(r.created_at),
    last_active_at: toIsoOrNull(r.last_active_at),
  }));

  const cleanedReqActor = String(requestedActor || "").replace(/\s+/g, " ").trim().toLowerCase();
  const currentActor =
    (cleanedReqActor &&
      teamActors.find((a) => a.name.toLowerCase() === cleanedReqActor)?.name) ||
    "";

  const ipasResultFiles = ipasResultsRes.rows.map((r) => ({
    id: r.id,
    file_name: r.file_name,
    file_sha256: r.file_sha256,
    row_count: Number(r.row_count || 0),
    records: Array.isArray(r.records_json) ? r.records_json : [],
    uploaded_by_name: r.uploaded_by_name || `Tim ${SATKER_CODE}`,
    uploaded_at: toIsoOrNull(r.uploaded_at),
  }));

  const exportBatches = batchesRes.rows.map((r) => ({
    id: r.id,
    file_kind: r.file_kind,
    batch_number: Number(r.batch_number || 0),
    status: r.status,
    superseded_by_batch_no: r.superseded_by_batch_no ? Number(r.superseded_by_batch_no) : null,
    file_name: r.file_name,
    row_count: Number(r.row_count || 0),
    summary_json: r.summary_json || {},
    downloaded_by_name: r.downloaded_by_name,
    downloaded_at: toIsoOrNull(r.downloaded_at),
    confirmed_at: toIsoOrNull(r.confirmed_at),
    updated_at: toIsoOrNull(r.updated_at),
  }));

  const lastDisetorItemsByKind = { konfirmasi: {}, kbli: {}, ipas: {} };
  for (const r of disetorItemsRes.rows) {
    if (!lastDisetorItemsByKind[r.file_kind]) lastDisetorItemsByKind[r.file_kind] = {};
    lastDisetorItemsByKind[r.file_kind][r.item_key] = {
      content_hash: r.content_hash,
      actor_name: r.actor_name,
      batch_number: Number(r.batch_number || 0),
      confirmed_at: toIsoOrNull(r.confirmed_at),
    };
  }

  const kbliHistory = kbliHistoryRes.rows.map((r) => ({
    id: r.id,
    row_key: r.row_key,
    assignment_id: r.assignment_id,
    index1: r.index1,
    nama_usaha: r.nama_usaha,
    kbli_awal: r.kbli_awal,
    kategori_awal: r.kategori_awal,
    kbli_final: r.kbli_final,
    kategori_final: r.kategori_final,
    status_verifikasi: r.status_verifikasi,
    alasan: r.alasan,
    changed_by_name: r.changed_by_name,
    changed_at: toIsoOrNull(r.changed_at),
  }));

  const lastBackupRow = lastBackupRes.rows[0] || null;
  const lastBackupSync = lastBackupRow
    ? {
        created_at: toIsoOrNull(lastBackupRow.created_at),
        actor_name: lastBackupRow.actor_name || `Tim ${SATKER_CODE}`,
        summary: lastBackupRow.summary || "",
      }
    : null;

  return {
    db_connected: true,
    satker: SATKER_CODE,
    inputs,
    datasets,
    kbli_decisions: kbliDecisions,
    ekstrim_decisions: ekstrimDecisions,
    konfirmasi_drafts: konfirmasiDrafts,
    ipas_drafts: ipasDrafts,
    ipas_result_files: ipasResultFiles,
    export_batches: exportBatches,
    last_disetor_items_by_kind: lastDisetorItemsByKind,
    kbli_history: kbliHistory,
    source_sync_status: sourceSyncStatus,
    sync_logs: syncLogs,
    team_actors: teamActors,
    current_actor: currentActor,
    last_source_sync: lastSourceSync,
    last_decision_sync: lastDecisionSync,
    last_backup_sync: lastBackupSync,
    table_counts: tableCountsRes.rows[0] || {},
  };
}

/** Fetches raw Excel bytes for a single slot on export without transferring unused slots. */
export async function getSourceFileBinary(slot) {
  await ensureDbSchema();
  const res = await query(
    `SELECT file_name, file_bytes
     FROM source_files
     WHERE slot_key = $1 AND satker = $2`,
    [slot, SATKER_CODE]
  );
  return res.rows[0] || null;
}

/** Stores uploaded Excel source + parsed data and removes stale verified decisions via delta check. */
export async function upsertSourceFile({
  slot,
  fileName,
  fileLastModified,
  fileBytes,
  sha256,
  parsed,
  actorName,
  repairedUuidCount = 0,
}) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  const lastModDate =
    fileLastModified && Number.isFinite(Number(fileLastModified))
      ? new Date(Number(fileLastModified))
      : null;
  const rowCount = getSlotRowCount(slot, parsed);

  return withTransaction(async (client) => {
    const prevStatusRes = await client.query(
      `SELECT file_sha256, file_name FROM source_sync_status WHERE slot_key = $1 AND satker = $2`,
      [slot, SATKER_CODE]
    );
    const prevHash = prevStatusRes.rows[0]?.file_sha256 || "";
    const sameHash = Boolean(prevHash && prevHash === sha256);

    await client.query(
      `INSERT INTO source_files (
        slot_key, satker, file_name, file_last_modified, file_bytes,
        parsed_json, synced_by_name, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
      ON CONFLICT (slot_key) DO UPDATE SET
        file_name = EXCLUDED.file_name,
        file_last_modified = EXCLUDED.file_last_modified,
        file_bytes = EXCLUDED.file_bytes,
        parsed_json = EXCLUDED.parsed_json,
        synced_by_name = EXCLUDED.synced_by_name,
        updated_at = NOW()`,
      [slot, SATKER_CODE, fileName, lastModDate, fileBytes, JSON.stringify(parsed), actor]
    );

    let removedKbli = 0;
    let removedKonfirmasi = 0;

    if (slot === "kbli") {
      const settledMap = buildKbliExcelSettledMap(parsed);
      const settledEntries = Array.from(settledMap.entries());
      const verifiedKeys = settledEntries.map(([rk]) => rk);
      if (verifiedKeys.length > 0) {
        const updRes = await client.query(
          `UPDATE kbli_decisions AS kd
           SET
             settled_in_excel = TRUE,
             kategori_final = CASE WHEN t.kategori_final <> '' THEN t.kategori_final ELSE kd.kategori_final END,
             kbli_final = CASE WHEN t.kbli_final <> '' THEN t.kbli_final ELSE kd.kbli_final END,
             status_verifikasi = t.status_verifikasi,
             remark_code = t.remark_code,
             sync_konfirmasi = FALSE
           FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
             AS t(row_key, kategori_final, kbli_final, status_verifikasi, remark_code)
           WHERE kd.satker = $6
             AND kd.row_key = t.row_key`,
          [
            verifiedKeys,
            settledEntries.map(([, v]) => v.kategori_final),
            settledEntries.map(([, v]) => v.kbli_final),
            settledEntries.map(([, v]) => v.status_verifikasi),
            settledEntries.map(([, v]) => v.remark_code),
            SATKER_CODE,
          ]
        );
        removedKbli = updRes.rowCount || 0;
        await client.query(
          `UPDATE kbli_decisions
           SET settled_in_excel = FALSE
           WHERE satker = $1
             AND COALESCE(settled_in_excel, FALSE) = TRUE
             AND NOT (row_key = ANY($2::text[]))`,
          [SATKER_CODE, verifiedKeys]
        );
      } else {
        await client.query(
          `UPDATE kbli_decisions
           SET settled_in_excel = FALSE
           WHERE satker = $1
             AND COALESCE(settled_in_excel, FALSE) = TRUE`,
          [SATKER_CODE]
        );
      }
    }

    if (slot === "konfirmasi") {
      const pairs = Array.from(computeExistingKonfirmasiPairs(parsed));
      if (pairs.length > 0) {
        const updRes = await client.query(
          `UPDATE konfirmasi_drafts
           SET settled_in_excel = TRUE
           WHERE satker = $1
             AND id_assignment <> ''
             AND variabel <> ''
             AND LOWER(TRIM(id_assignment) || '|' || TRIM(variabel)) = ANY($2::text[])`,
          [SATKER_CODE, pairs]
        );
        removedKonfirmasi = updRes.rowCount || 0;
        await client.query(
          `UPDATE konfirmasi_drafts
           SET settled_in_excel = FALSE
           WHERE satker = $1
             AND COALESCE(settled_in_excel, FALSE) = TRUE
             AND NOT (
               id_assignment <> ''
               AND variabel <> ''
               AND LOWER(TRIM(id_assignment) || '|' || TRIM(variabel)) = ANY($2::text[])
             )`,
          [SATKER_CODE, pairs]
        );
      } else {
        await client.query(
          `UPDATE konfirmasi_drafts
           SET settled_in_excel = FALSE
           WHERE satker = $1
             AND COALESCE(settled_in_excel, FALSE) = TRUE`,
          [SATKER_CODE]
        );
      }
    }

    const repairedCount =
      slot === "kbli"
        ? Math.max(Number(repairedUuidCount || 0), Number(parsed?.summary?.repaired_uuid_count || 0))
        : 0;
    const totalCleaned = removedKbli + removedKonfirmasi;
    const summaryParts = [`${rowCount} baris`];
    if (repairedCount > 0) summaryParts.push(`${repairedCount} ID penugasan dipulihkan`);
    if (totalCleaned > 0) summaryParts.push(`${totalCleaned} item ditandai masuk Excel`);
    const deltaSummary = sameHash
      ? `File identik dengan versi sebelumnya (${rowCount} baris)`
      : `Diperbarui (${summaryParts.join(", ")})`;

    const statusRes = await client.query(
      `INSERT INTO source_sync_status (
        slot_key, satker, file_name, file_last_modified, file_sha256,
        file_size_bytes, row_count, delta_summary, synced_by_name, synced_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
      ON CONFLICT (slot_key) DO UPDATE SET
        file_name = EXCLUDED.file_name,
        file_last_modified = EXCLUDED.file_last_modified,
        file_sha256 = EXCLUDED.file_sha256,
        file_size_bytes = EXCLUDED.file_size_bytes,
        row_count = EXCLUDED.row_count,
        delta_summary = EXCLUDED.delta_summary,
        synced_by_name = EXCLUDED.synced_by_name,
        synced_at = NOW()
      RETURNING slot_key, file_name, file_last_modified, file_sha256, file_size_bytes,
                row_count, delta_summary, synced_by_name, synced_at`,
      [slot, SATKER_CODE, fileName, lastModDate, sha256, fileBytes.length, rowCount, deltaSummary, actor]
    );

    await appendSyncLog(client, {
      actionType: "source_sync",
      summary: `Upload ${slot.toUpperCase()}: ${fileName} (${deltaSummary})`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    const st = statusRes.rows[0];
    return {
      unchanged: sameHash,
      removed_kbli: removedKbli,
      removed_konfirmasi: removedKonfirmasi,
      delta_summary: deltaSummary,
      status: {
        slot_key: st.slot_key,
        file_name: st.file_name,
        file_last_modified: toIsoOrNull(st.file_last_modified),
        file_sha256: st.file_sha256,
        file_size_bytes: Number(st.file_size_bytes || 0),
        row_count: Number(st.row_count || 0),
        delta_summary: st.delta_summary || "",
        synced_by_name: st.synced_by_name,
        synced_at: toIsoOrNull(st.synced_at),
      },
    };
  });
}

async function assertOwnKbliRows(client, rowKeys, actor) {
  const keys = Array.from(new Set((rowKeys || []).map((k) => String(k || "")).filter(Boolean)));
  if (keys.length === 0) return;
  const res = await client.query(
    `SELECT row_key, updated_by_name
     FROM kbli_decisions
     WHERE satker = $1 AND row_key = ANY($2::text[])
     FOR UPDATE`,
    [SATKER_CODE, keys]
  );
  const foreign = res.rows.find((r) => isOwnedByOtherActor(r.updated_by_name, actor));
  if (foreign) {
    throw httpError(
      403,
      `Baris KBLI ini sudah dikerjakan oleh ${foreign.updated_by_name} dan tidak dapat diubah oleh ${actor}.`
    );
  }
}

async function assertOwnKonfirmasiDraftIds(client, ids, actor) {
  const idList = Array.from(new Set((ids || []).map((id) => String(id || "")).filter(Boolean)));
  if (idList.length === 0) return;
  const res = await client.query(
    `SELECT id, updated_by_name
     FROM konfirmasi_drafts
     WHERE satker = $1 AND id = ANY($2::text[])
     FOR UPDATE`,
    [SATKER_CODE, idList]
  );
  const foreign = res.rows.find((r) => isOwnedByOtherActor(r.updated_by_name, actor));
  if (foreign) {
    throw httpError(
      403,
      `Draft konfirmasi ini dibuat oleh ${foreign.updated_by_name} dan tidak dapat diubah oleh ${actor}.`
    );
  }
}

async function assertOwnKonfirmasiByKbliSourceKeys(client, sourceKeys, actor) {
  const keys = Array.from(new Set((sourceKeys || []).map((k) => String(k || "")).filter(Boolean)));
  if (keys.length === 0) return;
  const res = await client.query(
    `SELECT source_key, updated_by_name
     FROM konfirmasi_drafts
     WHERE satker = $1 AND source = 'kbli' AND source_key = ANY($2::text[])
     FOR UPDATE`,
    [SATKER_CODE, keys]
  );
  const foreign = res.rows.find((r) => isOwnedByOtherActor(r.updated_by_name, actor));
  if (foreign) {
    throw httpError(
      403,
      `Draft konfirmasi KBLI ini dibuat oleh ${foreign.updated_by_name} dan tidak dapat diubah oleh ${actor}.`
    );
  }
}

export async function upsertKbliDecisionsBatch({
  decisions = [],
  konfirmasiDrafts = [],
  deleteKonfSourceKeys = [],
  expectedSourceHashes = null,
  actorName,
  actionLabel,
}) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    await assertSourceFilesNotStale(client, expectedSourceHashes);
    const decisionKeys = decisions.map((d) => String(d.row_key || "")).filter(Boolean);
    const keysToDelete = Array.from(
      new Set([
        ...(deleteKonfSourceKeys || []),
        ...konfirmasiDrafts.map((d) => d.source_key).filter(Boolean),
      ])
    );

    await assertOwnKbliRows(client, decisionKeys, actor);
    await assertOwnKonfirmasiByKbliSourceKeys(client, keysToDelete, actor);
    await bulkInsertKbliDecisions(client, decisions, actor);

    if (keysToDelete.length > 0) {
      await client.query(
        `DELETE FROM konfirmasi_drafts
         WHERE satker = $1 AND source = 'kbli' AND source_key = ANY($2::text[])`,
        [SATKER_CODE, keysToDelete]
      );
    }

    await bulkInsertKonfirmasiDrafts(client, konfirmasiDrafts, actor);
    await appendSyncLog(client, {
      actionType: "kbli",
      summary: actionLabel || `Simpan ${decisions.length} keputusan KBLI`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);
    return { updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function deleteKbliDecisionsDb({ rowKey = "", rowKeys = [], bulkMode = "", actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    let deletedCount = 0;
    let label = "";
    const keyList = Array.isArray(rowKeys) ? rowKeys.map((k) => String(k)).filter(Boolean) : [];
    if (rowKey && !keyList.includes(String(rowKey))) keyList.push(String(rowKey));

    if (bulkMode === "AUTO_KEEP" || bulkMode === "TETAP") {
      const del = await client.query(
        `DELETE FROM kbli_decisions
         WHERE satker = $1
           AND status_verifikasi = 'Sudah Verifikasi (Tetap)'
           AND COALESCE(settled_in_excel, FALSE) = FALSE
           AND (LOWER(updated_by_name) = LOWER($2) OR LOWER(updated_by_name) = LOWER($3))
         RETURNING row_key`,
        [SATKER_CODE, actor, DEFAULT_ACTOR_NAME]
      );
      deletedCount = del.rowCount || 0;
      const keys = del.rows.map((r) => r.row_key).filter(Boolean);
      if (keys.length > 0) {
        await client.query(
          `DELETE FROM konfirmasi_drafts WHERE satker = $1 AND source = 'kbli' AND source_key = ANY($2::text[])`,
          [SATKER_CODE, keys]
        );
      }
      label = `Batalkan ${deletedCount} keputusan KBLI (Tetap)`;
    } else if (bulkMode === "ALL") {
      const foreignRes = await client.query(
        `SELECT updated_by_name FROM kbli_decisions
         WHERE satker = $1
           AND COALESCE(settled_in_excel, FALSE) = FALSE
           AND LOWER(updated_by_name) <> LOWER($2)
           AND LOWER(updated_by_name) <> LOWER($3)
         LIMIT 1`,
        [SATKER_CODE, actor, DEFAULT_ACTOR_NAME]
      );
      if (foreignRes.rowCount > 0) {
        throw httpError(
          403,
          `Tidak dapat mereset semua keputusan karena terdapat baris milik ${foreignRes.rows[0].updated_by_name}.`
        );
      }
      const del = await client.query(
        `DELETE FROM kbli_decisions WHERE satker = $1 AND COALESCE(settled_in_excel, FALSE) = FALSE`,
        [SATKER_CODE]
      );
      deletedCount = del.rowCount || 0;
      await client.query(
        `DELETE FROM konfirmasi_drafts WHERE satker = $1 AND source = 'kbli' AND COALESCE(settled_in_excel, FALSE) = FALSE`,
        [SATKER_CODE]
      );
      label = `Reset ${deletedCount} keputusan KBLI milik ${actor}`;
    } else if (keyList.length > 0) {
      await assertOwnKbliRows(client, keyList, actor);
      await assertOwnKonfirmasiByKbliSourceKeys(client, keyList, actor);
      const del = await client.query(
        `DELETE FROM kbli_decisions
         WHERE satker = $1 AND row_key = ANY($2::text[]) AND COALESCE(settled_in_excel, FALSE) = FALSE
         RETURNING row_key`,
        [SATKER_CODE, keyList]
      );
      deletedCount = del.rowCount || 0;
      const deletedKeys = del.rows.map((r) => r.row_key).filter(Boolean);
      if (deletedKeys.length > 0) {
        await client.query(
          `DELETE FROM konfirmasi_drafts WHERE satker = $1 AND source = 'kbli' AND source_key = ANY($2::text[]) AND COALESCE(settled_in_excel, FALSE) = FALSE`,
          [SATKER_CODE, deletedKeys]
        );
      }
      label = `Batalkan keputusan KBLI (${deletedCount} usaha)`;
    }

    await appendSyncLog(client, {
      actionType: "kbli",
      summary: label || "Batalkan keputusan KBLI",
      actorName: actor,
    });
    await touchActorLastActive(client, actor);
    return { deleted: deletedCount, updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function upsertKonfirmasiDraftsBatchDb({ items = [], expectedSourceHashes = null, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    await assertSourceFilesNotStale(client, expectedSourceHashes);
    await assertOwnKonfirmasiDraftIds(
      client,
      items.map((d) => d.id),
      actor
    );
    await bulkInsertKonfirmasiDrafts(client, items, actor);
    await appendSyncLog(client, {
      actionType: "konfirmasi",
      summary: `Simpan ${items.length} draft Konfirmasi Data`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);
    return { updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function deleteKonfirmasiDraftDb({ id, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT id, source, source_key, updated_by_name, nama_usaha, variabel
       FROM konfirmasi_drafts
       WHERE id = $1 AND satker = $2
       LIMIT 1`,
      [id, SATKER_CODE]
    );
    const existing = existingRes.rows[0];
    if (existing && isOwnedByOtherActor(existing.updated_by_name, actor)) {
      throw httpError(
        403,
        `Draft konfirmasi ini dibuat oleh ${existing.updated_by_name} dan tidak dapat dihapus oleh ${actor}.`
      );
    }

    const isKbliSource = existing?.source === "kbli" && Boolean(existing?.source_key);
    if (isKbliSource) {
      await assertOwnKbliRows(client, [existing.source_key], actor);
    }

    const res = await client.query(
      `DELETE FROM konfirmasi_drafts WHERE id = $1 AND satker = $2 RETURNING nama_usaha, variabel, source, source_key`,
      [id, SATKER_CODE]
    );

    let deletedKbli = 0;
    let deletedKbliKey = "";
    if (isKbliSource) {
      const remainingKbli = await client.query(
        `SELECT 1 FROM konfirmasi_drafts WHERE satker = $1 AND source = 'kbli' AND source_key = $2 LIMIT 1`,
        [SATKER_CODE, existing.source_key]
      );
      if (remainingKbli.rowCount === 0) {
        const delKbliRes = await client.query(
          `DELETE FROM kbli_decisions WHERE satker = $1 AND row_key = $2`,
          [SATKER_CODE, existing.source_key]
        );
        deletedKbli = delKbliRes.rowCount || 0;
        if (deletedKbli > 0) deletedKbliKey = existing.source_key;
      }
    }

    let deletedEkstrim = 0;
    let deletedEkstrimKey = "";
    const isEkstrimSource = (existing?.source === "ekstrim" || existing?.source === "ipas") && Boolean(existing?.source_key);
    if (isEkstrimSource) {
      const remainingEks = await client.query(
        `SELECT 1 FROM konfirmasi_drafts WHERE satker = $1 AND source IN ('ekstrim', 'ipas') AND source_key = $2 LIMIT 1`,
        [SATKER_CODE, existing.source_key]
      );
      if (remainingEks.rowCount === 0) {
        const eksOwnerRes = await client.query(
          `SELECT updated_by_name FROM ekstrim_decisions WHERE satker = $1 AND row_key = $2 LIMIT 1`,
          [SATKER_CODE, existing.source_key]
        );
        const eksOwner = eksOwnerRes.rows[0]?.updated_by_name;
        if (!eksOwner || !isOwnedByOtherActor(eksOwner, actor)) {
          const delEksRes = await client.query(
            `DELETE FROM ekstrim_decisions WHERE satker = $1 AND row_key = $2`,
            [SATKER_CODE, existing.source_key]
          );
          deletedEkstrim = delEksRes.rowCount || 0;
          if (deletedEkstrim > 0) deletedEkstrimKey = existing.source_key;
        }
      }
    }

    const label = res.rows[0]?.nama_usaha ? ` (${res.rows[0].nama_usaha})` : "";
    await appendSyncLog(client, {
      actionType: deletedKbli > 0 ? "kbli" : "konfirmasi",
      summary: deletedKbli > 0 ? `Hapus draft & batalkan cek KBLI${label}` : `Hapus draft konfirmasi${label}`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);
    return {
      deleted: res.rowCount || 0,
      deleted_kbli: deletedKbli,
      deleted_kbli_key: deletedKbliKey,
      deleted_ekstrim: deletedEkstrim,
      deleted_ekstrim_key: deletedEkstrimKey,
      updated_at: new Date().toISOString(),
      actor_name: actor,
    };
  });
}

export async function addIpasDraftDb({ draft, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName || draft?.nama);
  const satker = String(draft?.satker || SATKER_CODE).trim();
  const rule = String(draft?.rule || "").trim();
  if (!rule) {
    throw httpError(400, "Syarat filter IPAS tidak boleh kosong.");
  }

  return withTransaction(async (client) => {
    const dup = await client.query(
      `SELECT id FROM ipas_drafts WHERE satker = $1 AND rule = $2 LIMIT 1`,
      [satker, rule]
    );
    if (dup.rowCount > 0) {
      throw httpError(409, "Permintaan dengan syarat filter ini sudah ada di antrean.");
    }

    const id = String(draft?.id || makeSyncId("ipas"));
    const nama = actor;
    const deskripsi = String(draft?.deskripsi || "").trim();
    const variabel = String(draft?.variabel || "semua variabel").trim();

    await client.query(
      `INSERT INTO ipas_drafts (id, satker, nama, deskripsi, variabel, rule, created_by_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [id, satker, nama, deskripsi, variabel, rule, actor]
    );

    await appendSyncLog(client, {
      actionType: "ipas",
      summary: `Tambah permintaan IPAS: ${deskripsi || rule.slice(0, 60)}`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    return {
      draft: {
        id,
        satker,
        nama,
        deskripsi,
        variabel,
        rule,
        created_by_name: actor,
        created_at: new Date().toISOString(),
      },
      actor_name: actor,
    };
  });
}

export async function addIpasDraftsBatchDb({ drafts = [], actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  const inputList = Array.isArray(drafts) ? drafts : [];
  if (inputList.length === 0) return { added: [], skipped: 0 };

  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT satker, rule FROM ipas_drafts WHERE satker = $1`,
      [SATKER_CODE]
    );
    const seen = new Set(existingRes.rows.map((r) => `${r.satker}|${String(r.rule || "").trim()}`));
    const added = [];
    let skipped = 0;
    const nowIso = new Date().toISOString();

    for (const item of inputList) {
      const satker = String(item?.satker || SATKER_CODE).trim();
      const rule = String(item?.rule || "").trim();
      const key = `${satker}|${rule}`;
      if (!rule || seen.has(key)) {
        skipped += 1;
        continue;
      }
      seen.add(key);
      const id = String(item?.id || makeSyncId("ipas"));
      const deskripsi = String(item?.deskripsi || "").trim();
      const variabel = String(item?.variabel || "semua variabel").trim();
      await client.query(
        `INSERT INTO ipas_drafts (id, satker, nama, deskripsi, variabel, rule, created_by_name, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [id, satker, actor, deskripsi, variabel, rule, actor]
      );
      added.push({
        id,
        satker,
        nama: actor,
        deskripsi,
        variabel,
        rule,
        created_by_name: actor,
        created_at: nowIso,
      });
    }

    if (added.length > 0) {
      await appendSyncLog(client, {
        actionType: "ipas",
        summary: `Tambah ${added.length} permintaan IPAS sekaligus`,
        actorName: actor,
      });
      await touchActorLastActive(client, actor);
    }

    return { added, skipped, updated_at: nowIso };
  });
}

export async function deleteIpasDraftDb({ id, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT id, created_by_name, nama, deskripsi FROM ipas_drafts WHERE id = $1 AND satker = $2 LIMIT 1`,
      [id, SATKER_CODE]
    );
    if (existingRes.rowCount > 0) {
      const owner = existingRes.rows[0].created_by_name || existingRes.rows[0].nama;
      if (isOwnedByOtherActor(owner, actor)) {
        throw httpError(
          403,
          `Permintaan IPAS ini dibuat oleh ${owner} dan tidak dapat dihapus oleh ${actor}.`
        );
      }
    }
    const res = await client.query(
      `DELETE FROM ipas_drafts WHERE id = $1 AND satker = $2 RETURNING deskripsi`,
      [id, SATKER_CODE]
    );
    await appendSyncLog(client, {
      actionType: "ipas",
      summary: `Hapus permintaan IPAS${res.rows[0]?.deskripsi ? `: ${res.rows[0].deskripsi.slice(0, 50)}` : ""}`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);
    return { deleted: res.rowCount || 0, updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function updateIpasDraftDb({ id, draft, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  const cleanId = String(id || "").trim();
  if (!cleanId) throw httpError(400, "ID permintaan IPAS wajib diisi.");

  const deskripsi = String(draft?.deskripsi || "").trim();
  const variabel = String(draft?.variabel || "semua variabel").trim() || "semua variabel";
  const rule = String(draft?.rule || "").trim();
  if (!rule) throw httpError(400, "Syarat / kriteria (Kolom Rule) tidak boleh kosong.");

  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT id, satker, created_by_name, nama, created_at
       FROM ipas_drafts
       WHERE id = $1 AND satker = $2
       LIMIT 1`,
      [cleanId, SATKER_CODE]
    );
    if (existingRes.rowCount === 0) {
      throw httpError(404, "Permintaan IPAS tidak ditemukan di database.");
    }
    const existing = existingRes.rows[0];
    const owner = existing.created_by_name || existing.nama;
    if (isOwnedByOtherActor(owner, actor)) {
      throw httpError(
        403,
        `Permintaan IPAS ini dibuat oleh ${owner} dan tidak dapat diubah oleh ${actor}.`
      );
    }

    const dupRes = await client.query(
      `SELECT id FROM ipas_drafts WHERE satker = $1 AND rule = $2 AND id <> $3 LIMIT 1`,
      [SATKER_CODE, rule, cleanId]
    );
    if (dupRes.rowCount > 0) {
      throw httpError(409, "Permintaan dengan syarat filter ini sudah ada di antrean.");
    }

    await client.query(
      `UPDATE ipas_drafts
       SET deskripsi = $1, variabel = $2, rule = $3
       WHERE id = $4 AND satker = $5`,
      [deskripsi, variabel, rule, cleanId, SATKER_CODE]
    );

    await appendSyncLog(client, {
      actionType: "ipas",
      summary: `Ubah permintaan IPAS: ${deskripsi || rule.slice(0, 60)}`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    return {
      draft: {
        id: cleanId,
        satker: existing.satker,
        nama: existing.nama,
        deskripsi,
        variabel,
        rule,
        created_by_name: existing.created_by_name,
        created_at: existing.created_at,
      },
      updated_at: new Date().toISOString(),
      actor_name: actor,
    };
  });
}

export async function upsertEkstrimDecisionDb({ rowKey, payload, expectedSourceHashes = null, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    await assertSourceFilesNotStale(client, expectedSourceHashes);
    const existingRes = await client.query(
      `SELECT updated_by_name FROM ekstrim_decisions WHERE row_key = $1 AND satker = $2 LIMIT 1 FOR UPDATE`,
      [String(rowKey), SATKER_CODE]
    );
    if (existingRes.rowCount > 0 && isOwnedByOtherActor(existingRes.rows[0].updated_by_name, actor)) {
      throw httpError(
        403,
        `Penyesuaian data ekstrim ini dibuat oleh ${existingRes.rows[0].updated_by_name} dan tidak dapat diubah oleh ${actor}.`
      );
    }
    const upsertRes = await client.query(
      `INSERT INTO ekstrim_decisions (row_key, satker, payload, updated_by_name, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, NOW())
       ON CONFLICT (row_key) DO UPDATE SET
         payload = EXCLUDED.payload,
         updated_by_name = EXCLUDED.updated_by_name,
         updated_at = NOW()
       WHERE ${ownershipSqlGuard("ekstrim_decisions", 5)}
       RETURNING row_key`,
      [String(rowKey), SATKER_CODE, JSON.stringify(payload || {}), actor, DEFAULT_ACTOR_NAME]
    );
    if (upsertRes.rowCount === 0) {
      throw httpError(
        409,
        "Penyesuaian data ekstrim ini baru saja diklaim oleh petugas lain. Data disinkronkan ulang."
      );
    }
    await appendSyncLog(client, {
      actionType: "ekstrim",
      summary: `Simpan penyesuaian data ekstrim (${rowKey})`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);
    return { updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function applyWorkspaceSyncAction({
  action,
  kbliDecisions = {},
  ekstrimDecisions = {},
  konfirmasiDrafts = [],
  ipasDrafts = [],
  actorName,
}) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);

  if (action === "reset" || action === "replace") {
    throw httpError(
      403,
      "Aksi reset atau timpa progres global dinonaktifkan agar pekerjaan pemegang akun lain tetap aman."
    );
  }

  return withTransaction(async (client) => {
    if (action === "merge") {
      const kbliEntries = Object.entries(kbliDecisions || {}).map(([rowKey, dec]) => ({
        row_key: rowKey,
        ...(dec || {}),
      }));
      await assertOwnKbliRows(
        client,
        kbliEntries.map((d) => d.row_key),
        actor
      );
      await assertOwnKonfirmasiDraftIds(
        client,
        (konfirmasiDrafts || []).map((d) => d?.id),
        actor
      );

      await bulkInsertKbliDecisions(client, kbliEntries, actor);

      const eksEntries = Object.entries(ekstrimDecisions || {});
      for (const [rk, payload] of eksEntries) {
        const cur = await client.query(
          `SELECT updated_by_name FROM ekstrim_decisions WHERE row_key = $1 AND satker = $2 LIMIT 1`,
          [rk, SATKER_CODE]
        );
        if (cur.rowCount > 0 && isOwnedByOtherActor(cur.rows[0].updated_by_name, actor)) {
          throw httpError(
            403,
            `Data ekstrim (${rk}) dimiliki oleh ${cur.rows[0].updated_by_name} dan tidak dapat ditimpa.`
          );
        }
        await client.query(
          `INSERT INTO ekstrim_decisions (row_key, satker, payload, updated_by_name, updated_at)
           VALUES ($1, $2, $3::jsonb, $4, NOW())
           ON CONFLICT (row_key) DO UPDATE SET
             payload = EXCLUDED.payload,
             updated_by_name = EXCLUDED.updated_by_name,
             updated_at = NOW()`,
          [rk, SATKER_CODE, JSON.stringify(payload || {}), actor]
        );
      }

      await bulkInsertKonfirmasiDrafts(client, konfirmasiDrafts || [], actor);

      for (const ip of ipasDrafts || []) {
        const rule = String(ip?.rule || "").trim();
        if (!rule) continue;
        const sat = String(ip?.satker || SATKER_CODE).trim();
        await client.query(
          `INSERT INTO ipas_drafts (id, satker, nama, deskripsi, variabel, rule, created_by_name, created_at)
           SELECT $1, $2, $3, $4, $5, $6, $7, NOW()
           WHERE NOT EXISTS (SELECT 1 FROM ipas_drafts WHERE satker = $2 AND rule = $6)
           ON CONFLICT (id) DO NOTHING`,
          [
            String(ip.id || makeSyncId("ipas")),
            sat,
            actor,
            String(ip.deskripsi || ""),
            String(ip.variabel || "semua variabel"),
            rule,
            actor,
          ]
        );
      }
    }

    await appendSyncLog(client, {
      actionType: "workspace",
      summary: `Menggabungkan progres ke database (${Object.keys(kbliDecisions || {}).length} KBLI, ${(konfirmasiDrafts || []).length} konfirmasi)`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    return { ok: true, updated_at: new Date().toISOString(), actor_name: actor };
  });
}

function normalizeTeamActorInput(rawName) {
  return String(rawName || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** Resolves a registered team actor canonical name from Neon Postgres, or returns "" if missing. */
export async function getVerifiedTeamActorDb(rawName) {
  await ensureDbSchema();
  const name = normalizeTeamActorInput(rawName);
  if (!name) return "";
  const res = await query(
    `SELECT name FROM team_actors WHERE satker = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [SATKER_CODE, name]
  );
  return res.rows[0]?.name || "";
}

/** Returns per-table work usage counts for an actor so worked accounts cannot be deleted. */
async function getActorWorkUsageDb(clientOrQuery, name) {
  const exec = (sql, params) =>
    typeof clientOrQuery?.query === "function" ? clientOrQuery.query(sql, params) : query(sql, params);
  const res = await exec(
    `SELECT
       (SELECT COUNT(*)::int FROM kbli_decisions WHERE satker = $1 AND LOWER(updated_by_name) = LOWER($2)) AS kbli_count,
       (SELECT COUNT(*)::int FROM konfirmasi_drafts WHERE satker = $1 AND LOWER(updated_by_name) = LOWER($2)) AS konf_count,
       (SELECT COUNT(*)::int FROM ekstrim_decisions WHERE satker = $1 AND LOWER(updated_by_name) = LOWER($2)) AS ekstrim_count,
       (SELECT COUNT(*)::int FROM ipas_drafts WHERE satker = $1 AND (LOWER(created_by_name) = LOWER($2) OR LOWER(nama) = LOWER($2))) AS ipas_count,
       (SELECT COUNT(*)::int FROM ipas_result_files WHERE satker = $1 AND LOWER(uploaded_by_name) = LOWER($2)) AS ipas_file_count,
       (SELECT COUNT(*)::int FROM source_sync_status WHERE satker = $1 AND LOWER(synced_by_name) = LOWER($2)) AS source_count`,
    [SATKER_CODE, name]
  );
  const row = res.rows[0] || {};
  const kbli = Number(row.kbli_count || 0);
  const konf = Number(row.konf_count || 0);
  const ekstrim = Number(row.ekstrim_count || 0);
  const ipas = Number(row.ipas_count || 0);
  const ipasFiles = Number(row.ipas_file_count || 0);
  const sources = Number(row.source_count || 0);
  const total = kbli + konf + ekstrim + ipas + ipasFiles + sources;
  return { kbli, konf, ekstrim, ipas, ipasFiles, sources, total, hasWork: total > 0 };
}

/** Lists shared team account holders stored in Neon Postgres with work-usage flags. */
export async function listTeamActorsDb(client = null) {
  if (!client) await ensureDbSchema();
  const exec = client ? (sql, params) => client.query(sql, params) : query;
  const res = await exec(
    `SELECT t.name, t.created_at, t.last_active_at,
       (
         EXISTS (SELECT 1 FROM kbli_decisions k WHERE k.satker = t.satker AND LOWER(k.updated_by_name) = LOWER(t.name))
         OR EXISTS (SELECT 1 FROM konfirmasi_drafts kd WHERE kd.satker = t.satker AND LOWER(kd.updated_by_name) = LOWER(t.name))
         OR EXISTS (SELECT 1 FROM ekstrim_decisions ed WHERE ed.satker = t.satker AND LOWER(ed.updated_by_name) = LOWER(t.name))
         OR EXISTS (SELECT 1 FROM ipas_drafts ip WHERE ip.satker = t.satker AND (LOWER(ip.created_by_name) = LOWER(t.name) OR LOWER(ip.nama) = LOWER(t.name)))
         OR EXISTS (SELECT 1 FROM ipas_result_files ir WHERE ir.satker = t.satker AND LOWER(ir.uploaded_by_name) = LOWER(t.name))
         OR EXISTS (SELECT 1 FROM source_sync_status ss WHERE ss.satker = t.satker AND LOWER(ss.synced_by_name) = LOWER(t.name))
       ) AS has_work
     FROM team_actors t
     WHERE t.satker = $1
     ORDER BY LOWER(t.name) ASC, t.created_at ASC`,
    [SATKER_CODE]
  );
  return res.rows.map((r) => ({
    name: r.name,
    created_at: toIsoOrNull(r.created_at),
    last_active_at: toIsoOrNull(r.last_active_at),
    has_work: Boolean(r.has_work),
  }));
}

/** Registers or activates a team account holder name in Neon Postgres and returns the canonical list. */
export async function addOrSelectTeamActorDb(
  rawName,
  { createIfMissing = true, rejectIfExists = false } = {}
) {
  await ensureDbSchema();
  const name = normalizeTeamActorInput(rawName);
  if (name.length < 2) {
    throw httpError(400, "Nama pemegang akun minimal 2 huruf.");
  }
  const existing = await query(
    `SELECT name FROM team_actors WHERE satker = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
    [SATKER_CODE, name]
  );
  let canonicalName = existing.rows[0]?.name || "";
  if (canonicalName) {
    if (rejectIfExists) {
      throw httpError(
        409,
        `Nama pemegang akun "${canonicalName}" sudah terdaftar di tim. Klik nama tersebut dari daftar untuk masuk.`
      );
    }
    await query(
      `UPDATE team_actors SET last_active_at = NOW() WHERE name = $1 AND satker = $2`,
      [canonicalName, SATKER_CODE]
    );
  } else if (createIfMissing) {
    await query(
      `INSERT INTO team_actors (name, satker, created_at, last_active_at)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (name) DO UPDATE SET last_active_at = NOW()`,
      [name, SATKER_CODE]
    );
    canonicalName = name;
  } else {
    throw httpError(400, "Nama pemegang akun tidak ditemukan di database tim.");
  }
  const teamActors = await listTeamActorsDb();
  return { actor: canonicalName, team_actors: teamActors };
}

/** Removes ONLY an unused own account entry from Neon Postgres; worked accounts are protected and should use rename instead. */
export async function deleteTeamActorDb(rawName, { requestingActor = "" } = {}) {
  await ensureDbSchema();
  const name = normalizeTeamActorInput(rawName);
  if (!name) return { deleted: false, team_actors: await listTeamActorsDb() };
  const requester = normalizeTeamActorInput(requestingActor);
  if (!requester || !isSameActor(requester, name)) {
    throw httpError(
      403,
      "Pemegang akun tidak diizinkan menghapus atau memodifikasi akun pemegang akun lain."
    );
  }

  return withTransaction(async (client) => {
    const usage = await getActorWorkUsageDb(client, name);
    if (usage.hasWork) {
      throw httpError(
        409,
        `Akun "${name}" tidak dapat dihapus karena sudah memiliki riwayat pengerjaan data (${usage.total} item). Gunakan fitur Ganti Nama jika ingin mengubah nama.`
      );
    }
    const res = await client.query(
      `DELETE FROM team_actors
       WHERE satker = $1 AND LOWER(name) = LOWER($2)`,
      [SATKER_CODE, name]
    );
    const teamActors = await listTeamActorsDb(client);
    return { deleted: res.rowCount > 0, team_actors: teamActors };
  });
}

/** Renames the requesting actor's own account and migrates all work attribution & ownership locks atomically. */
export async function renameTeamActorDb(rawOldName, rawNewName, { requestingActor = "" } = {}) {
  await ensureDbSchema();
  const oldName = normalizeTeamActorInput(rawOldName);
  const newName = normalizeTeamActorInput(rawNewName);
  const requester = normalizeTeamActorInput(requestingActor);

  if (!oldName || !requester || !isSameActor(requester, oldName)) {
    throw httpError(
      403,
      "Anda hanya dapat mengganti nama akun Anda sendiri."
    );
  }
  if (newName.length < 2) {
    throw httpError(400, "Nama pemegang akun baru minimal 2 huruf.");
  }
  if (newName.toLowerCase() === DEFAULT_ACTOR_NAME.toLowerCase()) {
    throw httpError(400, `Nama "${DEFAULT_ACTOR_NAME}" dicadangkan oleh sistem.`);
  }

  return withTransaction(async (client) => {
    const oldRes = await client.query(
      `SELECT name FROM team_actors WHERE satker = $1 AND LOWER(name) = LOWER($2) LIMIT 1 FOR UPDATE`,
      [SATKER_CODE, oldName]
    );
    if (oldRes.rowCount === 0) {
      throw httpError(404, `Akun "${oldName}" tidak ditemukan di daftar tim.`);
    }
    const canonicalOld = oldRes.rows[0].name;

    if (canonicalOld === newName) {
      return {
        actor: canonicalOld,
        old_name: canonicalOld,
        team_actors: await listTeamActorsDb(client),
      };
    }

    const dupRes = await client.query(
      `SELECT name FROM team_actors WHERE satker = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) AND LOWER(TRIM(name)) <> LOWER(TRIM($3)) LIMIT 1`,
      [SATKER_CODE, newName, canonicalOld]
    );
    if (dupRes.rowCount > 0) {
      throw httpError(
        409,
        `Nama pemegang akun "${dupRes.rows[0].name}" sudah digunakan oleh anggota tim lain.`
      );
    }

    await client.query(
      `UPDATE team_actors SET name = $1, last_active_at = NOW() WHERE satker = $2 AND LOWER(name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );

    await client.query(
      `UPDATE kbli_decisions SET updated_by_name = $1 WHERE satker = $2 AND LOWER(updated_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE konfirmasi_drafts SET updated_by_name = $1 WHERE satker = $2 AND LOWER(updated_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE ekstrim_decisions SET updated_by_name = $1 WHERE satker = $2 AND LOWER(updated_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE ipas_drafts
       SET created_by_name = $1,
           nama = CASE WHEN LOWER(nama) = LOWER($3) THEN $1 ELSE nama END
       WHERE satker = $2 AND (LOWER(created_by_name) = LOWER($3) OR LOWER(nama) = LOWER($3))`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE ipas_result_files SET uploaded_by_name = $1 WHERE satker = $2 AND LOWER(uploaded_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE source_files SET synced_by_name = $1 WHERE satker = $2 AND LOWER(synced_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE source_sync_status SET synced_by_name = $1 WHERE satker = $2 AND LOWER(synced_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE sync_logs SET actor_name = $1 WHERE satker = $2 AND LOWER(actor_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE export_batches SET downloaded_by_name = $1 WHERE satker = $2 AND LOWER(downloaded_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE export_batch_items SET actor_name = $1 WHERE satker = $2 AND LOWER(actor_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );
    await client.query(
      `UPDATE kbli_decision_history SET changed_by_name = $1 WHERE satker = $2 AND LOWER(changed_by_name) = LOWER($3)`,
      [newName, SATKER_CODE, canonicalOld]
    );

    await appendSyncLog(client, {
      actionType: "workspace",
      summary: `Ganti nama pemegang akun: ${canonicalOld} → ${newName}`,
      actorName: newName,
    });

    const teamActors = await listTeamActorsDb(client);
    return {
      actor: newName,
      old_name: canonicalOld,
      team_actors: teamActors,
    };
  });
}

/** Stores parsed IPAS response microdata records in Neon Postgres so all teammates see them. */
export async function upsertIpasResultFileDb({ fileName, sha256, records = [], actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT id, file_sha256, uploaded_by_name FROM ipas_result_files
       WHERE satker = $1 AND (file_sha256 = $2 OR LOWER(file_name) = LOWER($3))
       ORDER BY uploaded_at DESC`,
      [SATKER_CODE, String(sha256), String(fileName)]
    );
    const sameHashOther = existingRes.rows.find(
      (r) => r.file_sha256 === String(sha256) && isOwnedByOtherActor(r.uploaded_by_name, actor)
    );
    if (sameHashOther) {
      throw httpError(
        409,
        `File Hasil IPAS identik sudah diunggah sebelumnya oleh ${sameHashOther.uploaded_by_name}.`
      );
    }
    const ownExisting = existingRes.rows.find((r) => !isOwnedByOtherActor(r.uploaded_by_name, actor));
    const id = ownExisting?.id || makeSyncId("ipasres");
    const taggedRecords = (records || []).map((r) => ({
      ...r,
      from_ipas: true,
      source_file: String(fileName),
    }));

    await client.query(
      `INSERT INTO ipas_result_files (
        id, satker, file_name, file_sha256, row_count, records_json, uploaded_by_name, uploaded_at
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
      ON CONFLICT (id) DO UPDATE SET
        file_name = EXCLUDED.file_name,
        file_sha256 = EXCLUDED.file_sha256,
        row_count = EXCLUDED.row_count,
        records_json = EXCLUDED.records_json,
        uploaded_by_name = EXCLUDED.uploaded_by_name,
        uploaded_at = NOW()`,
      [id, SATKER_CODE, String(fileName), String(sha256), taggedRecords.length, JSON.stringify(taggedRecords), actor]
    );

    await appendSyncLog(client, {
      actionType: "ipas_result",
      summary: `Upload Hasil IPAS: ${fileName} (${taggedRecords.length} usaha 3206)`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    const listRes = await client.query(
      `SELECT id, file_name, file_sha256, row_count, records_json, uploaded_by_name, uploaded_at
       FROM ipas_result_files
       WHERE satker = $1
       ORDER BY uploaded_at DESC`,
      [SATKER_CODE]
    );

    return {
      id,
      file_name: fileName,
      row_count: taggedRecords.length,
      uploaded_at: new Date().toISOString(),
      uploaded_by_name: actor,
      ipas_result_files: listRes.rows.map((r) => ({
        id: r.id,
        file_name: r.file_name,
        file_sha256: r.file_sha256,
        row_count: Number(r.row_count || 0),
        records: Array.isArray(r.records_json) ? r.records_json : [],
        uploaded_by_name: r.uploaded_by_name || `Tim ${SATKER_CODE}`,
        uploaded_at: toIsoOrNull(r.uploaded_at),
      })),
    };
  });
}

/** Deletes a saved IPAS result file ONLY if owned by the requesting actor. */
export async function deleteIpasResultFileDb(id, actorName) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT id, file_name, uploaded_by_name FROM ipas_result_files WHERE id = $1 AND satker = $2 LIMIT 1`,
      [String(id || ""), SATKER_CODE]
    );
    if (existingRes.rowCount > 0 && isOwnedByOtherActor(existingRes.rows[0].uploaded_by_name, actor)) {
      throw httpError(
        403,
        `File Hasil IPAS "${existingRes.rows[0].file_name}" diunggah oleh ${existingRes.rows[0].uploaded_by_name} dan tidak dapat dihapus oleh ${actor}.`
      );
    }

    const res = await client.query(
      `DELETE FROM ipas_result_files
       WHERE id = $1 AND satker = $2
       RETURNING file_name`,
      [String(id || ""), SATKER_CODE]
    );
    if (res.rowCount > 0) {
      await appendSyncLog(client, {
        actionType: "ipas_result",
        summary: `Hapus file Hasil IPAS: ${res.rows[0].file_name}`,
        actorName: actor,
      });
    }
    await touchActorLastActive(client, actor);
    const listRes = await client.query(
      `SELECT id, file_name, file_sha256, row_count, records_json, uploaded_by_name, uploaded_at
       FROM ipas_result_files
       WHERE satker = $1
       ORDER BY uploaded_at DESC`,
      [SATKER_CODE]
    );
    return {
      deleted: res.rowCount > 0,
      ipas_result_files: listRes.rows.map((r) => ({
        id: r.id,
        file_name: r.file_name,
        file_sha256: r.file_sha256,
        row_count: Number(r.row_count || 0),
        records: Array.isArray(r.records_json) ? r.records_json : [],
        uploaded_by_name: r.uploaded_by_name || `Tim ${SATKER_CODE}`,
        uploaded_at: toIsoOrNull(r.uploaded_at),
      })),
    };
  });
}

function mapExportBatchRow(r) {
  return {
    id: r.id,
    file_kind: r.file_kind,
    batch_number: Number(r.batch_number || 0),
    status: r.status,
    superseded_by_batch_no: r.superseded_by_batch_no ? Number(r.superseded_by_batch_no) : null,
    file_name: r.file_name,
    row_count: Number(r.row_count || 0),
    summary_json: r.summary_json || {},
    downloaded_by_name: r.downloaded_by_name,
    downloaded_at: toIsoOrNull(r.downloaded_at),
    confirmed_at: toIsoOrNull(r.confirmed_at),
    updated_at: toIsoOrNull(r.updated_at),
  };
}

export async function listExportBatchesDb(clientOrQuery = null) {
  if (!clientOrQuery) await ensureDbSchema();
  const exec = typeof clientOrQuery?.query === "function" ? clientOrQuery.query.bind(clientOrQuery) : query;
  const res = await exec(
    `SELECT id, file_kind, batch_number, status, superseded_by_batch_no, file_name,
            row_count, summary_json, downloaded_by_name, downloaded_at, confirmed_at, updated_at
     FROM export_batches
     WHERE satker = $1
     ORDER BY downloaded_at DESC, batch_number DESC`,
    [SATKER_CODE]
  );
  return res.rows.map(mapExportBatchRow);
}

/** Creates an atomic Setor export batch + snapshot + BARU/LAMA/REVISI markers against last DISETOR batch. */
export async function createExportBatchDb({ fileKind, rawItems = [], actorName }) {
  await ensureDbSchema();
  if (!VALID_EXPORT_KINDS.has(fileKind)) {
    throw httpError(400, "Jenis file ekspor tidak valid.");
  }
  const actor = normalizeActorName(actorName);

  return withTransaction(async (client) => {
    // Advisory transaction lock prevents race condition when two operators click Setor at the exact same moment
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`export_batch:${SATKER_CODE}:${fileKind}`]);

    const maxRes = await client.query(
      `SELECT COALESCE(MAX(batch_number), 0)::int AS max_no
       FROM export_batches
       WHERE satker = $1 AND file_kind = $2`,
      [SATKER_CODE, fileKind]
    );
    const nextBatchNo = Number(maxRes.rows[0]?.max_no || 0) + 1;

    const lastDisetorRes = await client.query(
      `SELECT id, batch_number
       FROM export_batches
       WHERE satker = $1 AND file_kind = $2 AND status = 'DISETOR'
       ORDER BY batch_number DESC
       LIMIT 1`,
      [SATKER_CODE, fileKind]
    );
    const lastDisetorItemsMap = new Map();
    if (lastDisetorRes.rowCount > 0) {
      const prevRes = await client.query(
        `SELECT item_key, content_hash, actor_name
         FROM export_batch_items
         WHERE batch_id = $1`,
        [lastDisetorRes.rows[0].id]
      );
      for (const row of prevRes.rows) {
        lastDisetorItemsMap.set(row.item_key, row);
      }
    }

    const classified = classifyBatchItems({
      fileKind,
      rawItems,
      lastDisetorItemsMap,
    });
    const now = new Date();
    const fileName = buildExportFileName({ fileKind, mode: "SETOR", batchNumber: nextBatchNo, date: now });
    const batchId = makeSyncId("batch");
    const summaryJson = {
      counts: classified.counts,
      by_actor: classified.byActor,
      base_disetor_batch_no: lastDisetorRes.rows[0]?.batch_number || null,
    };

    const insertBatchRes = await client.query(
      `INSERT INTO export_batches (
        id, satker, file_kind, batch_number, status, file_name, row_count,
        summary_json, downloaded_by_name, downloaded_at, updated_at
      )
      VALUES ($1, $2, $3, $4, 'MENUNGGU_DISETOR', $5, $6, $7::jsonb, $8, NOW(), NOW())
      RETURNING *`,
      [batchId, SATKER_CODE, fileKind, nextBatchNo, fileName, classified.total, JSON.stringify(summaryJson), actor]
    );

    if (classified.items.length > 0) {
      await client.query(
        `INSERT INTO export_batch_items (
          id, batch_id, satker, file_kind, item_key, actor_name, marker_status, content_hash, snapshot_json
        )
        SELECT * FROM UNNEST(
          $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::jsonb[]
        )`,
        [
          classified.items.map(() => makeSyncId("bitem")),
          classified.items.map(() => batchId),
          classified.items.map(() => SATKER_CODE),
          classified.items.map(() => fileKind),
          classified.items.map((it) => it.item_key),
          classified.items.map((it) => it.actor_name),
          classified.items.map((it) => it.marker_status),
          classified.items.map((it) => it.content_hash),
          classified.items.map((it) => JSON.stringify(it.snapshot_json || {})),
        ]
      );
    }

    await appendSyncLog(client, {
      actionType: fileKind === "kbli" ? "kbli" : fileKind === "ipas" ? "ipas" : "konfirmasi",
      summary: `Unduh Setor ${EXPORT_KIND_LABELS[fileKind] || fileKind} Batch #${nextBatchNo} (${classified.total} baris)`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    const batches = await listExportBatchesDb(client);
    return {
      batch: mapExportBatchRow(insertBatchRes.rows[0]),
      classified_items: classified.items,
      counts: classified.counts,
      by_actor: classified.byActor,
      batches,
    };
  });
}

/** Confirms a pending batch as DISETOR (strictly owner-only) and supersedes all other pending batches of same kind in 1 transaction. */
export async function confirmExportBatchDisetorDb({ batchId, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const curRes = await client.query(
      `SELECT * FROM export_batches WHERE id = $1 AND satker = $2 LIMIT 1 FOR UPDATE`,
      [String(batchId || ""), SATKER_CODE]
    );
    if (curRes.rowCount === 0) {
      throw httpError(404, "Batch ekspor tidak ditemukan.");
    }
    const target = curRes.rows[0];
    if (!isSameActor(target.downloaded_by_name, actor)) {
      throw httpError(
        403,
        `Hanya pengunduh (${target.downloaded_by_name}) yang dapat mengonfirmasi status setor batch #${target.batch_number}.`
      );
    }
    if (target.status !== "MENUNGGU_DISETOR") {
      throw httpError(
        409,
        `Batch #${target.batch_number} sudah berstatus "${target.status}" dan tidak dapat disetor ulang.`
      );
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`export_batch:${SATKER_CODE}:${target.file_kind}`]);

    const updRes = await client.query(
      `UPDATE export_batches
       SET status = 'DISETOR', confirmed_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND satker = $2 AND status = 'MENUNGGU_DISETOR'
       RETURNING *`,
      [target.id, SATKER_CODE]
    );

    const supRes = await client.query(
      `UPDATE export_batches
       SET status = 'DIGANTIKAN', superseded_by_batch_no = $3, updated_at = NOW()
       WHERE satker = $1 AND file_kind = $2 AND status = 'MENUNGGU_DISETOR' AND id <> $4
       RETURNING batch_number`,
      [SATKER_CODE, target.file_kind, Number(target.batch_number), target.id]
    );

    await appendSyncLog(client, {
      actionType: target.file_kind === "kbli" ? "kbli" : target.file_kind === "ipas" ? "ipas" : "konfirmasi",
      summary: `Konfirmasi Disetor ${EXPORT_KIND_LABELS[target.file_kind] || target.file_kind} Batch #${target.batch_number}`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    const batches = await listExportBatchesDb(client);
    return {
      batch: mapExportBatchRow(updRes.rows[0]),
      superseded_batches: supRes.rows.map((r) => Number(r.batch_number)),
      batches,
    };
  });
}

/** Cancels a pending batch (strictly owner-only) so it cannot be submitted anymore. */
export async function cancelExportBatchDb({ batchId, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const curRes = await client.query(
      `SELECT * FROM export_batches WHERE id = $1 AND satker = $2 LIMIT 1 FOR UPDATE`,
      [String(batchId || ""), SATKER_CODE]
    );
    if (curRes.rowCount === 0) {
      throw httpError(404, "Batch ekspor tidak ditemukan.");
    }
    const target = curRes.rows[0];
    if (!isSameActor(target.downloaded_by_name, actor)) {
      throw httpError(
        403,
        `Hanya pengunduh (${target.downloaded_by_name}) yang dapat membatalkan batch #${target.batch_number}.`
      );
    }
    if (target.status !== "MENUNGGU_DISETOR") {
      throw httpError(
        409,
        `Batch #${target.batch_number} sudah berstatus "${target.status}" dan tidak dapat dibatalkan.`
      );
    }

    const updRes = await client.query(
      `UPDATE export_batches
       SET status = 'DIBATALKAN', updated_at = NOW()
       WHERE id = $1 AND satker = $2 AND status = 'MENUNGGU_DISETOR'
       RETURNING *`,
      [target.id, SATKER_CODE]
    );

    await appendSyncLog(client, {
      actionType: target.file_kind === "kbli" ? "kbli" : target.file_kind === "ipas" ? "ipas" : "konfirmasi",
      summary: `Batalkan Batch #${target.batch_number} (${EXPORT_KIND_LABELS[target.file_kind] || target.file_kind})`,
      actorName: actor,
    });
    await touchActorLastActive(client, actor);

    const batches = await listExportBatchesDb(client);
    return {
      batch: mapExportBatchRow(updRes.rows[0]),
      batches,
    };
  });
}

/** Exports a complete JSON snapshot of all Satker 3206 tables (including binary source_files as base64). */
export async function exportBackupSnapshotDb({ actorName, recordLog = true } = {}, clientOverride = null) {
  if (!clientOverride) {
    await ensureDbSchema();
  }
  const actor = normalizeActorName(actorName);
  const run = async (client) => {
    const createdAt = new Date().toISOString();
    if (recordLog) {
      await appendSyncLog(client, {
        actionType: "backup_snapshot",
        summary: `Unduh Cadangan Snapshot JSON`,
        actorName: actor,
      });
      await touchActorLastActive(client, actor);
    }

    const teamActorsRes = await client.query(`SELECT name, satker, created_at, last_active_at FROM team_actors WHERE satker = $1 ORDER BY LOWER(name) ASC`, [SATKER_CODE]);
    const sourceStatusRes = await client.query(`SELECT slot_key, satker, file_name, file_last_modified, file_sha256, file_size_bytes, row_count, delta_summary, synced_by_name, synced_at FROM source_sync_status WHERE satker = $1 ORDER BY slot_key ASC`, [SATKER_CODE]);
    const sourceFilesRes = await client.query(`SELECT slot_key, satker, file_name, file_last_modified, file_bytes, parsed_json, synced_by_name, updated_at FROM source_files WHERE satker = $1 ORDER BY slot_key ASC`, [SATKER_CODE]);
    const kbliRes = await client.query(`SELECT row_key, satker, assignment_id, index1, status_verifikasi, kategori_final, kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet, settled_in_excel, updated_by_name, updated_at FROM kbli_decisions WHERE satker = $1 ORDER BY row_key ASC`, [SATKER_CODE]);
    const ekstrimRes = await client.query(`SELECT row_key, satker, payload, updated_by_name, updated_at FROM ekstrim_decisions WHERE satker = $1 ORDER BY row_key ASC`, [SATKER_CODE]);
    const konfRes = await client.query(`SELECT id, satker, source, source_key, target_sheet, kab_kota, kecamatan, desa, sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm, variabel, deskripsi, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli, nilai_asal, settled_in_excel, updated_by_name, updated_at FROM konfirmasi_drafts WHERE satker = $1 ORDER BY id ASC`, [SATKER_CODE]);
    const ipasRes = await client.query(`SELECT id, satker, nama, deskripsi, variabel, rule, created_by_name, created_at FROM ipas_drafts WHERE satker = $1 ORDER BY id ASC`, [SATKER_CODE]);
    const ipasResultRes = await client.query(`SELECT id, satker, file_name, file_sha256, row_count, records_json, uploaded_by_name, uploaded_at FROM ipas_result_files WHERE satker = $1 ORDER BY id ASC`, [SATKER_CODE]);
    const historyRes = await client.query(`SELECT id, satker, row_key, assignment_id, index1, nama_usaha, kbli_awal, kategori_awal, kbli_final, kategori_final, status_verifikasi, alasan, changed_by_name, changed_at FROM kbli_decision_history WHERE satker = $1 ORDER BY id ASC`, [SATKER_CODE]);
    const batchesRes = await client.query(`SELECT id, satker, file_kind, batch_number, status, superseded_by_batch_no, file_name, row_count, summary_json, downloaded_by_name, downloaded_at, confirmed_at, updated_at FROM export_batches WHERE satker = $1 ORDER BY downloaded_at ASC, batch_number ASC`, [SATKER_CODE]);
    const batchItemsRes = await client.query(`SELECT id, batch_id, satker, file_kind, item_key, actor_name, marker_status, content_hash, snapshot_json FROM export_batch_items WHERE satker = $1 ORDER BY id ASC`, [SATKER_CODE]);
    const logsRes = await client.query(`SELECT id, satker, action_type, summary, actor_name, created_at FROM sync_logs WHERE satker = $1 ORDER BY created_at DESC, id ASC`, [SATKER_CODE]);

    return buildBackupSnapshotPayload({
      satker: SATKER_CODE,
      actorName: actor,
      createdAt,
      tables: {
        team_actors: teamActorsRes.rows,
        source_sync_status: sourceStatusRes.rows,
        source_files: sourceFilesRes.rows,
        kbli_decisions: kbliRes.rows,
        ekstrim_decisions: ekstrimRes.rows,
        konfirmasi_drafts: konfRes.rows,
        ipas_drafts: ipasRes.rows,
        ipas_result_files: ipasResultRes.rows,
        kbli_decision_history: historyRes.rows,
        export_batches: batchesRes.rows,
        export_batch_items: batchItemsRes.rows,
        sync_logs: logsRes.rows,
      },
    });
  };

  if (clientOverride) {
    return run(clientOverride);
  }
  return withTransaction(run);
}

/** Restores all Satker 3206 tables atomically inside a transaction from a validated snapshot JSON payload. */
export async function restoreBackupSnapshotDb({ snapshot, actorName, recordLog = true } = {}, clientOverride = null) {
  const valid = validateBackupSnapshot(snapshot);
  if (!clientOverride) {
    await ensureDbSchema();
  }
  const actor = normalizeActorName(actorName);

  const run = async (client) => {
    const t = valid.tables;

    // Delete child tables before parent tables (export_batch_items -> export_batches)
    const deleteOrder = [
      "export_batch_items",
      "export_batches",
      "kbli_decision_history",
      "ipas_result_files",
      "ipas_drafts",
      "konfirmasi_drafts",
      "ekstrim_decisions",
      "kbli_decisions",
      "source_files",
      "source_sync_status",
      "sync_logs",
      "team_actors",
    ];
    for (const tbl of deleteOrder) {
      await client.query(`DELETE FROM ${tbl} WHERE satker = $1`, [SATKER_CODE]);
    }

    for (const r of t.team_actors || []) {
      await client.query(
        `INSERT INTO team_actors (name, satker, created_at, last_active_at)
         VALUES ($1, $2, COALESCE($3::timestamptz, NOW()), COALESCE($4::timestamptz, NOW()))`,
        [String(r.name), SATKER_CODE, r.created_at || null, r.last_active_at || r.created_at || null]
      );
    }

    for (const r of t.source_sync_status || []) {
      await client.query(
        `INSERT INTO source_sync_status (slot_key, satker, file_name, file_last_modified, file_sha256, file_size_bytes, row_count, delta_summary, synced_by_name, synced_at)
         VALUES ($1, $2, $3, $4::timestamptz, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, NOW()))`,
        [
          String(r.slot_key),
          SATKER_CODE,
          String(r.file_name || ""),
          r.file_last_modified || null,
          String(r.file_sha256 || ""),
          Number(r.file_size_bytes || 0),
          Number(r.row_count || 0),
          String(r.delta_summary || ""),
          String(r.synced_by_name || `Tim ${SATKER_CODE}`),
          r.synced_at || null,
        ]
      );
    }

    const reparseBySlotMs = {};
    let totalReparseMs = 0;
    for (const r of t.source_files || []) {
      const slotKey = String(r.slot_key);
      const fileBytes = decodeBackupSourceFileBytes(r);
      let parsedJson = r.parsed_json;
      if (parsedJson == null) {
        const t0 = performance.now();
        parsedJson = await parseSourceWorkbookBySlot(slotKey, fileBytes, String(r.file_name || ""));
        const elapsedMs = Math.round(performance.now() - t0);
        reparseBySlotMs[slotKey] = elapsedMs;
        totalReparseMs += elapsedMs;
      }
      await client.query(
        `INSERT INTO source_files (slot_key, satker, file_name, file_last_modified, file_bytes, parsed_json, synced_by_name, updated_at)
         VALUES ($1, $2, $3, $4::timestamptz, $5, $6::jsonb, $7, COALESCE($8::timestamptz, NOW()))`,
        [
          slotKey,
          SATKER_CODE,
          String(r.file_name || ""),
          r.file_last_modified || null,
          fileBytes,
          JSON.stringify(parsedJson ?? {}),
          String(r.synced_by_name || `Tim ${SATKER_CODE}`),
          r.updated_at || null,
        ]
      );
    }

    for (const r of t.kbli_decisions || []) {
      await client.query(
        `INSERT INTO kbli_decisions (row_key, satker, assignment_id, index1, status_verifikasi, kategori_final, kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet, settled_in_excel, updated_by_name, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14::timestamptz, NOW()))`,
        [
          String(r.row_key),
          SATKER_CODE,
          String(r.assignment_id || ""),
          String(r.index1 || ""),
          String(r.status_verifikasi || "Sudah Verifikasi"),
          String(r.kategori_final || ""),
          String(r.kbli_final || ""),
          String(r.remark_code || "#DC_01"),
          String(r.alasan || ""),
          r.sync_konfirmasi !== false,
          String(r.target_sheet || ""),
          Boolean(r.settled_in_excel),
          String(r.updated_by_name || `Tim ${SATKER_CODE}`),
          r.updated_at || null,
        ]
      );
    }

    for (const r of t.ekstrim_decisions || []) {
      await client.query(
        `INSERT INTO ekstrim_decisions (row_key, satker, payload, updated_by_name, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, COALESCE($5::timestamptz, NOW()))`,
        [
          String(r.row_key),
          SATKER_CODE,
          JSON.stringify(r.payload ?? {}),
          String(r.updated_by_name || `Tim ${SATKER_CODE}`),
          r.updated_at || null,
        ]
      );
    }

    for (const r of t.konfirmasi_drafts || []) {
      await client.query(
        `INSERT INTO konfirmasi_drafts (id, satker, source, source_key, target_sheet, kab_kota, kecamatan, desa, sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm, variabel, deskripsi, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli, nilai_asal, settled_in_excel, updated_by_name, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20, $21, $22, $23::jsonb, $24, $25, COALESCE($26::timestamptz, NOW()))`,
        [
          String(r.id),
          SATKER_CODE,
          String(r.source || "manual"),
          String(r.source_key || ""),
          String(r.target_sheet || ""),
          String(r.kab_kota || SATKER_NAME),
          String(r.kecamatan || ""),
          String(r.desa || ""),
          String(r.sls || ""),
          String(r.sub_sls || ""),
          String(r.id_assignment || ""),
          String(r.index_1 || ""),
          String(r.code_identity || ""),
          String(r.nama_usaha || ""),
          String(r.ub_umkm || "UMKM"),
          String(r.variabel || ""),
          String(r.deskripsi || ""),
          JSON.stringify(r.nilai_usulan ?? ""),
          String(r.tindak_lanjut || "Belum"),
          String(r.keterangan || ""),
          String(r.kategori || ""),
          String(r.kbli || ""),
          r.nilai_asal === undefined || r.nilai_asal === null ? null : JSON.stringify(r.nilai_asal),
          Boolean(r.settled_in_excel),
          String(r.updated_by_name || `Tim ${SATKER_CODE}`),
          r.updated_at || null,
        ]
      );
    }

    for (const r of t.ipas_drafts || []) {
      await client.query(
        `INSERT INTO ipas_drafts (id, satker, nama, deskripsi, variabel, rule, created_by_name, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))`,
        [
          String(r.id),
          SATKER_CODE,
          String(r.nama || `Tim ${SATKER_CODE}`),
          String(r.deskripsi || ""),
          String(r.variabel || "semua variabel"),
          String(r.rule || ""),
          String(r.created_by_name || `Tim ${SATKER_CODE}`),
          r.created_at || null,
        ]
      );
    }

    for (const r of t.ipas_result_files || []) {
      await client.query(
        `INSERT INTO ipas_result_files (id, satker, file_name, file_sha256, row_count, records_json, uploaded_by_name, uploaded_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, COALESCE($8::timestamptz, NOW()))`,
        [
          String(r.id),
          SATKER_CODE,
          String(r.file_name || ""),
          String(r.file_sha256 || ""),
          Number(r.row_count || 0),
          JSON.stringify(Array.isArray(r.records_json) ? r.records_json : []),
          String(r.uploaded_by_name || `Tim ${SATKER_CODE}`),
          r.uploaded_at || null,
        ]
      );
    }

    for (const r of t.kbli_decision_history || []) {
      await client.query(
        `INSERT INTO kbli_decision_history (id, satker, row_key, assignment_id, index1, nama_usaha, kbli_awal, kategori_awal, kbli_final, kategori_final, status_verifikasi, alasan, changed_by_name, changed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14::timestamptz, NOW()))`,
        [
          String(r.id),
          SATKER_CODE,
          String(r.row_key || ""),
          String(r.assignment_id || ""),
          String(r.index1 || ""),
          String(r.nama_usaha || ""),
          String(r.kbli_awal || ""),
          String(r.kategori_awal || ""),
          String(r.kbli_final || ""),
          String(r.kategori_final || ""),
          String(r.status_verifikasi || "Sudah Verifikasi"),
          String(r.alasan || ""),
          String(r.changed_by_name || `Tim ${SATKER_CODE}`),
          r.changed_at || null,
        ]
      );
    }

    for (const r of t.export_batches || []) {
      await client.query(
        `INSERT INTO export_batches (id, satker, file_kind, batch_number, status, superseded_by_batch_no, file_name, row_count, summary_json, downloaded_by_name, downloaded_at, confirmed_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, COALESCE($11::timestamptz, NOW()), $12::timestamptz, COALESCE($13::timestamptz, NOW()))`,
        [
          String(r.id),
          SATKER_CODE,
          String(r.file_kind || ""),
          Number(r.batch_number || 0),
          String(r.status || "MENUNGGU_DISETOR"),
          r.superseded_by_batch_no === null || r.superseded_by_batch_no === undefined ? null : Number(r.superseded_by_batch_no),
          String(r.file_name || ""),
          Number(r.row_count || 0),
          JSON.stringify(r.summary_json ?? {}),
          String(r.downloaded_by_name || `Tim ${SATKER_CODE}`),
          r.downloaded_at || null,
          r.confirmed_at || null,
          r.updated_at || null,
        ]
      );
    }

    for (const r of t.export_batch_items || []) {
      await client.query(
        `INSERT INTO export_batch_items (id, batch_id, satker, file_kind, item_key, actor_name, marker_status, content_hash, snapshot_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
        [
          String(r.id),
          String(r.batch_id),
          SATKER_CODE,
          String(r.file_kind || ""),
          String(r.item_key || ""),
          String(r.actor_name || `Tim ${SATKER_CODE}`),
          String(r.marker_status || "BARU"),
          String(r.content_hash || ""),
          JSON.stringify(r.snapshot_json ?? {}),
        ]
      );
    }

    for (const r of t.sync_logs || []) {
      await client.query(
        `INSERT INTO sync_logs (id, satker, action_type, summary, actor_name, created_at)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()))`,
        [
          String(r.id),
          SATKER_CODE,
          String(r.action_type || "update"),
          String(r.summary || ""),
          String(r.actor_name || `Tim ${SATKER_CODE}`),
          r.created_at || null,
        ]
      );
    }

    const restoredCounts = summarizeBackupCounts(t);

    if (recordLog) {
      await appendSyncLog(client, {
        actionType: "restore_backup",
        summary: `Pulihkan database dari snapshot (${valid.created_at}): KBLI ${restoredCounts.kbli_decisions}, Konfirmasi ${restoredCounts.konfirmasi_drafts}, IPAS ${restoredCounts.ipas_drafts}, File Sumber ${restoredCounts.source_files}`,
        actorName: actor,
      });
    }

    return {
      ok: true,
      satker: SATKER_CODE,
      snapshot_created_at: valid.created_at,
      restored_at: new Date().toISOString(),
      counts: restoredCounts,
      reparse_timings_ms: {
        total_ms: totalReparseMs,
        by_slot: reparseBySlotMs,
      },
    };
  };

  if (clientOverride) {
    return run(clientOverride);
  }
  return withTransaction(run);
}

