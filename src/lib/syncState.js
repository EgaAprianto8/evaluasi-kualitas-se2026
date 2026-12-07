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

export function computeVerifiedKbliKeys(parsedKbli) {
  const verifiedSet = new Set();
  for (const r of parsedKbli?.records || []) {
    if (r?.kbli_final_excel || (r?.status_excel && r.status_excel !== "Belum Verifikasi")) {
      if (r.row_key) verifiedSet.add(r.row_key);
    }
  }
  return verifiedSet;
}

export function computeExistingKonfirmasiPairs(parsedKonf) {
  const pairSet = new Set();
  for (const k of parsedKonf?.existing_keys || []) {
    const clean = String(k || "").trim().toLowerCase();
    if (clean) pairSet.add(clean);
  }
  return pairSet;
}

/** Filters stale in-progress KBLI/Konfirmasi work when newer Provinsi Excel already settles rows. */
export function filterDecisionsAgainstSourceDelta({
  kbliDecisions = {},
  konfirmasiDrafts = [],
  parsedKbli = null,
  parsedKonf = null,
}) {
  let nextKbli = { ...(kbliDecisions || {}) };
  let removedKbli = 0;
  if (parsedKbli?.records) {
    const verifiedSet = computeVerifiedKbliKeys(parsedKbli);
    if (verifiedSet.size > 0) {
      for (const k of verifiedSet) {
        if (k in nextKbli) {
          delete nextKbli[k];
          removedKbli += 1;
        }
      }
    }
  }

  let nextKonf = [...(konfirmasiDrafts || [])];
  let removedKonfirmasi = 0;
  if (parsedKonf?.existing_keys) {
    const pairSet = computeExistingKonfirmasiPairs(parsedKonf);
    if (pairSet.size > 0) {
      const before = nextKonf.length;
      nextKonf = nextKonf.filter((d) => {
        const aid = String(d?.id_assignment || "").trim();
        const v = String(d?.variabel || "").trim();
        return !(aid && v && pairSet.has(`${aid}|${v}`.toLowerCase()));
      });
      removedKonfirmasi = before - nextKonf.length;
    }
  }

  return {
    kbliDecisions: nextKbli,
    konfirmasiDrafts: nextKonf,
    removedKbli,
    removedKonfirmasi,
  };
}
