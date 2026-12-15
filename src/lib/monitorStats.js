/** Pure progress aggregation per team account holder and KBLI category for the Monitor Progress view. */

import { NTB_RATIO_RANGES } from "./engines/constants.js";
import { cleanActorName, DEFAULT_ACTOR_NAME, isKbliExcelVerified, isSameActor } from "./syncState.js";

function shortCatLabel(kat) {
  const raw = NTB_RATIO_RANGES[kat]?.label || "";
  if (!raw) return kat === "Lainnya" ? "Kategori Belum Terisi" : `Kategori ${kat}`;
  return raw.split(";")[0].trim();
}

function isoTimeMs(iso) {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

function maxIso(a, b) {
  return isoTimeMs(b) > isoTimeMs(a) ? b : a;
}

function isSameWibDay(iso, nowMs = Date.now()) {
  if (!iso) return false;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" });
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return false;
  return fmt.format(target) === fmt.format(new Date(nowMs));
}

export function buildProgressMonitor({
  teamActors = [],
  currentActor = "",
  kbliRecords = [],
  kbliDecisions = {},
  konfirmasiDrafts = [],
  ipasDrafts = [],
  ipasResultFiles = [],
  syncLogs = [],
  nowMs = Date.now(),
}) {
  const kbliByKey = new Map();
  const catTotals = new Map();
  const catChecked = new Map();
  const catExcelChecked = new Map();
  const catActorCounts = new Map();
  const catLastAt = new Map();
  let excelKbliReviewed = 0;

  for (const rec of kbliRecords || []) {
    if (!rec?.row_key) continue;
    kbliByKey.set(rec.row_key, rec);
    const baseCat = rec.kategori_asal || rec.rec_kategori || "Lainnya";
    catTotals.set(baseCat, (catTotals.get(baseCat) || 0) + 1);
    if (!kbliDecisions?.[rec.row_key] && isKbliExcelVerified(rec)) {
      excelKbliReviewed += 1;
      catExcelChecked.set(baseCat, (catExcelChecked.get(baseCat) || 0) + 1);
    }
  }

  const actorMap = new Map();
  const ensureActor = (rawName, registered = false) => {
    const cleaned = cleanActorName(rawName) || DEFAULT_ACTOR_NAME;
    const key = cleaned.toLowerCase();
    if (!actorMap.has(key)) {
      actorMap.set(key, {
        name: cleaned,
        is_registered: registered,
        is_me: isSameActor(cleaned, currentActor),
        created_at: null,
        last_active_at: null,
        last_activity_at: null,
        active_today: false,
        kbli_total: 0,
        kbli_kept: 0,
        kbli_changed: 0,
        kbli_cat_map: new Map(),
        active_kbli_sample: null,
        konfirmasi_total: 0,
        konfirmasi_kbli: 0,
        konfirmasi_ekstrim: 0,
        konfirmasi_manual: 0,
        ipas_drafts_count: 0,
        ipas_uploads_count: 0,
        source_uploads_count: 0,
        last_log: null,
        logs_count: 0,
      });
    }
    const entry = actorMap.get(key);
    if (registered) {
      entry.name = cleaned;
      entry.is_registered = true;
    }
    return entry;
  };

  for (const a of teamActors || []) {
    const entry = ensureActor(a?.name, true);
    entry.created_at = a?.created_at || entry.created_at;
    entry.last_active_at = a?.last_active_at || entry.last_active_at;
    entry.last_activity_at = maxIso(entry.last_activity_at, a?.last_active_at || a?.created_at || null);
  }

  // Aggregate KBLI checks per actor and per category (only active dataset rows when loaded)
  let activeKbliReviewed = 0;
  for (const [rk, dec] of Object.entries(kbliDecisions || {})) {
    if (!dec) continue;
    const rec = kbliByKey.get(rk);
    if (kbliByKey.size > 0 && !rec) continue;
    activeKbliReviewed += 1;
    const ownerName = dec.updated_by_name || DEFAULT_ACTOR_NAME;
    const actor = ensureActor(ownerName, false);
    const workCat = rec?.kategori_asal || rec?.rec_kategori || dec.kategori_final || "Lainnya";
    const finalKat = dec.kategori_final || rec?.kategori_asal || "";
    const finalKbli = dec.kbli_final || rec?.kbli_asal || "";
    const isSame =
      dec.status_verifikasi === "Sudah Verifikasi (Tetap)" ||
      (rec && finalKbli === rec.kbli_asal && finalKat === rec.kategori_asal);

    actor.kbli_total += 1;
    if (isSame) actor.kbli_kept += 1;
    else actor.kbli_changed += 1;
    actor.last_activity_at = maxIso(actor.last_activity_at, dec.updated_at || null);

    if (!actor.kbli_cat_map.has(workCat)) {
      actor.kbli_cat_map.set(workCat, {
        kategori: workCat,
        label: shortCatLabel(workCat),
        count: 0,
        changed: 0,
        kept: 0,
        last_at: null,
      });
    }
    const catStat = actor.kbli_cat_map.get(workCat);
    catStat.count += 1;
    if (isSame) catStat.kept += 1;
    else catStat.changed += 1;
    catStat.last_at = maxIso(catStat.last_at, dec.updated_at || null);

    if (!actor.active_kbli_sample || isoTimeMs(dec.updated_at) >= isoTimeMs(actor.active_kbli_sample.updated_at)) {
      actor.active_kbli_sample = {
        row_key: rk,
        nama_usaha: rec?.nama_usaha || rk,
        kategori_asal: workCat,
        kategori_final: finalKat,
        kbli_final: finalKbli,
        updated_at: dec.updated_at || null,
      };
    }

    if (!catTotals.has(workCat)) catTotals.set(workCat, 0);
    catChecked.set(workCat, (catChecked.get(workCat) || 0) + 1);
    catLastAt.set(workCat, maxIso(catLastAt.get(workCat) || null, dec.updated_at || null));

    if (!catActorCounts.has(workCat)) catActorCounts.set(workCat, new Map());
    const perActor = catActorCounts.get(workCat);
    const actorKey = actor.name.toLowerCase();
    const prev = perActor.get(actorKey) || { name: actor.name, is_me: actor.is_me, count: 0, last_at: null };
    prev.count += 1;
    prev.last_at = maxIso(prev.last_at, dec.updated_at || null);
    perActor.set(actorKey, prev);
  }

  // Aggregate Konfirmasi drafts
  for (const d of konfirmasiDrafts || []) {
    const actor = ensureActor(d?.updated_by_name, false);
    actor.konfirmasi_total += 1;
    if (d?.source === "kbli") actor.konfirmasi_kbli += 1;
    else if (d?.source === "ekstrim" || d?.source === "ipas") actor.konfirmasi_ekstrim += 1;
    else actor.konfirmasi_manual += 1;
    actor.last_activity_at = maxIso(actor.last_activity_at, d?.updated_at || null);
  }

  // Aggregate IPAS requests
  for (const d of ipasDrafts || []) {
    const actor = ensureActor(d?.created_by_name || d?.nama, false);
    actor.ipas_drafts_count += 1;
    actor.last_activity_at = maxIso(actor.last_activity_at, d?.created_at || null);
  }

  // Aggregate IPAS result file uploads
  for (const f of ipasResultFiles || []) {
    const actor = ensureActor(f?.uploaded_by_name, false);
    actor.ipas_uploads_count += 1;
    actor.last_activity_at = maxIso(actor.last_activity_at, f?.uploaded_at || null);
  }

  // Aggregate recent sync logs
  for (const log of syncLogs || []) {
    const actor = ensureActor(log?.actor_name, false);
    actor.logs_count += 1;
    if (log?.action_type === "source_sync") actor.source_uploads_count += 1;
    if (!actor.last_log || isoTimeMs(log.created_at) >= isoTimeMs(actor.last_log.created_at)) {
      actor.last_log = log;
    }
    actor.last_activity_at = maxIso(actor.last_activity_at, log?.created_at || null);
  }

  const totalKbliRecords = kbliRecords?.length || 0;
  const actorList = Array.from(actorMap.values())
    .filter((a) => a.is_registered || a.kbli_total > 0 || a.konfirmasi_total > 0 || a.ipas_drafts_count > 0 || a.ipas_uploads_count > 0 || a.logs_count > 0)
    .map((a) => {
      const kbliCategories = Array.from(a.kbli_cat_map.values())
        .map((c) => {
          const catTotal = catTotals.get(c.kategori) || c.count;
          const teamCatChecked = catChecked.get(c.kategori) || c.count;
          return {
            ...c,
            total_in_cat: catTotal,
            team_checked_in_cat: teamCatChecked,
            pct_by_actor_of_cat: catTotal > 0 ? Math.min(100, (c.count / catTotal) * 100) : 0,
            pct_team_of_cat: catTotal > 0 ? Math.min(100, (teamCatChecked / catTotal) * 100) : 0,
          };
        })
        .sort((x, y) => isoTimeMs(y.last_at) - isoTimeMs(x.last_at) || y.count - x.count || x.kategori.localeCompare(y.kategori));

      const activeCategory = kbliCategories[0] || null;
      const lastMs = isoTimeMs(a.last_activity_at);
      const activeRecently = lastMs > 0 && nowMs - lastMs <= 15 * 60 * 1000;
      const activeToday = isSameWibDay(a.last_activity_at, nowMs);

      return {
        name: a.name,
        is_registered: a.is_registered,
        is_me: a.is_me,
        created_at: a.created_at,
        last_activity_at: a.last_activity_at,
        active_recently: activeRecently,
        active_today: activeToday,
        kbli_total: a.kbli_total,
        kbli_kept: a.kbli_kept,
        kbli_changed: a.kbli_changed,
        kbli_share_pct: totalKbliRecords > 0 ? (a.kbli_total / totalKbliRecords) * 100 : 0,
        kbli_categories: kbliCategories,
        active_category: activeCategory,
        active_kbli_sample: a.active_kbli_sample,
        konfirmasi_total: a.konfirmasi_total,
        konfirmasi_kbli: a.konfirmasi_kbli,
        konfirmasi_ekstrim: a.konfirmasi_ekstrim,
        konfirmasi_manual: a.konfirmasi_manual,
        ipas_drafts_count: a.ipas_drafts_count,
        ipas_uploads_count: a.ipas_uploads_count,
        source_uploads_count: a.source_uploads_count,
        last_log: a.last_log,
        logs_count: a.logs_count,
      };
    })
    .sort((a, b) => {
      if (a.is_me !== b.is_me) return a.is_me ? -1 : 1;
      const timeDiff = isoTimeMs(b.last_activity_at) - isoTimeMs(a.last_activity_at);
      if (timeDiff !== 0) return timeDiff;
      return a.name.localeCompare(b.name);
    });

  const categories = Array.from(catTotals.keys())
    .map((kat) => {
      const total = catTotals.get(kat) || 0;
      const reviewed = catChecked.get(kat) || 0;
      const excelReviewed = catExcelChecked.get(kat) || 0;
      const combinedReviewed = reviewed + excelReviewed;
      const actors = Array.from((catActorCounts.get(kat) || new Map()).values()).sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name)
      );
      return {
        kategori: kat,
        label: shortCatLabel(kat),
        total,
        reviewed,
        excel_reviewed: excelReviewed,
        combined_reviewed: combinedReviewed,
        pending: Math.max(0, total - combinedReviewed),
        pct: total > 0 ? Math.min(100, (reviewed / total) * 100) : 0,
        combined_pct: total > 0 ? Math.min(100, (combinedReviewed / total) * 100) : 0,
        actors,
        last_at: catLastAt.get(kat) || null,
      };
    })
    .sort((a, b) => {
      if ((b.combined_reviewed > 0) !== (a.combined_reviewed > 0)) return b.combined_reviewed > 0 ? 1 : -1;
      if (b.combined_reviewed !== a.combined_reviewed) return b.combined_reviewed - a.combined_reviewed;
      if (b.reviewed !== a.reviewed) return b.reviewed - a.reviewed;
      return a.kategori.localeCompare(b.kategori);
    });

  const combinedKbliReviewed = activeKbliReviewed + excelKbliReviewed;

  return {
    overview: {
      total_actors: (teamActors || []).length,
      active_actors_today: actorList.filter((a) => a.active_today).length,
      kbli_total: totalKbliRecords,
      kbli_reviewed: activeKbliReviewed,
      kbli_excel_reviewed: excelKbliReviewed,
      kbli_combined_reviewed: combinedKbliReviewed,
      kbli_pct: totalKbliRecords > 0 ? (activeKbliReviewed / totalKbliRecords) * 100 : 0,
      kbli_combined_pct: totalKbliRecords > 0 ? Math.min(100, (combinedKbliReviewed / totalKbliRecords) * 100) : 0,
      konfirmasi_total: (konfirmasiDrafts || []).length,
      ipas_drafts_total: (ipasDrafts || []).length,
      ipas_uploads_total: (ipasResultFiles || []).length,
      logs_count: (syncLogs || []).length,
    },
    actors: actorList,
    categories,
  };
}
