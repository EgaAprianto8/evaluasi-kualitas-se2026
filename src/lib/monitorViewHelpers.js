/** Pure view helpers for Monitor Progress tabs, quick activity chips, and consecutive log grouping. */

import { cleanActorName, isSameActor } from "./syncState.js";

export const VALID_MONITOR_TABS = new Set(["akun", "kategori", "riwayat"]);

export const LOG_QUICK_CHIPS = [
  { key: "", label: "Semua" },
  { key: "kbli", label: "Cek KBLI" },
  { key: "konfirmasi", label: "Konfirmasi" },
  { key: "ipas", label: "IPAS" },
  { key: "batch", label: "Unduh/Batch" },
  { key: "upload", label: "Upload" },
];

export function normalizeMonitorTab(raw) {
  const val = String(raw || "").trim().toLowerCase();
  return VALID_MONITOR_TABS.has(val) ? val : "akun";
}

export function isBatchActivityLog(log) {
  if (!log) return false;
  if (log.action_type === "batch") return true;
  return /^(unduh setor|konfirmasi disetor|batalkan batch)/i.test(String(log.summary || "").trim());
}

export function matchesLogQuickChip(log, chipKey) {
  if (!chipKey) return true;
  if (!log) return false;
  const type = String(log.action_type || "").toLowerCase();
  const isBatch = isBatchActivityLog(log);

  if (chipKey === "batch") return isBatch;
  if (chipKey === "upload") return type === "source_sync" || type === "ipas_result";
  if (chipKey === "kbli") return type === "kbli" && !isBatch;
  if (chipKey === "konfirmasi") return (type === "konfirmasi" || type === "ekstrim") && !isBatch;
  if (chipKey === "ipas") return type === "ipas" && !isBatch;
  return true;
}

function parseTimestampMs(iso) {
  if (!iso) return NaN;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function sameLogActor(a, b) {
  if (isSameActor(a, b)) return true;
  return cleanActorName(a).toLowerCase() === cleanActorName(b).toLowerCase();
}

/**
 * Merges consecutive identical logs (same action_type, actor, and summary with < 5 min gap)
 * into a single expandable group with `count`.
 */
export function groupConsecutiveLogs(logs = [], windowMs = 5 * 60 * 1000) {
  const groups = [];
  for (let i = 0; i < (logs || []).length; i += 1) {
    const curr = logs[i];
    if (!curr) continue;
    const prevGroup = groups[groups.length - 1];
    const prevItem = prevGroup ? prevGroup.items[prevGroup.items.length - 1] : null;

    let canMerge = false;
    if (prevItem) {
      const sameType = String(curr.action_type || "") === String(prevItem.action_type || "");
      const sameActor = sameLogActor(curr.actor_name, prevItem.actor_name);
      const sameSummary = String(curr.summary || "").trim() === String(prevItem.summary || "").trim();
      if (sameType && sameActor && sameSummary) {
        const currMs = parseTimestampMs(curr.created_at);
        const prevMs = parseTimestampMs(prevItem.created_at);
        if (Number.isFinite(currMs) && Number.isFinite(prevMs) && Math.abs(prevMs - currMs) < windowMs) {
          canMerge = true;
        }
      }
    }

    if (canMerge) {
      prevGroup.items.push(curr);
      prevGroup.count = prevGroup.items.length;
    } else {
      groups.push({
        key: String(curr.id || `grp-${i}`),
        primary: curr,
        items: [curr],
        count: 1,
      });
    }
  }
  return groups;
}
