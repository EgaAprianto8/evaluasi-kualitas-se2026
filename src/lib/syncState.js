/** Shared pure helpers for team actor naming, slot validation, and Excel delta pruning. */

import { INPUT_SLOT_LABELS, SATKER_CODE } from "./engines/constants.js";

export const VALID_SLOTS = new Set(Object.keys(INPUT_SLOT_LABELS));
export const DEFAULT_ACTOR_NAME = `Tim ${SATKER_CODE}`;

/** Sanitizes free-text account holder / operator name without falling back to default. */
export function cleanActorName(raw) {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** Sanitizes free-text account holder / operator name with zero strict rules. */
export function normalizeActorName(raw) {
  return cleanActorName(raw) || DEFAULT_ACTOR_NAME;
}

export function isSameActor(a, b) {
  const ca = cleanActorName(a).toLowerCase();
  const cb = cleanActorName(b).toLowerCase();
  return Boolean(ca && cb && ca === cb);
}

/** Checks if candidateName duplicates any existing actor (case-insensitive, trimmed). */
export function isDuplicateActorName(teamActors = [], candidateName = "", excludeName = "") {
  const cand = cleanActorName(candidateName).toLowerCase();
  if (!cand) return false;
  const excl = cleanActorName(excludeName).toLowerCase();
  return (teamActors || []).some((m) => {
    const existing = cleanActorName(typeof m === "string" ? m : m?.name).toLowerCase();
    return Boolean(existing && existing !== excl && existing === cand);
  });
}

/** Places active actor first (for sticky top row) and sorts remaining actors alphabetically. */
export function sortAndFilterTeamActors(teamActors = [], activeActorName = "", searchQuery = "") {
  const activeLower = cleanActorName(activeActorName).toLowerCase();
  const q = cleanActorName(searchQuery).toLowerCase();

  const sorted = [...(teamActors || [])].sort((a, b) => {
    const aName = String(a?.name || "").trim();
    const bName = String(b?.name || "").trim();
    const aActive = Boolean(activeLower && aName.toLowerCase() === activeLower);
    const bActive = Boolean(activeLower && bName.toLowerCase() === activeLower);
    if (aActive && !bActive) return -1;
    if (!aActive && bActive) return 1;
    return aName.localeCompare(bName, "id", { sensitivity: "base" });
  });

  if (!q) return sorted;
  return sorted.filter((m) => String(m?.name || "").toLowerCase().includes(q));
}

/** True when a record belongs to another specific team member (unclaimed/default rows stay editable). */
export function isOwnedByOtherActor(ownerName, currentActor) {
  const owner = cleanActorName(ownerName);
  if (!owner || owner.toLowerCase() === DEFAULT_ACTOR_NAME.toLowerCase()) {
    return false;
  }
  const me = cleanActorName(currentActor);
  if (!me || me.toLowerCase() === DEFAULT_ACTOR_NAME.toLowerCase()) {
    return true;
  }
  return owner.toLowerCase() !== me.toLowerCase();
}

export function isValidSlot(slot) {
  return VALID_SLOTS.has(String(slot || "").trim());
}

export function makeSyncId(prefix = "id") {
  const token =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
      : `${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}_${token}`;
}

export function buildEmptyInputsMeta() {
  return Object.fromEntries(
    Object.keys(INPUT_SLOT_LABELS).map((k) => [k, { name: "-", exists: false, lastModified: null }])
  );
}

export function isKbliExcelVerified(rec) {
  return Boolean(rec?.kbli_final_excel || (rec?.status_excel && rec.status_excel !== "Belum Verifikasi"));
}

export function buildKbliExcelSettledMap(parsedKbli) {
  const settledMap = new Map();
  for (const r of parsedKbli?.records || []) {
    if (!isKbliExcelVerified(r) || !r?.row_key) continue;
    const katFinal = String(r.kategori_final_excel || r.kategori_asal || "").trim();
    const kbliFinal = String(r.kbli_final_excel || r.kbli_asal || "").trim();
    const katAsal = String(r.kategori_asal || "").trim();
    const kbliAsal = String(r.kbli_asal || "").trim();
    const isSame = Boolean(kbliFinal && kbliFinal === kbliAsal && katFinal === katAsal);
    settledMap.set(String(r.row_key), {
      kategori_final: katFinal,
      kbli_final: kbliFinal,
      status_verifikasi: isSame ? "Sudah Verifikasi (Tetap)" : "Sudah Verifikasi (Usulan)",
      remark_code: isSame ? "#DC_00" : "#DC_01",
    });
  }
  return settledMap;
}

export function computeVerifiedKbliKeys(parsedKbli) {
  return new Set(buildKbliExcelSettledMap(parsedKbli).keys());
}

export function computeExistingKonfirmasiPairs(parsedKonf) {
  const pairSet = new Set();
  for (const k of parsedKonf?.existing_keys || []) {
    const clean = String(k || "").trim().toLowerCase();
    if (clean) pairSet.add(clean);
  }
  return pairSet;
}

/** Marks overlapping KBLI/Konfirmasi work as settled_in_excel when newer Excel already settles rows, preserving per-actor attribution. */
export function filterDecisionsAgainstSourceDelta({
  kbliDecisions = {},
  konfirmasiDrafts = [],
  parsedKbli = null,
  parsedKonf = null,
}) {
  const nextKbli = { ...(kbliDecisions || {}) };
  let removedKbli = 0;
  if (parsedKbli?.records) {
    const settledMap = buildKbliExcelSettledMap(parsedKbli);
    for (const [k, dec] of Object.entries(nextKbli)) {
      const excelInfo = settledMap.get(k);
      if (excelInfo) {
        nextKbli[k] = {
          ...(dec || {}),
          settled_in_excel: true,
          kategori_final: excelInfo.kategori_final || dec?.kategori_final || "",
          kbli_final: excelInfo.kbli_final || dec?.kbli_final || "",
          status_verifikasi: excelInfo.status_verifikasi,
          remark_code: excelInfo.remark_code,
          sync_konfirmasi: false,
        };
        removedKbli += 1;
      } else if (dec?.settled_in_excel) {
        nextKbli[k] = { ...dec, settled_in_excel: false };
      }
    }
  }

  let nextKonf = [...(konfirmasiDrafts || [])];
  let removedKonfirmasi = 0;
  if (parsedKonf?.existing_keys) {
    const pairSet = computeExistingKonfirmasiPairs(parsedKonf);
    nextKonf = nextKonf.map((d) => {
      const aid = String(d?.id_assignment || "").trim();
      const v = String(d?.variabel || "").trim();
      if (aid && v && pairSet.size > 0 && pairSet.has(`${aid}|${v}`.toLowerCase())) {
        removedKonfirmasi += 1;
        return { ...d, settled_in_excel: true };
      }
      if (d?.settled_in_excel) {
        return { ...d, settled_in_excel: false };
      }
      return d;
    });
  }

  return {
    kbliDecisions: nextKbli,
    konfirmasiDrafts: nextKonf,
    removedKbli,
    removedKonfirmasi,
  };
}

/** Counts checked KBLI rows matching the currently loaded KBLI file (prevents orphan inflation across DB updates). */
export function countActiveKbliReviewed(kbliRecords = [], kbliDecisions = {}) {
  const recs = Array.isArray(kbliRecords) ? kbliRecords : [];
  if (recs.length === 0) return Object.keys(kbliDecisions || {}).length;
  let count = 0;
  for (const r of recs) {
    if (r?.row_key && kbliDecisions?.[r.row_key]) count += 1;
  }
  return count;
}

/** Applies draft deletion cleanly across konfirmasiDrafts, kbliDecisions, and ekstrimDecisions with ownership checks. */
export function removeDraftFromLocalState({
  id,
  actorName,
  konfirmasiDrafts = [],
  kbliDecisions = {},
  ekstrimDecisions = {},
}) {
  const actor = normalizeActorName(actorName);
  const target = (konfirmasiDrafts || []).find((d) => d.id === id);
  if (target && isOwnedByOtherActor(target.updated_by_name, actor)) {
    return {
      ok: false,
      reason: `Draft konfirmasi ini dibuat oleh ${target.updated_by_name} dan hanya bisa dihapus olehnya.`,
      konfirmasiDrafts,
      kbliDecisions,
      ekstrimDecisions,
      canceledKbli: false,
      canceledEkstrim: false,
    };
  }

  const nextKonf = (konfirmasiDrafts || []).filter((d) => d.id !== id);
  let nextKbli = kbliDecisions || {};
  let canceledKbli = false;
  let nextEkstrim = ekstrimDecisions || {};
  let canceledEkstrim = false;

  if (target?.source === "kbli" && target?.source_key) {
    const kbliDec = nextKbli[target.source_key];
    if (kbliDec && isOwnedByOtherActor(kbliDec.updated_by_name, actor)) {
      return {
        ok: false,
        reason: `Keputusan KBLI ini dibuat oleh ${kbliDec.updated_by_name} dan hanya bisa dibatalkan olehnya.`,
        konfirmasiDrafts,
        kbliDecisions,
        ekstrimDecisions,
        canceledKbli: false,
        canceledEkstrim: false,
      };
    }
    const hasOtherKbliDraft = nextKonf.some(
      (d) => d.source === "kbli" && d.source_key === target.source_key
    );
    if (!hasOtherKbliDraft && kbliDec) {
      nextKbli = { ...nextKbli };
      delete nextKbli[target.source_key];
      canceledKbli = true;
    }
  } else if ((target?.source === "ekstrim" || target?.source === "ipas") && target?.source_key) {
    const hasOtherEksDraft = nextKonf.some(
      (d) => (d.source === "ekstrim" || d.source === "ipas") && d.source_key === target.source_key
    );
    const eksDec = nextEkstrim[target.source_key];
    if (!hasOtherEksDraft && eksDec && !isOwnedByOtherActor(eksDec.updated_by_name, actor)) {
      nextEkstrim = { ...nextEkstrim };
      delete nextEkstrim[target.source_key];
      canceledEkstrim = true;
    }
  }

  return {
    ok: true,
    target,
    konfirmasiDrafts: nextKonf,
    kbliDecisions: nextKbli,
    ekstrimDecisions: nextEkstrim,
    canceledKbli,
    canceledEkstrim,
  };
}

/** Counts rows per review-status tab from a pre-filtered KBLI record list. */
export function countKbliReviewTabs(records = [], currentActor = "") {
  const counts = { ALL: 0, PENDING: 0, MY_REVIEWED: 0, REVIEWED: 0, CHANGED: 0, KEPT: 0 };
  for (const r of records || []) {
    counts.ALL += 1;
    const dec = r?.decision;
    if (!dec) {
      if (!isKbliExcelVerified(r)) counts.PENDING += 1;
      continue;
    }
    counts.REVIEWED += 1;
    if (!isOwnedByOtherActor(dec.updated_by_name, currentActor)) {
      counts.MY_REVIEWED += 1;
    }
    if (dec.kbli_final !== r.kbli_asal || dec.kategori_final !== r.kategori_asal) {
      counts.CHANGED += 1;
    } else {
      counts.KEPT += 1;
    }
  }
  return counts;
}

function matchesKbliReviewTab(r, reviewStatus, currentActor) {
  if (!reviewStatus) return true;
  const dec = r?.decision;
  if (reviewStatus === "PENDING") return !dec && !isKbliExcelVerified(r);
  if (reviewStatus === "REVIEWED") return Boolean(dec);
  if (reviewStatus === "MY_REVIEWED") {
    return Boolean(dec && !isOwnedByOtherActor(dec.updated_by_name, currentActor));
  }
  if (reviewStatus === "CHANGED") {
    return Boolean(dec && (dec.kbli_final !== r.kbli_asal || dec.kategori_final !== r.kategori_asal));
  }
  if (reviewStatus === "KEPT") {
    return Boolean(dec && dec.kbli_final === r.kbli_asal && dec.kategori_final === r.kategori_asal);
  }
  return true;
}

/** Counts Diubah vs Tetap outcomes within the active verification tab (e.g. Verifikasi Saya / Tim). */
export function countKbliDecisionBreakdown(records = [], reviewStatus = "MY_REVIEWED", currentActor = "") {
  const counts = { ALL: 0, CHANGED: 0, KEPT: 0 };
  for (const r of records || []) {
    if (!matchesKbliReviewTab(r, reviewStatus, currentActor)) continue;
    counts.ALL += 1;
    const dec = r?.decision;
    if (!dec) continue;
    if (dec.kbli_final !== r.kbli_asal || dec.kategori_final !== r.kategori_asal) {
      counts.CHANGED += 1;
    } else {
      counts.KEPT += 1;
    }
  }
  return counts;
}

/** Filters KBLI rows by review tab + outcome sub-filter and sorts recently reviewed rows first. */
export function filterAndSortKbliRows({
  records = [],
  reviewStatus = "PENDING",
  decisionFilter = "",
  sortMode = "AUTO",
  currentActor = "",
}) {
  const list = (records || []).filter((r) => {
    if (!matchesKbliReviewTab(r, reviewStatus, currentActor)) return false;
    if (decisionFilter) {
      const dec = r?.decision;
      if (!dec) return false;
      const isChanged = dec.kbli_final !== r.kbli_asal || dec.kategori_final !== r.kategori_asal;
      if (decisionFilter === "CHANGED" && !isChanged) return false;
      if (decisionFilter === "KEPT" && isChanged) return false;
    }
    return true;
  });

  const isReviewedTab =
    reviewStatus === "MY_REVIEWED" ||
    reviewStatus === "REVIEWED" ||
    reviewStatus === "CHANGED" ||
    reviewStatus === "KEPT" ||
    Boolean(decisionFilter);
  const effectiveSort = sortMode === "AUTO" ? (isReviewedTab ? "RECENT_FIRST" : "EXCEL") : sortMode;

  if (effectiveSort === "RECENT_FIRST") {
    return [...list].sort((a, b) => {
      const ta = Date.parse(a?.decision?.updated_at || "") || 0;
      const tb = Date.parse(b?.decision?.updated_at || "") || 0;
      if (tb !== ta) return tb - ta;
      return (a?.excel_row || 0) - (b?.excel_row || 0);
    });
  }
  if (effectiveSort === "NAME_ASC") {
    return [...list].sort((a, b) => String(a?.nama_usaha || "").localeCompare(String(b?.nama_usaha || ""), "id"));
  }
  return list;
}
