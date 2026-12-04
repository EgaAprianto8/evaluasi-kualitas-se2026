/** Shared normalization, Excel cell decoding, math, and sheet routing helpers. */

import { PJK_SHEETS, R_NERACA_PROD_EXTRA, SIMPLE_CATEGORY_TO_SHEET } from "./constants.js";

export function normalizeKbli(val) {
  if (val === null || val === undefined) return "";
  let s = String(val).trim();
  if (s.endsWith(".0")) s = s.slice(0, -2);
  const digits = s.replace(/\D/g, "");
  if (!digits || digits === "0") return "";
  if (digits.length <= 5) return digits.padStart(5, "0");
  return digits.slice(0, 5);
}

export function normalizeCategory(val) {
  if (val === null || val === undefined) return "";
  const s = String(val).trim().toUpperCase();
  return s && s[0] >= "A" && s[0] <= "V" ? s[0] : "";
}

export function parseNum(val) {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return Number.isNaN(val) ? 0 : val;
  let s = String(val).trim().replace(/Rp/gi, "").replace(/\s+/g, "");
  if (!s || s === "-" || s === "—") return 0;

  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (s.includes(",")) {
    const parts = s.split(",");
    s = parts.length === 2 && parts[1].length <= 2 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(".")) {
    const parts = s.split(".");
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3)) {
      s = s.replace(/\./g, "");
    }
  }

  const num = Number(s);
  if (!Number.isNaN(num)) return num;
  const digits = s.replace(/[^\d\-]/g, "");
  return digits && digits !== "-" ? Number(digits) || 0 : 0;
}

export function isSpam9(val) {
  if (val === null || val === undefined) return false;
  const digits = String(val).trim().replace(/\D/g, "");
  return digits.length >= 3 && /^9+$/.test(digits);
}

export function computeNtbValues(
  kategori,
  pendapatanUtama,
  pendapatanLain,
  biayaProduksi,
  biayaPembelian,
  operasional
) {
  const kat = normalizeCategory(kategori) || "G";
  const totalPendapatan = pendapatanUtama + pendapatanLain;
  const ntbIpas = totalPendapatan - (biayaProduksi + biayaPembelian + operasional);
  const outputVal = kat === "G" ? Math.max(0, pendapatanUtama - biayaPembelian) : Math.max(0, pendapatanUtama);
  const ntbVal = outputVal - (biayaProduksi + operasional);
  return {
    total_pendapatan: totalPendapatan,
    ntb_ipas: ntbIpas,
    output_val: outputVal,
    ntb_val: ntbVal,
  };
}

export function detectUbUmkm(codeIdentity = "", skalaUsaha = "", sumberData = "") {
  const cid = String(codeIdentity || "").toUpperCase();
  const sk = String(skalaUsaha || "").trim().toLowerCase();
  const sd = String(sumberData || "").trim().toLowerCase();
  if (cid.includes(" - UB -") || cid.endsWith(" UB") || sk === "besar" || sd === "tcz") {
    return "UB";
  }
  return "UMKM";
}

export function routeKbliToPjkSheet(kategori, kbli5Digit = "") {
  const kat = normalizeCategory(kategori);
  const code = normalizeKbli(kbli5Digit);
  const prefix2 = code.length >= 2 ? code.slice(0, 2) : "";

  if (SIMPLE_CATEGORY_TO_SHEET[kat]) {
    return { sheet: SIMPLE_CATEGORY_TO_SHEET[kat], warning: null };
  }

  if (kat === "R") {
    if (prefix2 === "86" || R_NERACA_PROD_EXTRA.has(code)) {
      return { sheet: "M,N,O,Q, R(86,88906-88907)", warning: null };
    }
    if (prefix2 === "87" || prefix2 === "88") {
      return { sheet: "R(87,88101-88905),T(94)", warning: null };
    }
    return {
      sheet: "M,N,O,Q, R(86,88906-88907)",
      warning: `Kode R '${code || "?"}' perlu dipastikan antara R(86,88906-88907) atau R(87,88101-88905).`,
    };
  }

  if (kat === "T") {
    if (prefix2 === "94") return { sheet: "R(87,88101-88905),T(94)", warning: null };
    if (prefix2 === "95") return { sheet: "I,J,K,L,S,T(95)", warning: null };
    if (prefix2 === "96") {
      return {
        sheet: "I,J,K,L,S,T(95)",
        warning: `KBLI ${code} (T96) diarahkan default ke I,J,K,L,S,T(95) dan bisa diubah manual jika perlu.`,
      };
    }
    return {
      sheet: "I,J,K,L,S,T(95)",
      warning: `Sub-kode T '${code || "?"}' di luar T(94)/T(95); verifikasi sheet tujuan.`,
    };
  }

  if (kat === "P" || kat === "U") {
    return {
      sheet: kat === "P" ? "M,N,O,Q, R(86,88906-88907)" : "V",
      warning: `Kategori ${kat} tidak tertulis pada nama 9 sheet template; cek tujuan sheet dengan Provinsi.`,
    };
  }

  return {
    sheet: PJK_SHEETS[0],
    warning: `Kategori '${kat || "?"}' belum dikenali; pilih sheet tujuan manual.`,
  };
}

export function unwrapCell(val) {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined) return val.result;
    if (Array.isArray(val.richText)) return val.richText.map((x) => x.text || "").join("");
    if ("text" in val && val.text !== undefined) return val.text;
    if ("formula" in val) return "";
  }
  return val;
}

export function worksheetToMatrix(ws, maxColsLimit = 40) {
  const rows = [];
  if (!ws) return rows;
  const colCount = Math.min(maxColsLimit, Math.max(ws.columnCount || 0, ws.actualColumnCount || 0, 1));
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const arr = new Array(colCount);
    for (let c = 1; c <= colCount; c += 1) {
      arr[c - 1] = unwrapCell(row.getCell(c).value);
    }
    rows.push({ rowNumber, values: arr });
  });
  return rows;
}
