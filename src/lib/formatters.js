/** Human-friendly formatters & clean UI label mappers. */

export function fmtRp(value) {
  const num = Number(value || 0);
  return new Intl.NumberFormat("id-ID").format(Math.round(num));
}

export function fmtCompactRp(value) {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}Rp ${(abs / 1e9).toFixed(2)} M`;
  if (abs >= 1e6) return `${sign}Rp ${(abs / 1e6).toFixed(1)} Jt`;
  return `${sign}Rp ${fmtRp(abs)}`;
}

export function fmtPct(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "-";
  return `${(Number(value) * 100).toFixed(1).replace(".", ",")}%`;
}

export function fmtWib(isoOrMs) {
  if (!isoOrMs) return "-";
  const d = isoOrMs instanceof Date ? isoOrMs : new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return "-";
  const datePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const timePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(".", ":");
  return `${datePart}, ${timePart} WIB`;
}

function wibDayKey(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Human-friendly relative age string in Indonesian based on WIB calendar day & elapsed minutes. */
export function fmtRelativeAge(isoOrMs, nowMs = Date.now()) {
  if (!isoOrMs) return "Belum ada";
  const d = isoOrMs instanceof Date ? isoOrMs : new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return "-";
  const diffMs = Math.max(0, nowMs - d.getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return "Baru saja";
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24 && wibDayKey(d) === wibDayKey(new Date(nowMs))) {
    return `${hours} jam lalu`;
  }
  const dayMs = 86400000;
  const dDay = new Date(`${wibDayKey(d)}T00:00:00+07:00`).getTime();
  const nowDay = new Date(`${wibDayKey(new Date(nowMs))}T00:00:00+07:00`).getTime();
  const days = Math.max(1, Math.round((nowDay - dDay) / dayMs));
  return days === 1 ? "Kemarin" : `${days} hari lalu`;
}

/** Ambang batas umur file sumber dianggap usang (>= 3 hari kalender WIB; 1-2 hari belum dianggap usang). */
export const STALE_FILE_THRESHOLD_DAYS = 3;

/** Determines whether a synced source file is fresh, recent (1-2 days), or stale (>= 3 days WIB). */
export function getFileFreshness(isoOrMs, nowMs = Date.now()) {
  if (!isoOrMs) {
    return {
      state: "missing",
      label: "Belum Diunggah",
      ageText: "Belum ada file di database",
      tone: "rose",
      needsAttention: true,
    };
  }
  const d = isoOrMs instanceof Date ? isoOrMs : new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) {
    return {
      state: "missing",
      label: "Belum Diunggah",
      ageText: "-",
      tone: "rose",
      needsAttention: true,
    };
  }
  const ageText = fmtRelativeAge(d, nowMs);
  const dDayMs = new Date(`${wibDayKey(d)}T00:00:00+07:00`).getTime();
  const nowDayMs = new Date(`${wibDayKey(new Date(nowMs))}T00:00:00+07:00`).getTime();
  const days = Math.max(0, Math.round((nowDayMs - dDayMs) / 86400000));

  if (days === 0) {
    return {
      state: "fresh",
      label: "Diperbarui Hari Ini",
      ageText,
      tone: "emerald",
      needsAttention: false,
    };
  }
  if (days < STALE_FILE_THRESHOLD_DAYS) {
    return {
      state: "recent",
      label: ageText,
      ageText,
      tone: "slate",
      needsAttention: false,
    };
  }
  return {
    state: "stale",
    label: `Perlu Cek (${ageText})`,
    ageText,
    tone: "amber",
    needsAttention: true,
  };
}

export function fmtDraftNilai(variabel, val) {
  if (val === null || val === undefined || val === "") return "-";
  const varText = String(variabel || "");
  const str = String(val).trim();
  if (/kbli/i.test(varText) || (typeof val === "string" && /^\d{5}$/.test(str))) {
    return `KBLI ${str}`;
  }
  if (/kategori/i.test(varText)) {
    return `Kategori ${str}`;
  }
  const numVal = typeof val === "number" ? val : /^\d+(\.\d+)?$/.test(str) ? Number(str) : null;
  if (numVal !== null && Number.isFinite(numVal)) {
    if (/pekerja|r24|r20/i.test(varText)) return `${fmtRp(numVal)} orang`;
    return `Rp ${fmtRp(numVal)}`;
  }
  return str;
}

export const KBLI_TIER_LABEL = {
  AUTO_KEEP: { text: "Sudah Cocok", dot: "bg-emerald-500", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  RULE_KEYWORD: { text: "Saran Otomatis", dot: "bg-blue-500", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  HIGH_SUGGEST: { text: "Saran Kuat", dot: "bg-indigo-500", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  SUGGEST_13B: { text: "Sesuai Kategori", dot: "bg-sky-500", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  NEEDS_REVIEW: { text: "Perlu Cek", dot: "bg-amber-500", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  INVALID_ASAL: { text: "Kode Kosong", dot: "bg-rose-500", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

export const KBLI_ERROR_LABEL = {
  LAYER_1: "Kategori Bentrok",
  LAYER_3: "Cek Kesesuaian Kegiatan",
};

export const NTB_FLAG_LABEL = {
  NTB_MINUS: { text: "NTB Minus", tone: "rose" },
  KEMBAR_PROD_BELI: { text: "Biaya Produksi & Beli Sama", tone: "amber" },
  NON_G_ADA_PEMBELIAN: { text: "Ada Biaya Pembelian", tone: "amber" },
  TK_NOL: { text: "Pekerja 0", tone: "slate" },
  ASET_NOL: { text: "Aset 0 (Ada Pendapatan)", tone: "amber" },
  KBLI_KOSONG: { text: "KBLI Kosong", tone: "rose" },
  "MBG_RASIO_LUAR_1.15_1.20": { text: "Perlu Cek Margin", tone: "indigo" },
  RASIO_NTB_LUAR_RENTANG: { text: "Margin Tidak Biasa", tone: "amber" },
  BIAYA_ANTARA_GT_TOTAL_PENG: { text: "Rincian > Total Biaya", tone: "rose" },
};
