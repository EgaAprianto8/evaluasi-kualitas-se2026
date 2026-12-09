/** View-model helpers for the expandable Monitor Progress account table (presentation-only). */

import { isSameActor, cleanActorName } from "./syncState.js";

function isoTimeMs(iso) {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** Identifies internal system accounts (Sync, Tim 3206, System/Sistem) hidden by default. */
export function isSystemActor(name) {
  const cleaned = cleanActorName(name).toLowerCase();
  if (!cleaned) return true;
  if (cleaned.startsWith("sync")) return true;
  if (/^tim(?:\b|[\s_-\d])/.test(cleaned)) return true;
  if (/^(?:system|sistem)(?:\b|[\s_-\d])/.test(cleaned)) return true;
  return false;
}

/** Identifies test/dummy operator accounts kept visible until cleaned from database. */
export function isTestOrDummyActor(name) {
  const cleaned = cleanActorName(name).toLowerCase();
  if (!cleaned) return false;
  if (cleaned.startsWith("dummy")) return true;
  if (/^(?:test|uji)(?:\b|[\s_-\d])/.test(cleaned)) return true;
  return false;
}

/** Backward-compatible check for either internal system or test/dummy account names. */
export function isSystemOrTestActor(name) {
  return isSystemActor(name) || isTestOrDummyActor(name);
}

/** True when an account has at least one recorded action or synced output. */
export function hasActorActivity(actor) {
  if (!actor) return false;
  return (
    (Number(actor.kbli_total) || 0) > 0 ||
    (Number(actor.konfirmasi_total) || 0) > 0 ||
    (Number(actor.ipas_drafts_count) || 0) > 0 ||
    (Number(actor.ipas_uploads_count) || 0) > 0 ||
    (Number(actor.source_uploads_count) || 0) > 0 ||
    (Number(actor.logs_count) || 0) > 0
  );
}

/** Combined file upload count shown in the Upload column. */
export function getActorUploadTotal(actor) {
  return (Number(actor?.ipas_uploads_count) || 0) + (Number(actor?.source_uploads_count) || 0);
}

const NUMERIC_SORT_KEYS = new Set([
  "kbli_total",
  "kbli_changed",
  "kbli_kept",
  "konfirmasi_total",
  "konfirmasi_ekstrim",
  "ipas_drafts_count",
  "upload_total",
]);

/** Sorts account rows by any numeric column, last_activity_at (default newest first), or name. */
export function sortActorRows(rows = [], sortBy = "last_activity_at", sortDir = "desc") {
  const factor = sortDir === "asc" ? 1 : -1;
  return [...(rows || [])].sort((a, b) => {
    let cmp = 0;
    if (sortBy === "name") {
      cmp = String(a?.name || "").localeCompare(String(b?.name || ""), "id", { sensitivity: "base" });
    } else if (NUMERIC_SORT_KEYS.has(sortBy)) {
      const av = sortBy === "upload_total" ? getActorUploadTotal(a) : Number(a?.[sortBy]) || 0;
      const bv = sortBy === "upload_total" ? getActorUploadTotal(b) : Number(b?.[sortBy]) || 0;
      cmp = av - bv;
    } else {
      cmp = isoTimeMs(a?.last_activity_at) - isoTimeMs(b?.last_activity_at);
    }

    if (cmp !== 0) return cmp * factor;

    const timeTie = isoTimeMs(b?.last_activity_at) - isoTimeMs(a?.last_activity_at);
    if (timeTie !== 0) return timeTie;
    const kbliTie = (Number(b?.kbli_total) || 0) - (Number(a?.kbli_total) || 0);
    if (kbliTie !== 0) return kbliTie;
    return String(a?.name || "").localeCompare(String(b?.name || ""), "id", { sensitivity: "base" });
  });
}

/** Caps displayed category chips to at most `maxVisible` plus an overflow "+N" count. */
export function formatCategoryChips(categories = [], maxVisible = 3) {
  const list = Array.isArray(categories) ? categories : [];
  const limit = Math.max(0, maxVisible);
  return {
    visible: list.slice(0, limit),
    overflowCount: Math.max(0, list.length - limit),
  };
}

/**
 * Builds filtered/sorted rows and team totals:
 * - Hides internal system accounts (`Sync`, `Tim`, `System`) & zero-activity accounts.
 * - Keeps active dummy/test accounts visible until removed from the database.
 */
export function buildAccountTableModel(
  actors = [],
  {
    actorFilter = "",
    sortBy = "last_activity_at",
    sortDir = "desc",
  } = {}
) {
  const enriched = (actors || []).map((a) => ({
    ...a,
    is_system_actor: isSystemActor(a?.name),
    is_test_actor: isTestOrDummyActor(a?.name),
    has_activity: hasActorActivity(a),
    upload_total: getActorUploadTotal(a),
  }));

  const visibleActivePool = enriched.filter((a) => a.has_activity && !a.is_system_actor);
  const hiddenSystemActors = enriched.filter((a) => a.has_activity && a.is_system_actor);
  const inactiveActors = enriched.filter((a) => !a.has_activity);

  const teamTotals = visibleActivePool.reduce(
    (acc, a) => {
      acc.kbli_total += Number(a.kbli_total) || 0;
      acc.kbli_changed += Number(a.kbli_changed) || 0;
      acc.kbli_kept += Number(a.kbli_kept) || 0;
      acc.konfirmasi_total += Number(a.konfirmasi_total) || 0;
      acc.konfirmasi_ekstrim += Number(a.konfirmasi_ekstrim) || 0;
      acc.ipas_drafts_count += Number(a.ipas_drafts_count) || 0;
      acc.upload_total += Number(a.upload_total) || 0;
      return acc;
    },
    {
      account_count: visibleActivePool.length,
      kbli_total: 0,
      kbli_changed: 0,
      kbli_kept: 0,
      konfirmasi_total: 0,
      konfirmasi_ekstrim: 0,
      ipas_drafts_count: 0,
      upload_total: 0,
    }
  );

  const baseVisible = enriched.filter((a) => {
    const isSelectedFilter = Boolean(actorFilter && isSameActor(a.name, actorFilter));
    if (isSelectedFilter) return true;
    return a.has_activity && !a.is_system_actor;
  });

  const filtered = actorFilter
    ? baseVisible.filter((a) => isSameActor(a.name, actorFilter))
    : baseVisible;

  const visibleRows = sortActorRows(filtered, sortBy, sortDir);

  return {
    visibleRows,
    dropdownActors: sortActorRows(visibleActivePool, "name", "asc"),
    totalVisibleCount: visibleActivePool.length,
    hiddenSystemCount: hiddenSystemActors.length,
    hiddenInactiveCount: inactiveActors.length,
    teamTotals,
  };
}
