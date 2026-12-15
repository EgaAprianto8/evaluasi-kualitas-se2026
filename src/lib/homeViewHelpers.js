/** Pure presentation view-model builders for Beranda summary blocks (zero business logic changes). */

import { buildAccountTableModel, isSystemOrTestActor } from "./monitorAccountTable.js";
import { buildProgressMonitor } from "./monitorStats.js";
import { groupConsecutiveLogs } from "./monitorViewHelpers.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns true when no backup exists or the latest backup is older than 1 day (24h). */
export function isBackupStaleOrMissing(lastBackup, nowMs = Date.now()) {
  const backupMs = lastBackup?.created_at ? new Date(lastBackup.created_at).getTime() : NaN;
  if (!Number.isFinite(backupMs)) return true;
  return nowMs - backupMs > DAY_MS;
}

/** Builds KBLI team progress + non-system/non-test active operator rows for Beranda. */
export function buildHomeTeamProgress({
  teamActors = [],
  currentActor = "",
  kbliRecords = [],
  kbliDecisions = {},
  konfirmasiDrafts = [],
  ipasDrafts = [],
  ipasResultFiles = [],
  syncLogs = [],
  kbliTotalOverride = null,
} = {}) {
  const monitor = buildProgressMonitor({
    teamActors,
    currentActor,
    kbliRecords,
    kbliDecisions,
    konfirmasiDrafts,
    ipasDrafts,
    ipasResultFiles,
    syncLogs,
  });

  const tableModel = buildAccountTableModel(monitor.actors, {
    sortBy: "kbli_total",
    sortDir: "desc",
  });

  // Hide BOTH internal system accounts AND test/dummy accounts in Beranda summary
  const operators = (tableModel.visibleRows || []).filter((a) => !isSystemOrTestActor(a.name));
  const totalKbli =
    kbliTotalOverride !== null ? Number(kbliTotalOverride || 0) : Number(monitor.overview?.kbli_total || 0);
  const checkedKbli = Number(monitor.overview?.kbli_reviewed || 0);
  const excelKbli = Number(monitor.overview?.kbli_excel_reviewed || 0);
  const combinedCheckedKbli = checkedKbli + excelKbli;
  const pct = totalKbli > 0 ? Math.min(100, Math.round((checkedKbli / totalKbli) * 1000) / 10) : 0;
  const combinedPct = totalKbli > 0 ? Math.min(100, Math.round((combinedCheckedKbli / totalKbli) * 1000) / 10) : 0;

  return {
    checkedKbli,
    excelKbli,
    combinedCheckedKbli,
    totalKbli,
    pct,
    combinedPct,
    operators,
  };
}

/** Groups consecutive identical logs within 5 minutes and caps to top `limit` (5) entries. */
export function buildHomeRecentLogs(syncLogs = [], limit = 5) {
  return groupConsecutiveLogs(syncLogs || []).slice(0, Math.max(0, limit));
}
