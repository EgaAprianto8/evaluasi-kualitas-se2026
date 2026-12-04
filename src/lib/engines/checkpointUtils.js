/** Checkpoint JSON builder, Smart Merge importer, and browser Blob downloader. */

import { SATKER_CODE } from "./constants.js";

export function triggerBlobDownload(bytes, filename, mimeType) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildCheckpointPayload({ kbliDecisions, ekstrimDecisions, konfirmasiDrafts, ipasDrafts }) {
  return {
    schema_version: "1.0",
    satker: SATKER_CODE,
    exported_at: new Date().toISOString(),
    kbli_decisions: kbliDecisions || {},
    ekstrim_decisions: ekstrimDecisions || {},
    konfirmasi_drafts: konfirmasiDrafts || [],
    ipas_drafts: ipasDrafts || [],
  };
}

export function smartMergeCheckpoint({
  payload,
  mode = "merge",
  kbliByKey,
  konfirmasiExistingKeys,
  ipasExisting,
  currentState,
}) {
  if (!payload || typeof payload !== "object" || String(payload.satker || "") !== SATKER_CODE) {
    throw new Error("File checkpoint tidak valid atau bukan untuk Kabupaten Tasikmalaya (3206).");
  }

  const inKbli = payload.kbli_decisions || {};
  const inEkstrim = payload.ekstrim_decisions || {};
  const inKonf = Array.isArray(payload.konfirmasi_drafts) ? payload.konfirmasi_drafts : [];
  const inIpas = Array.isArray(payload.ipas_drafts) ? payload.ipas_drafts : [];

  if (mode === "replace") {
    return {
      kbliDecisions: { ...inKbli },
      ekstrimDecisions: { ...inEkstrim },
      konfirmasiDrafts: [...inKonf],
      ipasDrafts: [...inIpas],
      stats: {
        restored_kbli: Object.keys(inKbli).length,
        restored_konfirmasi: inKonf.length,
        restored_ipas: inIpas.length,
        skipped_already_excel: 0,
      },
    };
  }

  const nextKbli = { ...(currentState.kbliDecisions || {}) };
  let restoredKbli = 0;
  let skippedExcel = 0;

  for (const [rk, dec] of Object.entries(inKbli)) {
    const rec = kbliByKey.get(rk);
    if (!rec) continue;
    if (rec.kbli_final_excel || (rec.status_excel && rec.status_excel !== "Belum Verifikasi")) {
      skippedExcel += 1;
      continue;
    }
    nextKbli[rk] = dec;
    restoredKbli += 1;
  }

  const nextEkstrim = { ...(currentState.ekstrimDecisions || {}), ...inEkstrim };
  const nextKonf = [...(currentState.konfirmasiDrafts || [])];
  const draftKeySet = new Set(
    nextKonf.map((d) => `${d.source || ""}|${d.source_key || ""}|${d.variabel || ""}`.toLowerCase())
  );
  let restoredKonf = 0;
  for (const d of inKonf) {
    const aid = String(d.id_assignment || "").trim();
    const varName = String(d.variabel || "").trim();
    if (aid && varName && konfirmasiExistingKeys.has(`${aid}|${varName}`.toLowerCase())) {
      skippedExcel += 1;
      continue;
    }
    const dk = `${d.source || ""}|${d.source_key || ""}|${varName}`.toLowerCase();
    if (draftKeySet.has(dk)) continue;
    nextKonf.push(d);
    draftKeySet.add(dk);
    restoredKonf += 1;
  }

  const nextIpas = [...(currentState.ipasDrafts || [])];
  const ipasRuleSet = new Set(
    [...(ipasExisting || []), ...nextIpas].map((x) => `${x.satker || ""}|${x.rule || ""}`)
  );
  let restoredIpas = 0;
  for (const ip of inIpas) {
    const rk = `${ip.satker || SATKER_CODE}|${ip.rule || ""}`;
    if (ip.rule && !ipasRuleSet.has(rk)) {
      nextIpas.push(ip);
      ipasRuleSet.add(rk);
      restoredIpas += 1;
    }
  }

  return {
    kbliDecisions: nextKbli,
    ekstrimDecisions: nextEkstrim,
    konfirmasiDrafts: nextKonf,
    ipasDrafts: nextIpas,
    stats: {
      restored_kbli: restoredKbli,
      restored_konfirmasi: restoredKonf,
      restored_ipas: restoredIpas,
      skipped_already_excel: skippedExcel,
    },
  };
}
