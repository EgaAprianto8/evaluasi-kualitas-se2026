#!/usr/bin/env node
/**
 * Skrip CLI "Pulihkan dari cadangan" untuk SE2026 Satker 3206.
 * Penggunaan:
 *   node scripts/pulihkan-cadangan.mjs <path-ke-file-snapshot.json> [--actor "Nama Petugas"] [--dry-run]
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createDirectClient } from "../src/lib/db.js";
import { BACKUP_TABLE_NAMES, validateBackupSnapshot } from "../src/lib/backupSnapshot.js";
import { SATKER_CODE } from "../src/lib/engines/constants.js";
import { restoreBackupSnapshotDb } from "../src/lib/syncRepository.js";

function loadLocalEnvIfNeeded() {
  if (process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED) return;
  for (const fname of [".env.local", ".env"]) {
    const fpath = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(fpath)) continue;
    const lines = fs.readFileSync(fpath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
    if (process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED) return;
  }
}

function parseCliArgs(argv) {
  let filePath = "";
  let actorName = `Tim ${SATKER_CODE}`;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--actor" && argv[i + 1]) {
      actorName = argv[i + 1];
      i += 1;
    } else if (a === "--dry-run") {
      dryRun = true;
    } else if (!a.startsWith("-") && !filePath) {
      filePath = a;
    }
  }
  return { filePath, actorName, dryRun };
}

async function queryDbRowCounts(client) {
  const counts = {};
  for (const tbl of BACKUP_TABLE_NAMES) {
    const res = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${tbl} WHERE satker = $1`, [SATKER_CODE]);
    counts[tbl] = Number(res.rows[0]?.cnt || 0);
  }
  return counts;
}

async function main() {
  const { filePath, actorName, dryRun } = parseCliArgs(process.argv.slice(2));
  if (!filePath) {
    console.error('Penggunaan: node scripts/pulihkan-cadangan.mjs <file-snapshot.json> [--actor "Nama"] [--dry-run]');
    process.exit(1);
  }

  const absPath = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(absPath)) {
    console.error(`File cadangan tidak ditemukan: ${absPath}`);
    process.exit(1);
  }

  const rawBytes = fs.readFileSync(absPath);
  const isGz = absPath.toLowerCase().endsWith(".gz") || (rawBytes.length >= 2 && rawBytes[0] === 0x1f && rawBytes[1] === 0x8b);
  const jsonText = (isGz ? zlib.gunzipSync(rawBytes) : rawBytes).toString("utf8");
  const rawJson = JSON.parse(jsonText);
  const snapshot = validateBackupSnapshot(rawJson);

  console.log(`Snapshot valid: satker=${snapshot.satker}, dibuat=${snapshot.created_at}, oleh=${snapshot.created_by_name}`);
  console.log("Jumlah baris dalam snapshot:", JSON.stringify(snapshot.counts));

  if (dryRun) {
    console.log("Mode --dry-run selesai. Tidak ada perubahan pada database.");
    return;
  }

  loadLocalEnvIfNeeded();
  const client = createDirectClient();
  await client.connect();
  try {
    await client.query("BEGIN");
    const result = await restoreBackupSnapshotDb({ snapshot, actorName, recordLog: true }, client);
    const dbCounts = await queryDbRowCounts(client);
    await client.query("COMMIT");

    console.log("Pemulihan berhasil diselesaikan pada:", result.restored_at);
    console.log("Perbandingan jumlah baris (snapshot vs database setelah pulihkan):");
    for (const tbl of BACKUP_TABLE_NAMES) {
      const snapCnt = Number(snapshot.counts?.[tbl] ?? snapshot.tables?.[tbl]?.length ?? 0);
      const dbCnt = Number(dbCounts[tbl] ?? 0);
      console.log(`  - ${tbl}: snapshot=${snapCnt}, database=${dbCnt}`);
    }
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Pemulihan gagal dan transaksi di-rollback:", err?.message || err);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

main();
