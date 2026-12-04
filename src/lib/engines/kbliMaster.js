/** In-memory Master KBLI 2025 index (1,559 codes) + IDF synonym search + keyword hints. */

import masterRaw from "../../data/master_kbli_2025.json" with { type: "json" };
import { normalizeCategory, normalizeKbli } from "./common.js";

const KEYWORD_KBLI_HINTS = [
  [["TAMBAL BAN", "BENGKEL MOTOR", "REPARASI MOTOR", "SERVICE MOTOR", "SERVIS MOTOR"], "95320", "Reparasi Sepeda Motor"],
  [["BENGKEL MOBIL", "REPARASI MOBIL", "SERVICE MOBIL", "SERVIS MOBIL"], "95311", "Reparasi Mobil"],
  [["MENJAHIT PAKAIAN", "JAHIT PAKAIAN", "PENJAHIT", "TAILOR", "VERMAK", "PAYET"], "14120", "Penjahitan Pakaian Sesuai Pesanan"],
  [["WARKOP", "WARUNG KOPI", "KEDAI KOPI", "COFFE", "KOPI SIAP SAJI"], "56303", "Kedai Minuman / Kopi"],
  [["WARUNG NASI", "WARTEG", "RUMAH MAKAN", "KUPAT TAHU", "BAKSO", "MIE AYAM", "SEBLAK", "SATE", "SOTO", "NASI GORENG", "AYAM GEPREK", "PECEL LELE", "CILOK", "CIMOL"], "56102", "Warung Makan / Rumah Makan"],
  [["KATERING", "CATERING", "MBG", "SPPG"], "56290", "Penyediaan Makanan Lainnya / Jasa Boga"],
  [["JASA ANGKUT", "ANGKUTAN BARANG", "EKSPEDISI", "TRUK BARANG"], "49231", "Angkutan Bermotor Barang Umum"],
  [["PANGKAS RAMBUT", "BARBER", "SALON KECANTIKAN", "POTONG RAMBUT"], "96210", "Pangkas Rambut & Salon"],
  [["LAUNDRY", "CUCI SETRIKA", "BINATU"], "96200", "Penatu / Binatu"],
  [["VOUCHER WIFI", "RT RW NET", "JUAL WIFI", "INTERNET WIFI"], "61209", "Penjualan Kembali Telekomunikasi"],
  [["PENDIDIKAN AGAMA", "MADRASAH DINIYAH", "TPQ", "TPA", "PENGAJIAN", "PESANTREN NONFORMAL"], "85542", "Pendidikan Keagamaan Nonformal"],
  [["KUE BASAH", "SERABI", "SURABI", "JAJANAN PASAR", "MARTABAK"], "10792", "Industri Kue Basah"],
  [["UMROH", "UMRAH", "BIRO PERJALANAN", "TRAVEL HAJI"], "79122", "Biro Perjalanan Ibadah Umrah & Haji"],
  [["MENDONG", "ANYAMAN BAMBU", "ANYAMAN ROTAN", "ANYAMAN PANDAN"], "16291", "Industri Barang Anyaman"],
  [["BAHAN BANGUNAN", "MATERIAL KONSTRUKSI", "MATERIAL BANGUNAN"], "47521", "Perdagangan Eceran Bahan & Material Konstruksi"],
  [["KELONTONG", "KELONTONGAN", "SEMBAKO", "WARUNG HARIAN"], "47112", "Perdagangan Eceran Makanan/Minuman/Barang Harian"],
];

const STOP_WORDS = new Set([
  "dan", "yang", "untuk", "usaha", "jasa", "lainnya", "dari", "dengan", "di", "ke", "atau", "dalam", "berbagai", "macam",
]);

const FIELD_SYNONYMS = {
  penjualan: ["perdagangan", "eceran"],
  jual: ["perdagangan", "eceran"],
  jualan: ["perdagangan", "eceran"],
  menjual: ["perdagangan", "eceran"],
  dagang: ["perdagangan"],
  pedagang: ["perdagangan"],
  toko: ["perdagangan", "eceran"],
  kios: ["perdagangan", "eceran"],
  warung: ["perdagangan", "kedai", "makan"],
  agen: ["perdagangan", "agen"],
  grosir: ["perdagangan", "besar"],
  glosiran: ["perdagangan", "besar"],
  membuat: ["industri", "pembuatan"],
  pembuatan: ["industri"],
  bikin: ["industri"],
  produksi: ["industri"],
  pabrik: ["industri"],
  pengrajin: ["industri", "kerajinan"],
  jahit: ["penjahitan", "pakaian"],
  menjahit: ["penjahitan", "pakaian"],
  vermak: ["penjahitan", "pakaian"],
  bengkel: ["reparasi"],
  servis: ["reparasi"],
  service: ["reparasi"],
  bangunan: ["konstruksi", "material"],
  material: ["konstruksi"],
  travel: ["perjalanan", "biro"],
  kelontong: ["swalayan", "makanan", "eceran"],
  kelontongan: ["swalayan", "makanan", "eceran"],
  sembako: ["makanan", "eceran"],
  makanan: ["pangan", "makanan"],
  oksigen: ["gas", "kimia"],
  kimia: ["kimia", "gas"],
};

const GENERIC_ACTION_TERMS = new Set([
  "penjualan", "jual", "jualan", "menjual", "dagang", "pedagang", "toko", "kios", "warung", "membuat", "pembuatan", "bikin", "produksi",
]);

let _index = null;

function ensureIndex() {
  if (_index) return _index;
  const items = [];
  const byCode = new Map();
  const docFreq = new Map();

  for (const row of masterRaw) {
    const kode = normalizeKbli(row.kode);
    if (!kode) continue;
    const kategori = normalizeCategory(row.kategori);
    const judul = String(row.judul || "").trim();
    const deskripsi = String(row.deskripsi || "").trim();
    const blob = `${kode} ${kategori} ${judul} ${deskripsi}`.toLowerCase();
    const blobWords = blob.match(/[a-z0-9]+/g) || [];
    const titleWords = judul.toLowerCase().match(/[a-z0-9]+/g) || [];
    const item = {
      kode,
      kategori,
      judul,
      deskripsi,
      _judulLow: judul.toLowerCase(),
      _blob: blob,
      _wordSet: new Set(blobWords),
      _titleSet: new Set(titleWords),
      _words: blobWords,
      _titleWords: titleWords,
    };
    items.push(item);
    byCode.set(kode, item);

    const uniqWords = new Set(blobWords.filter((w) => w.length >= 2));
    for (const w of uniqWords) docFreq.set(w, (docFreq.get(w) || 0) + 1);
  }

  _index = { items, byCode, docFreq };
  return _index;
}

function matchesTerm(item, term, inTitleOnly = false) {
  const set = inTitleOnly ? item._titleSet : item._wordSet;
  if (set.has(term)) return true;
  if (term.length >= 4) {
    const arr = inTitleOnly ? item._titleWords : item._words;
    return arr.some((w) => w.startsWith(term));
  }
  return false;
}

export function getMasterKbliItem(kode) {
  const { byCode } = ensureIndex();
  const code = normalizeKbli(kode);
  const found = byCode.get(code);
  if (!found) return null;
  return { kode: found.kode, kategori: found.kategori, judul: found.judul, deskripsi: found.deskripsi };
}

export function inferPreferredCategory(text = "", fallbackKat = "", allowedCats = null) {
  const allowed = Array.isArray(allowedCats) && allowedCats.length > 0 ? allowedCats : null;
  if (allowed && allowed.length === 1) return allowed[0];

  const low = String(text || "").toLowerCase();
  const tradeWords = /\b(jual|jualan|penjualan|dagang|pedagang|perdagangan|toko|warung|kios|grosir|glosiran)\b/;
  if (tradeWords.test(low) && (!allowed || allowed.includes("G"))) return "G";

  const repairWords = /\b(bengkel|reparasi|servis|service|pangkas|salon|laundry)\b/;
  if (repairWords.test(low) && (!allowed || allowed.includes("T"))) return "T";

  const makeWords = /\b(industri|produksi|membuat|pabrik|pengrajin|jahit|menjahit|konveksi|kue|tahu|tempe)\b/;
  if (makeWords.test(low) && (!allowed || allowed.includes("C"))) return "C";

  if (fallbackKat && (!allowed || allowed.includes(fallbackKat))) return fallbackKat;
  return allowed ? allowed[0] : "";
}

export function searchMasterKbli(query = "", kategori = "", limit = 25, allowedCats = null) {
  const { items, docFreq } = ensureIndex();
  let q = String(query || "").trim().toLowerCase();
  let kat = normalizeCategory(kategori);

  // Support queries like "G 4777" or "G4777"
  const prefixed = q.match(/^([a-v])\s*[-–]?\s*(\d{1,5})$/i);
  if (prefixed) {
    if (!kat) kat = prefixed[1].toUpperCase();
    q = prefixed[2];
  } else if (/^[a-v]$/i.test(q) && !kat) {
    kat = q.toUpperCase();
    q = "";
  }

  const allowedSet = Array.isArray(allowedCats) && allowedCats.length > 0 ? new Set(allowedCats) : null;
  const codeDigits = /^\d+$/.test(q) ? q : "";

  const rawTokens = q.split(/[\s,./()\-]+/).filter(Boolean);
  const coreTokens = rawTokens.filter((t) => !STOP_WORDS.has(t));
  const activeTokens = coreTokens.length > 0 ? coreTokens : rawTokens;
  const groups = activeTokens.map((t) => {
    const syns = FIELD_SYNONYMS[t] || [];
    const primaryDf = docFreq.get(t) || items.length;
    const idf = Math.max(1, Math.log((items.length + 1) / (primaryDf + 0.5)));
    return { primary: t, variants: [t, ...syns], idf };
  });

  const scored = [];
  for (const it of items) {
    if (kat && it.kategori !== kat) continue;
    if (allowedSet && !allowedSet.has(it.kategori)) continue;

    if (groups.length === 0) {
      scored.push([1, it]);
      continue;
    }

    if (codeDigits) {
      if (it.kode === codeDigits || it.kode.startsWith(codeDigits) || it._blob.includes(codeDigits)) {
        let codeScore = 10;
        if (it.kode === codeDigits) codeScore = 500;
        else if (it.kode.startsWith(codeDigits)) codeScore = 300;
        else if (it.kode.includes(codeDigits)) codeScore = 150;
        scored.push([codeScore, it]);
      }
      continue;
    }

    let matchedGroups = 0;
    let topicHits = 0;
    let score = 0;

    for (const g of groups) {
      const hitPrimary = matchesTerm(it, g.primary, false);
      const matchedVar = !hitPrimary ? g.variants.find((v) => matchesTerm(it, v, false)) : null;
      if (!hitPrimary && !matchedVar) continue;

      matchedGroups += 1;
      const isGenericAction = GENERIC_ACTION_TERMS.has(g.primary);
      if (isGenericAction) {
        score += 12;
      } else if (hitPrimary) {
        topicHits += 1;
        const base = matchesTerm(it, g.primary, true) ? 50 : 30;
        const rareBoost = g.idf >= 2.5 ? 100 : 0;
        score += base * (1 + g.idf * 0.9) + rareBoost;
      } else {
        topicHits += 1;
        const varBase = matchesTerm(it, matchedVar, true) ? 35 : 18;
        score += varBase * Math.min(3.0, 1 + g.idf * 0.45);
      }
    }

    if (matchedGroups === 0) continue;

    if (matchedGroups === groups.length) score += 40;
    if (it._judulLow.includes(q)) score += 60;
    score += topicHits * 40;

    scored.push([score, it]);
  }

  scored.sort((a, b) => b[0] - a[0] || a[1].kode.localeCompare(b[1].kode));
  return scored.slice(0, limit).map(([, it]) => ({
    kode: it.kode,
    kategori: it.kategori,
    judul: it.judul,
    deskripsi: it.deskripsi,
  }));
}

export function getKeywordHint(text) {
  const upper = String(text || "").toUpperCase();
  for (const [keywords, code, reason] of KEYWORD_KBLI_HINTS) {
    if (keywords.some((kw) => upper.includes(kw))) {
      const rec = getMasterKbliItem(code);
      if (rec) {
        return { kode: code, kategori: rec.kategori, judul: rec.judul, reason };
      }
    }
  }
  return null;
}
