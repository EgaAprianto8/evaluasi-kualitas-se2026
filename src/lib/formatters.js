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
  AUTO_KEEP: { text: "Sesuai Asal", dot: "bg-emerald-500", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  RULE_KEYWORD: { text: "Kata Kunci", dot: "bg-blue-500", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  HIGH_SUGGEST: { text: "Saran Kuat", dot: "bg-indigo-500", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  SUGGEST_13B: { text: "Sesuai R13b", dot: "bg-sky-500", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  NEEDS_REVIEW: { text: "Belum Dicek", dot: "bg-slate-400", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  INVALID_ASAL: { text: "Kode Kosong", dot: "bg-rose-500", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

export const KBLI_ERROR_LABEL = {
  LAYER_1: "Kategori Bentrok",
  LAYER_3: "Cek Kesesuaian Kegiatan",
};

export const NTB_FLAG_LABEL = {
  NTB_MINUS: { text: "NTB Minus", tone: "rose" },
  KEMBAR_PROD_BELI: { text: "Biaya Produksi & Beli Kembar", tone: "amber" },
  NON_G_ADA_PEMBELIAN: { text: "Ada Biaya Pembelian", tone: "amber" },
  TK_NOL: { text: "Pekerja 0", tone: "slate" },
  "MBG_RASIO_LUAR_1.15_1.20": { text: "Perlu Cek Margin", tone: "indigo" },
  RASIO_NTB_LUAR_RENTANG: { text: "Margin Tidak Biasa", tone: "amber" },
  BIAYA_ANTARA_GT_TOTAL_PENG: { text: "Rincian > Total Biaya", tone: "rose" },
};
