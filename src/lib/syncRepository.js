/** Lakebase Postgres repository for synced SE2026 sources, team decisions, drafts, and activity logs. */

import { query, withTransaction } from "./db.js";
import { ensureDbSchema } from "./dbSchema.js";
import { SATKER_CODE, SATKER_NAME } from "./engines/constants.js";
import {
  buildEmptyInputsMeta,
  computeExistingKonfirmasiPairs,
  computeVerifiedKbliKeys,
  makeSyncId,
  normalizeActorName,
} from "./syncState.js";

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

async function bulkInsertKonfirmasiDrafts(client, items, actorName) {
  if (!items || items.length === 0) return;
  const actor = normalizeActorName(actorName);
  await client.query(
    `INSERT INTO konfirmasi_drafts (
      id, satker, source, source_key, target_sheet, kab_kota, kecamatan, desa,
      sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm,
      variabel, deskripsi, nilai_asal, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli,
      updated_by_name, updated_at
    )
    SELECT * FROM UNNEST(
      $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
      $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[], $15::text[],
      $16::text[], $17::text[], $18::jsonb[], $19::jsonb[], $20::text[], $21::text[], $22::text[], $23::text[],
      $24::text[]
    ) AS t(
      id, satker, source, source_key, target_sheet, kab_kota, kecamatan, desa,
      sls, sub_sls, id_assignment, index_1, code_identity, nama_usaha, ub_umkm,
      variabel, deskripsi, nilai_asal, nilai_usulan, tindak_lanjut, keterangan, kategori, kbli,
      updated_by_name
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
      updated_by_name = EXCLUDED.updated_by_name,
      updated_at = NOW()`,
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
      items.map((d) => normalizeActorName(d.updated_by_name || actor)),
    ]
  );
}

async function bulkInsertKbliDecisions(client, entries, actorName) {
  if (!entries || entries.length === 0) return;
  const actor = normalizeActorName(actorName);
  await client.query(
    `INSERT INTO kbli_decisions (
      row_key, satker, assignment_id, index1, status_verifikasi, kategori_final,
      kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet,
      updated_by_name, updated_at
    )
    SELECT * FROM UNNEST(
      $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
      $7::text[], $8::text[], $9::text[], $10::boolean[], $11::text[], $12::text[]
    ) AS t(
      row_key, satker, assignment_id, index1, status_verifikasi, kategori_final,
      kbli_final, remark_code, alasan, sync_konfirmasi, target_sheet, updated_by_name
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
      updated_by_name = EXCLUDED.updated_by_name,
      updated_at = NOW()`,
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
      entries.map((d) => normalizeActorName(d.updated_by_name || actor)),
    ]
  );
}

/** Fetches parsed source datasets + metadata (omitting file_bytes for zero wasted egress) and team decisions. */
export async function getWorkspaceState() {
  await ensureDbSchema();

  const [sourceRes, statusRes, kbliRes, ekstrimRes, konfRes, ipasRes, logsRes] = await Promise.all([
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
              updated_by_name, updated_at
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
              updated_by_name, updated_at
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
      `SELECT id, action_type, summary, actor_name, created_at
       FROM sync_logs
       WHERE satker = $1
       ORDER BY created_at DESC
       LIMIT 30`,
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

  const konfirmasiDrafts = konfRes.rows.map((r) => ({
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
    updated_by_name: r.updated_by_name || `Tim ${SATKER_CODE}`,
    updated_at: toIsoOrNull(r.updated_at),
  }));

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

  return {
    db_connected: true,
    satker: SATKER_CODE,
    inputs,
    datasets,
    kbli_decisions: kbliDecisions,
    ekstrim_decisions: ekstrimDecisions,
    konfirmasi_drafts: konfirmasiDrafts,
    ipas_drafts: ipasDrafts,
    source_sync_status: sourceSyncStatus,
    sync_logs: syncLogs,
    last_source_sync: lastSourceSync,
    last_decision_sync: lastDecisionSync,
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
      const verifiedKeys = Array.from(computeVerifiedKbliKeys(parsed));
      if (verifiedKeys.length > 0) {
        const delRes = await client.query(
          `DELETE FROM kbli_decisions
           WHERE satker = $1 AND row_key = ANY($2::text[])`,
          [SATKER_CODE, verifiedKeys]
        );
        removedKbli = delRes.rowCount || 0;
      }
    }

    if (slot === "konfirmasi") {
      const pairs = Array.from(computeExistingKonfirmasiPairs(parsed));
      if (pairs.length > 0) {
        const delRes = await client.query(
          `DELETE FROM konfirmasi_drafts
           WHERE satker = $1
             AND id_assignment <> ''
             AND variabel <> ''
             AND LOWER(TRIM(id_assignment) || '|' || TRIM(variabel)) = ANY($2::text[])`,
          [SATKER_CODE, pairs]
        );
        removedKonfirmasi = delRes.rowCount || 0;
      }
    }

    const totalCleaned = removedKbli + removedKonfirmasi;
    const deltaSummary = sameHash
      ? `File identik dengan versi sebelumnya (${rowCount} baris)`
      : totalCleaned > 0
        ? `Diperbarui (${rowCount} baris, ${totalCleaned} item selesai dibersihkan)`
        : `Diperbarui (${rowCount} baris)`;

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

export async function upsertKbliDecisionsBatch({
  decisions = [],
  konfirmasiDrafts = [],
  deleteKonfSourceKeys = [],
  actorName,
  actionLabel,
}) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    await bulkInsertKbliDecisions(client, decisions, actor);

    const keysToDelete = Array.from(
      new Set([
        ...(deleteKonfSourceKeys || []),
        ...konfirmasiDrafts.map((d) => d.source_key).filter(Boolean),
      ])
    );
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
         WHERE satker = $1 AND status_verifikasi = 'Sudah Verifikasi (Tetap)'
         RETURNING row_key`,
        [SATKER_CODE]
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
      const del = await client.query(`DELETE FROM kbli_decisions WHERE satker = $1`, [SATKER_CODE]);
      deletedCount = del.rowCount || 0;
      await client.query(`DELETE FROM konfirmasi_drafts WHERE satker = $1 AND source = 'kbli'`, [SATKER_CODE]);
      label = `Reset seluruh ${deletedCount} keputusan KBLI`;
    } else if (keyList.length > 0) {
      const del = await client.query(
        `DELETE FROM kbli_decisions WHERE satker = $1 AND row_key = ANY($2::text[])`,
        [SATKER_CODE, keyList]
      );
      deletedCount = del.rowCount || 0;
      await client.query(
        `DELETE FROM konfirmasi_drafts WHERE satker = $1 AND source = 'kbli' AND source_key = ANY($2::text[])`,
        [SATKER_CODE, keyList]
      );
      label = `Batalkan keputusan KBLI (${deletedCount} usaha)`;
    }

    await appendSyncLog(client, {
      actionType: "kbli",
      summary: label || "Batalkan keputusan KBLI",
      actorName: actor,
    });
    return { deleted: deletedCount, updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function upsertKonfirmasiDraftsBatchDb({ items = [], actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    await bulkInsertKonfirmasiDrafts(client, items, actor);
    await appendSyncLog(client, {
      actionType: "konfirmasi",
      summary: `Simpan ${items.length} draft Konfirmasi Data`,
      actorName: actor,
    });
    return { updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function deleteKonfirmasiDraftDb({ id, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const res = await client.query(
      `DELETE FROM konfirmasi_drafts WHERE id = $1 AND satker = $2 RETURNING nama_usaha, variabel`,
      [id, SATKER_CODE]
    );
    const label = res.rows[0]?.nama_usaha ? ` (${res.rows[0].nama_usaha})` : "";
    await appendSyncLog(client, {
      actionType: "konfirmasi",
      summary: `Hapus draft konfirmasi${label}`,
      actorName: actor,
    });
    return { deleted: res.rowCount || 0, updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function addIpasDraftDb({ draft, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName || draft?.nama);
  const satker = String(draft?.satker || SATKER_CODE).trim();
  const rule = String(draft?.rule || "").trim();
  if (!rule) {
    const err = new Error("Syarat filter IPAS tidak boleh kosong.");
    err.statusCode = 400;
    throw err;
  }

  return withTransaction(async (client) => {
    const dup = await client.query(
      `SELECT id FROM ipas_drafts WHERE satker = $1 AND rule = $2 LIMIT 1`,
      [satker, rule]
    );
    if (dup.rowCount > 0) {
      const err = new Error("Permintaan dengan syarat filter ini sudah ada di antrean.");
      err.statusCode = 409;
      throw err;
    }

    const id = String(draft?.id || makeSyncId("ipas"));
    const nama = String(draft?.nama || actor).trim() || actor;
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

export async function deleteIpasDraftDb({ id, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    const res = await client.query(
      `DELETE FROM ipas_drafts WHERE id = $1 AND satker = $2 RETURNING deskripsi`,
      [id, SATKER_CODE]
    );
    await appendSyncLog(client, {
      actionType: "ipas",
      summary: `Hapus permintaan IPAS${res.rows[0]?.deskripsi ? `: ${res.rows[0].deskripsi.slice(0, 50)}` : ""}`,
      actorName: actor,
    });
    return { deleted: res.rowCount || 0, updated_at: new Date().toISOString(), actor_name: actor };
  });
}

export async function upsertEkstrimDecisionDb({ rowKey, payload, actorName }) {
  await ensureDbSchema();
  const actor = normalizeActorName(actorName);
  return withTransaction(async (client) => {
    await client.query(
      `INSERT INTO ekstrim_decisions (row_key, satker, payload, updated_by_name, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, NOW())
       ON CONFLICT (row_key) DO UPDATE SET
         payload = EXCLUDED.payload,
         updated_by_name = EXCLUDED.updated_by_name,
         updated_at = NOW()`,
      [String(rowKey), SATKER_CODE, JSON.stringify(payload || {}), actor]
    );
    await appendSyncLog(client, {
      actionType: "ekstrim",
      summary: `Simpan penyesuaian data ekstrim (${rowKey})`,
      actorName: actor,
    });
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

  return withTransaction(async (client) => {
    if (action === "reset" || action === "replace") {
      await client.query(`DELETE FROM kbli_decisions WHERE satker = $1`, [SATKER_CODE]);
      await client.query(`DELETE FROM ekstrim_decisions WHERE satker = $1`, [SATKER_CODE]);
      await client.query(`DELETE FROM konfirmasi_drafts WHERE satker = $1`, [SATKER_CODE]);
      await client.query(`DELETE FROM ipas_drafts WHERE satker = $1`, [SATKER_CODE]);
    }

    if (action === "replace" || action === "merge") {
      const kbliEntries = Object.entries(kbliDecisions || {}).map(([rowKey, dec]) => ({
        row_key: rowKey,
        ...(dec || {}),
      }));
      await bulkInsertKbliDecisions(client, kbliEntries, actor);

      const eksEntries = Object.entries(ekstrimDecisions || {});
      for (const [rk, payload] of eksEntries) {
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
            String(ip.nama || actor),
            String(ip.deskripsi || ""),
            String(ip.variabel || "semua variabel"),
            rule,
            normalizeActorName(ip.created_by_name || actor),
          ]
        );
      }
    }

    const msgMap = {
      reset: "Mengosongkan progres kerja tim di Neon",
      replace: `Menimpa progres Neon (${Object.keys(kbliDecisions || {}).length} KBLI, ${(konfirmasiDrafts || []).length} konfirmasi)`,
      merge: `Menggabungkan progres ke Neon (${Object.keys(kbliDecisions || {}).length} KBLI, ${(konfirmasiDrafts || []).length} konfirmasi)`,
    };

    await appendSyncLog(client, {
      actionType: "workspace",
      summary: msgMap[action] || "Sinkronisasi progres tim",
      actorName: actor,
    });

    return { ok: true, updated_at: new Date().toISOString(), actor_name: actor };
  });
}
