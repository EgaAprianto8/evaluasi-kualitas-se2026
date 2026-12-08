/** In-memory Master KBLI 2025 index (1,559 codes), positive/exclusion split, IDF synonym & multi-field search. */

import masterRaw from "../../data/master_kbli_2025.json" with { type: "json" };
import { normalizeCategory, normalizeKbli } from "./common.js";

const KEYWORD_KBLI_HINTS = [
  {
    keywords: ["TAMBAL BAN", "BENGKEL MOTOR", "REPARASI MOTOR", "SERVICE MOTOR", "SERVIS MOTOR", "MESIN MOTOR"],
    kode: "95320",
    reason: "Reparasi Sepeda Motor",
  },
  {
    keywords: ["BENGKEL MOBIL", "REPARASI MOBIL", "SERVICE MOBIL", "SERVIS MOBIL"],
    excludeRe: /\bMOTOR\b/,
    kode: "95311",
    reason: "Reparasi Mobil",
  },
  {
    keywords: ["SERVICE HP", "SERVIS HP", "REPARASI HP"],
    kode: "95102",
    reason: "Reparasi Peralatan Komunikasi / HP",
  },
  {
    keywords: ["MENJAHIT PAKAIAN", "JAHIT PAKAIAN", "PENJAHIT", "TAILOR", "VERMAK", "PAYET"],
    kode: "14120",
    reason: "Penjahitan Pakaian Sesuai Pesanan",
    altKode: "95291",
    altReason: "Aktivitas Vermak Pakaian",
  },
  {
    keywords: ["WARKOP", "WARUNG KOPI", "KEDAI KOPI", "COFFEE", "KOPI SIAP SAJI"],
    kode: "56303",
    reason: "Kedai Minuman / Kopi",
  },
  {
    keywords: ["JASA MEMASAK", "MEMASAK NIKAHAN", "MASAK HAJAT", "HAJATAN", "NIKAHAN", "EVENT CATERING", "CATERING ACARA", "KATERING ACARA"],
    excludeRe: /\b(SEWA|MENYEWAKAN|PENYEWAAN|GEDUNG|TENDA|DEKORASI|WO|WEDDING ORGANIZER|RIAS|PANGGUNG|SOUND)\b/,
    kode: "56210",
    reason: "Aktivitas Jasa Boga untuk Acara Tertentu (Event Catering)",
  },
  {
    keywords: ["KATERING", "CATERING", "MBG", "SPPG"],
    excludeRe: /\b(SEWA|MENYEWAKAN|PENYEWAAN|BANGUNAN|GEDUNG|LOKASI|KONSTRUKSI)\b/,
    kode: "56290",
    reason: "Aktivitas Penyediaan Jasa Boga Lainnya",
  },
  {
    keywords: ["WARUNG TENDA", "GEROBAK DORONG", "FOOD TRUCK", "KAKI LIMA", "MAKANAN KELILING"],
    kode: "56102",
    reason: "Aktivitas Penyediaan Makanan di Bangunan Tidak Tetap",
  },
  {
    keywords: ["JASA ANGKUT", "ANGKUTAN BARANG", "EKSPEDISI", "TRUK BARANG", "ANGKUTAN UMUM"],
    kode: "49231",
    reason: "Angkutan Bermotor Barang Umum",
  },
  {
    keywords: ["PANGKAS RAMBUT", "BARBER", "SALON KECANTIKAN", "POTONG RAMBUT"],
    excludeRe: /\b(ALAT|PERLENGKAPAN|INTERIOR|KURSI|TOKO|JUAL|PENJUALAN|PRODUKSI)\b/,
    kode: "96210",
    reason: "Pangkas Rambut & Salon",
  },
  {
    keywords: ["LAUNDRY", "LONDRY", "CUCI SETRIKA", "BINATU"],
    kode: "96200",
    reason: "Penatu / Binatu",
  },
  {
    keywords: ["VOUCHER WIFI", "RT RW NET", "JUAL WIFI", "INTERNET WIFI"],
    kode: "61209",
    reason: "Penjualan Kembali Telekomunikasi",
  },
  {
    keywords: ["RAUDHATUL ATHFAL", "BUSTANUL ATHFAL", "PAUD ISLAM", "TK ISLAM", "TKQ", "TKA"],
    kode: "85103",
    reason: "Pendidikan Prasekolah Keagamaan Islam",
  },
  {
    keywords: ["PENDIDIKAN AGAMA", "MADRASAH DINIYAH", "MADRASAH DINIAH", "TPQ", "TPA", "PENGAJIAN", "PESANTREN NONFORMAL"],
    kode: "85542",
    reason: "Pendidikan Keagamaan Nonformal",
  },
  {
    keywords: ["PENDIDIKAN USIA DINI", "PAUD", "TAMAN KANAK"],
    excludeRe: /\bISLAM\b/,
    kode: "85102",
    reason: "Pendidikan Taman Kanak-Kanak / PAUD Swasta",
  },
  {
    keywords: ["WAJIT", "WAJIK", "KUE BASAH", "SERABI", "SURABI", "JAJANAN PASAR", "MARTABAK"],
    kode: "10792",
    reason: "Industri Kue Basah",
    altKode: "47242",
    altReason: "Perdagangan Eceran Roti, Kue Kering & Kue Basah",
  },
  {
    keywords: ["ODADING"],
    kode: "47242",
    reason: "Perdagangan Eceran Roti & Kue",
    altKode: "10710",
    altReason: "Industri Produk Bakeri",
  },
  {
    keywords: ["ISI ULANG OKSIGEN", "PENJUALAN OKSIGEN"],
    kode: "47779",
    reason: "Perdagangan Eceran Bahan Kimia & Gas Non-LPG",
    altKode: "20112",
    altReason: "Industri Gas Industri",
  },
  {
    keywords: ["JASA KETIK", "JASA PENGETIKAN", "TUGAS KULIAH", "PRINT DOKUMEN", "JASA PRINT", "KETIK DAN PRINT"],
    kode: "82100",
    reason: "Penyiapan Dokumen, Pengetikan & Penunjang Kantor",
  },
  {
    keywords: ["FOTOCOPY", "PHOTOCOPY", "FOTOKOPI"],
    kode: "82100",
    reason: "Jasa Fotokopi & Penyiapan Dokumen",
    altKode: "18111",
    altReason: "Pencetakan Umum",
  },
  {
    keywords: ["JASA MURAL", "LUKIS DINDING"],
    kode: "90120",
    reason: "Aktivitas Penciptaan Karya Seni Rupa",
  },
  {
    keywords: ["FREELANCE MC", "PEMBAWA ACARA"],
    kode: "90200",
    reason: "Aktivitas Seni Pertunjukan & Hiburan Panggung",
  },
  {
    keywords: ["SERVICE JEMURAN", "REPARASI JEMURAN"],
    kode: "95240",
    reason: "Reparasi & Pemeliharaan Furnitur dan Perlengkapan Rumah",
  },
  {
    keywords: ["UMROH", "UMRAH", "BIRO PERJALANAN", "TRAVEL HAJI"],
    kode: "79122",
    reason: "Biro Perjalanan Ibadah Umrah & Haji",
  },
  {
    keywords: ["MENDONG", "ANYAMAN BAMBU", "ANYAMAN ROTAN", "ANYAMAN PANDAN"],
    kode: "16291",
    reason: "Industri Barang Anyaman",
  },
  {
    keywords: ["BAHAN BANGUNAN", "MATERIAL KONSTRUKSI", "MATERIAL BANGUNAN", "TOKO BANGUNAN"],
    excludeRe: /\b(PABRIK|PENGGERGAJIAN|PENGGILINGAN)\b/,
    kode: "47521",
    reason: "Perdagangan Eceran Bahan & Material Konstruksi",
  },
  {
    keywords: ["KELONTONG", "KELONTONGAN", "WARUNG HARIAN"],
    kode: "47112",
    reason: "Perdagangan Eceran Makanan/Minuman/Barang Harian",
  },
];

const STOP_WORDS = new Set([
  "dan", "yang", "untuk", "usaha", "jasa", "lainnya", "dari", "dengan", "di", "ke", "atau", "dalam",
  "berbagai", "macam", "serta", "seperti", "secara", "atas", "dasar", "tidak", "selain", "bukan",
  "kelompok", "mencakup", "termasuk", "ytdl", "adalah", "yaitu", "pada", "oleh", "ini", "bagian",
  "mulai", "hingga", "sampai", "sesuai", "menjadi", "melakukan", "milik", "sendiri", "orang", "sehari",
]);

const WEAK_MODIFIER_TERMS = new Set([
  "penjualan", "jual", "jualan", "menjual", "dagang", "pedagang", "penjual",
  "toko", "kios", "warung", "membuat", "pembuatan", "bikin", "produksi", "mengolah", "online",
  "keliling", "rumah", "umum", "khusus", "pekerjaan", "pekerja", "layanan", "penyedia", "penyediaan",
  "alat", "peralatan", "barang", "bahan", "produk", "kegiatan", "aktivitas", "mandiri", "perencanaan",
]);

const TOKEN_ALIAS = {
  prin: "print",
  ngeprint: "print",
  printing: "print",
  fc: "fotokopi",
  fotocopy: "fotokopi",
  photocopy: "fotokopi",
  service: "reparasi",
  servis: "reparasi",
  kripik: "keripik",
  meubel: "furnitur",
  mebel: "furnitur",
  afliator: "afiliasi",
  affiliator: "afiliasi",
  affiliate: "afiliasi",
  sopir: "pengemudi",
  supir: "pengemudi",
  asessoris: "aksesori",
  aksesoris: "aksesori",
  asesoris: "aksesori",
  laundry: "penatu",
  londry: "penatu",
  binatu: "penatu",
  tailor: "penjahitan",
  jait: "jahit",
  coffe: "kopi",
  coffee: "kopi",
  umroh: "umrah",
  wajit: "wajik",
  hantara: "hantaran",
  pakain: "pakaian",
  mngubah: "mengubah",
  laket: "paket",
  merauat: "meraut",
};

const FIELD_SYNONYMS = {
  penjualan: ["perdagangan", "eceran"],
  jual: ["perdagangan", "eceran"],
  jualan: ["perdagangan", "eceran"],
  menjual: ["perdagangan", "eceran"],
  dagang: ["perdagangan"],
  pedagang: ["perdagangan"],
  penjual: ["perdagangan", "eceran"],
  toko: ["perdagangan", "eceran"],
  kios: ["perdagangan", "eceran"],
  warung: ["perdagangan", "kedai", "makan"],
  agen: ["perdagangan", "agen"],
  grosir: ["perdagangan", "besar"],
  glosiran: ["perdagangan", "besar"],
  online: ["daring", "platform", "digital", "intermediasi", "perdagangan", "eceran"],
  daring: ["platform", "digital", "intermediasi", "perdagangan", "eceran"],
  olshop: ["daring", "platform", "digital", "perdagangan", "eceran"],
  afiliasi: ["platform", "digital", "intermediasi", "perdagangan", "periklanan"],
  membuat: ["industri", "pembuatan"],
  pembuatan: ["industri"],
  bikin: ["industri"],
  produksi: ["industri"],
  pabrik: ["industri"],
  pengrajin: ["industri", "kerajinan"],
  perajin: ["industri", "kerajinan"],
  jahit: ["penjahitan", "pakaian"],
  menjahit: ["penjahitan", "pakaian"],
  vermak: ["penjahitan", "pakaian"],
  bengkel: ["reparasi", "pemeliharaan"],
  reparasi: ["reparasi", "pemeliharaan"],
  bangunan: ["konstruksi", "material"],
  material: ["konstruksi"],
  travel: ["perjalanan", "biro"],
  kelontong: ["swalayan", "makanan", "eceran"],
  kelontongan: ["swalayan", "makanan", "eceran"],
  sembako: ["makanan", "eceran"],
  makanan: ["pangan", "makanan", "olaha"],
  oksigen: ["gas", "kimia"],
  kimia: ["kimia", "gas"],
  print: ["pencetakan", "pengetikan", "dokumen", "fotokopi", "penduplikasian"],
  cetak: ["pencetakan", "cetakan"],
  percetakan: ["pencetakan", "cetakan"],
  fotokopi: ["penduplikasian", "penyiapan", "dokumen", "pencetakan"],
  ketik: ["pengetikan", "dokumen", "penyiapan", "kantor"],
  pengetikan: ["dokumen", "penyiapan", "kantor", "administrasi"],
  kuliah: ["penyiapan", "dokumen", "pengetikan", "penduplikasian"],
  tugas: ["dokumen", "pengetikan", "penyiapan"],
  penyusunan: ["penyiapan", "pengetikan", "dokumen"],
  naskah: ["dokumen", "pengetikan", "pencetakan", "penyuntingan", "buku"],
  novel: ["buku", "pencetakan", "sastra", "cerpen", "penulisan"],
  cerpen: ["sastra", "penulisan", "pencetakan"],
  mc: ["pertunjukan", "hiburan", "panggung", "penunjang"],
  hiburan: ["pertunjukan", "kesenian", "panggung"],
  mural: ["pelukis", "seni", "rupa", "lukisan"],
  lukis: ["pelukis", "seni", "rupa"],
  odading: ["roti", "kue", "basah", "bakeri", "makanan"],
  wajik: ["kue", "basah", "makanan"],
  kicimpring: ["kerupuk", "keripik", "peyek", "makanan"],
  opak: ["kerupuk", "keripik", "peyek"],
  jemuran: ["perlengkapan", "rumah", "furnitur"],
  tampah: ["anyaman", "bambu", "rotan"],
  kapulaga: ["rempah", "pertanian", "bumbu", "makanan"],
  kapol: ["rempah", "pertanian", "bumbu"],
  emas: ["perhiasan", "logam", "mulia"],
  pengemudi: ["angkutan", "sewa", "penumpang", "darat"],
  pulsa: ["telekomunikasi", "seluler"],
  kuota: ["telekomunikasi", "internet"],
  quota: ["telekomunikasi", "internet"],
  konter: ["telekomunikasi", "komunikasi"],
  hp: ["telepon", "seluler", "komunikasi", "ponsel"],
  bensin: ["bahan", "bakar", "minyak", "bbm"],
  hajatan: ["acara", "pesta", "boga"],
  nikahan: ["acara", "pesta", "boga"],
  koki: ["makanan", "boga"],
  memasak: ["makanan", "boga"],
  dini: ["taman", "kanak", "prasekolah", "anak", "usia"],
  paud: ["taman", "kanak", "prasekolah", "anak", "usia"],
  tk: ["taman", "kanak", "prasekolah"],
  usia: ["anak", "prasekolah", "taman", "kanak"],
  anak: ["kanak", "taman", "prasekolah", "pendidikan"],
  madrasah: ["islam", "keagamaan", "pendidikan", "dasar", "menengah"],
  koprasi: ["eceran", "perdagangan", "konsumen"],
  koperasi: ["eceran", "perdagangan", "konsumen"],
  sablon: ["pencetakan", "kain", "plastik", "tekstil"],
  hantaran: ["pengepakan", "desain", "pengemasan"],
  parsel: ["pengepakan", "makanan", "pengemasan"],
};

const GENERIC_ACTION_TERMS = WEAK_MODIFIER_TERMS;

const TRADE_VERB_RE = /\b(jual|jualan|penjualan|penjual|menjual|beli|dagang|pedagang|perdagangan|toko|warung|kios|grosir|glosiran|eceran|pemasok)\b/;
const MAKE_VERB_RE = /\b(industri|produksi|memproduksi|membuat|pembuatan|bikin|mengolah|pengolahan|pabrik|pengrajin|perajin|jahit|menjahit|konveksi|bordir|rajut|sablon|mencetak|percetakan)\b/;
const SERVICE_VERB_RE = /\b(jasa|service|servis|reparasi|perbaikan|vermak|sewa|menyewakan|penyewaan|rental|pangkas|salon|laundry|londry|fotokopi|fotocopy|photocopy|pengetikan|ketik|print|prin|lukis|mural|mc|kursus|bimbel|mengajar|pengemudi|supir|sopir|las|bengkel|tambal)\b/;

let _index = null;

function canonicalizeToken(tok) {
  return TOKEN_ALIAS[tok] || tok;
}

function tokenizeText(text = "") {
  const raw = String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  return raw.map(canonicalizeToken);
}

function addPostings(map, key, idx) {
  let arr = map.get(key);
  if (!arr) {
    arr = [];
    map.set(key, arr);
  }
  arr.push(idx);
}

function ensureIndex() {
  if (_index) return _index;
  const items = [];
  const byCode = new Map();
  const docFreq = new Map();
  const posIndex = new Map();
  const prefix4Index = new Map();

  for (const row of masterRaw) {
    const kode = normalizeKbli(row.kode);
    if (!kode) continue;
    const kategori = normalizeCategory(row.kategori);
    const judul = String(row.judul || "").trim();
    const deskripsi = String(row.deskripsi || "").trim();

    const exclMatch = deskripsi.match(/\bKelompok ini tidak mencakup\b/i);
    const posDesc = exclMatch ? deskripsi.slice(0, exclMatch.index).trim() : deskripsi;
    const negDesc = exclMatch ? deskripsi.slice(exclMatch.index).trim() : "";

    const titleWords = tokenizeText(judul);
    const posDescWords = tokenizeText(posDesc);
    const negDescWords = tokenizeText(negDesc);
    const posWords = [...tokenizeText(`${kode} ${kategori}`), ...titleWords, ...posDescWords];
    const blob = `${kode} ${kategori} ${judul} ${deskripsi}`.toLowerCase();

    const itemIdx = items.length;
    const item = {
      _idx: itemIdx,
      kode,
      kategori,
      judul,
      deskripsi,
      _judulLow: judul.toLowerCase(),
      _blob: blob,
      _posBlob: `${kode} ${kategori} ${judul} ${posDesc}`.toLowerCase(),
      _titleWords: titleWords,
      _titleSet: new Set(titleWords),
      _posDescWords: posDescWords,
      _posDescSet: new Set(posDescWords),
      _negDescSet: new Set(negDescWords),
      _words: posWords,
      _wordSet: new Set(posWords),
    };

    items.push(item);
    byCode.set(kode, item);

    const uniqPosWords = new Set(posWords.filter((w) => w.length >= 2));
    const seenP4 = new Set();
    for (const w of uniqPosWords) {
      docFreq.set(w, (docFreq.get(w) || 0) + 1);
      addPostings(posIndex, w, itemIdx);
      if (w.length >= 4) {
        const p4 = w.slice(0, 4);
        if (!seenP4.has(p4)) {
          seenP4.add(p4);
          addPostings(prefix4Index, p4, itemIdx);
        }
      }
    }
  }

  _index = { items, byCode, docFreq, posIndex, prefix4Index };
  return _index;
}

function matchesTermInSet(set, words, term) {
  if (set.has(term)) return true;
  if (term.length >= 4) {
    return words.some((w) => w.startsWith(term));
  }
  return false;
}

function buildTokenGroups(text, index) {
  const { items, docFreq } = index;
  const rawTokens = tokenizeText(text);
  const coreTokens = rawTokens.filter((t) => !STOP_WORDS.has(t) && t.length >= 2);
  const activeTokens = coreTokens.length > 0 ? coreTokens : rawTokens.filter((t) => t.length >= 2);

  const seen = new Set();
  const groups = [];
  for (const t of activeTokens) {
    if (seen.has(t)) continue;
    seen.add(t);
    const syns = FIELD_SYNONYMS[t] || [];
    const primaryDf = docFreq.get(t) || items.length;
    const idf = Math.max(1, Math.log((items.length + 1) / (primaryDf + 0.5)));
    groups.push({ primary: t, variants: [t, ...syns], idf });
  }
  return groups;
}

function gatherCandidateIndices(allGroups, index, usePrefix = true) {
  const { posIndex, prefix4Index } = index;
  const idxSet = new Set();
  for (const g of allGroups) {
    let exactHitsForGroup = 0;
    for (const term of g.variants) {
      const exact = posIndex.get(term);
      if (exact) {
        exactHitsForGroup += exact.length;
        for (const idx of exact) idxSet.add(idx);
      }
    }
    if (usePrefix && exactHitsForGroup === 0 && g.primary.length >= 4) {
      const p4 = prefix4Index.get(g.primary.slice(0, 4));
      if (p4 && p4.length <= 80) {
        for (const idx of p4) idxSet.add(idx);
      }
    }
  }
  return idxSet;
}

function scoreGroupField(groups, it) {
  let score = 0;
  let topicHits = 0;
  let matchedCount = 0;
  const matchedTerms = [];

  for (const g of groups) {
    const isGeneric = GENERIC_ACTION_TERMS.has(g.primary);
    const inTitlePrimary = matchesTermInSet(it._titleSet, it._titleWords, g.primary);
    const inDescPrimary = !inTitlePrimary && matchesTermInSet(it._posDescSet, it._posDescWords, g.primary);

    if (inTitlePrimary || inDescPrimary) {
      matchedCount += 1;
      if (isGeneric) {
        score += 8;
      } else {
        topicHits += 1;
        const base = inTitlePrimary ? 46 : 22;
        const rareBoost = inTitlePrimary && g.idf >= 2.5 ? 55 : g.idf >= 3.0 ? 18 : 0;
        score += base * (1 + Math.min(2.8, g.idf * 0.6)) + rareBoost;
        matchedTerms.push(g.primary);
      }
      continue;
    }

    let matchedVar = null;
    let varInTitle = false;
    for (const v of g.variants) {
      if (v === g.primary) continue;
      if (matchesTermInSet(it._titleSet, it._titleWords, v)) {
        matchedVar = v;
        varInTitle = true;
        break;
      }
      if (matchesTermInSet(it._posDescSet, it._posDescWords, v)) {
        matchedVar = v;
        break;
      }
    }

    if (matchedVar) {
      matchedCount += 1;
      if (isGeneric) {
        score += 5;
      } else {
        topicHits += 1;
        const base = varInTitle ? 34 : 18;
        score += base * Math.min(2.4, 1 + g.idf * 0.4);
        matchedTerms.push(g.primary);
      }
    } else if (!isGeneric && it._negDescSet.has(g.primary)) {
      // Explicit exclusion clause in KBLI 2025 ("Kelompok ini tidak mencakup ...")
      score -= 22;
    }
  }

  return { score, topicHits, matchedCount, matchedTerms };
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

  const low = tokenizeText(text).join(" ");
  const isTrade = TRADE_VERB_RE.test(low);
  const isMake = MAKE_VERB_RE.test(low);
  const isRepairPersonal = /\b(bengkel|reparasi|pangkas|salon|penatu|vermak)\b/.test(low);
  const isDocOffice = /\b(fotokopi|pengetikan|administrasi|kesekretariatan|transkripsi|print|tugas kuliah)\b/.test(low) && !/\bpercetakan\b/.test(low);
  const isFoodStall = /\b(warung nasi|warteg|rumah makan|kedai|katering|catering|warkop|jajanan)\b/.test(low);

  if (isRepairPersonal && (!allowed || allowed.includes("T"))) return "T";
  if (isDocOffice && !isTrade && (!allowed || allowed.includes("O"))) return "O";
  if (isFoodStall && !isMake && (!allowed || allowed.includes("I"))) return "I";
  if (isTrade && !isMake && (!allowed || allowed.includes("G"))) return "G";
  if (isMake && !isTrade && (!allowed || allowed.includes("C"))) return "C";
  if (isTrade && (!allowed || allowed.includes("G"))) return "G";
  if (isMake && (!allowed || allowed.includes("C"))) return "C";

  if (fallbackKat && (!allowed || allowed.includes(fallbackKat))) return fallbackKat;
  return allowed ? allowed[0] : "";
}

export function searchMasterKbli(query = "", kategori = "", limit = 25, allowedCats = null) {
  const index = ensureIndex();
  const { items, docFreq } = index;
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

  if (!q) {
    const res = [];
    for (const it of items) {
      if (kat && it.kategori !== kat) continue;
      if (allowedSet && !allowedSet.has(it.kategori)) continue;
      res.push({ kode: it.kode, kategori: it.kategori, judul: it.judul, deskripsi: it.deskripsi });
      if (res.length >= limit) break;
    }
    return res;
  }

  if (codeDigits) {
    const scored = [];
    for (const it of items) {
      if (kat && it.kategori !== kat) continue;
      if (allowedSet && !allowedSet.has(it.kategori)) continue;
      if (it.kode === codeDigits || it.kode.startsWith(codeDigits) || it._posBlob.includes(codeDigits)) {
        let codeScore = 10;
        if (it.kode === codeDigits) codeScore = 500;
        else if (it.kode.startsWith(codeDigits)) codeScore = 300;
        else if (it.kode.includes(codeDigits)) codeScore = 150;
        scored.push([codeScore, it]);
      }
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].kode.localeCompare(b[1].kode));
    return scored.slice(0, limit).map(([, it]) => ({
      kode: it.kode,
      kategori: it.kategori,
      judul: it.judul,
      deskripsi: it.deskripsi,
    }));
  }

  const groups = buildTokenGroups(q, { items, docFreq });
  const candIdxs = gatherCandidateIndices(groups, index);
  const scored = [];

  for (const idx of candIdxs) {
    const it = items[idx];
    if (kat && it.kategori !== kat) continue;
    if (allowedSet && !allowedSet.has(it.kategori)) continue;

    const r = scoreGroupField(groups, it);
    if (r.matchedCount === 0) continue;

    let score = r.score + r.topicHits * 40;
    if (r.matchedCount === groups.length) score += 40;
    if (it._judulLow.includes(q)) score += 60;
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

/**
 * Multi-field KBLI recommender scoring Judul/Nama Usaha + Kegiatan Utama + Rincian Produk
 * against KBLI 2025 judul & positive deskripsi, respecting allowedCats and action intent.
 */
export function searchMasterKbliMulti(
  fields = {},
  { allowedCats = null, extraCodes = [], rankPriors = null, extraBonuses = null, candidateCodesOnly = false, limit = 10 } = {}
) {
  const index = ensureIndex();
  const { items, byCode } = index;

  const nama = String(fields.nama || "").trim();
  const kegiatan = String(fields.kegiatan || "").trim();
  const produk = String(fields.produk || "").trim();

  const kegGroups = buildTokenGroups(kegiatan, index);
  const prodGroups = buildTokenGroups(produk, index);
  const namaGroups = buildTokenGroups(nama, index);

  const allowedSet = Array.isArray(allowedCats) && allowedCats.length > 0 ? new Set(allowedCats) : null;
  const candIdxs = candidateCodesOnly
    ? new Set()
    : gatherCandidateIndices([...kegGroups, ...prodGroups, ...namaGroups], index, false);

  if (Array.isArray(extraCodes)) {
    for (const rawCode of extraCodes) {
      const code = normalizeKbli(rawCode);
      const it = byCode.get(code);
      if (it) candIdxs.add(it._idx);
    }
  }

  const kegLow = tokenizeText(`${kegiatan} ${nama}`).join(" ");
  const fullLow = tokenizeText(`${kegiatan} ${nama} ${produk}`).join(" ");
  const hasTrade = TRADE_VERB_RE.test(kegLow);
  const hasMake = MAKE_VERB_RE.test(kegLow);
  const hasService = SERVICE_VERB_RE.test(kegLow);
  const prefKat = inferPreferredCategory(`${kegiatan} ${nama} ${produk}`, "", allowedCats);

  const hasEduCue = /\b(pendidikan|sekolah|madrasah|pesantren|belajar|mengajar|kursus|pelatihan|bimbel|les|tk|paud|sd|smp|sma|sertifikasi|tutor|ngaji|mengaji|pengajian|tpq|tpa)\b/.test(fullLow);
  const hasMiningCue = /\b(tambang|pertambangan|galian|batubara|nikel|timah|bijih|pasir|kerikil|kuari|mineral|kapur)\b/.test(fullLow);
  const hasConstCue = /\b(konstruksi|bangunan|gedung|kontraktor|proyek|renovasi|pemasangan|instalasi|tukang|jembatan|jalan|irigasi|saluran|pengeboran)\b/.test(fullLow);
  const hasGovCue = /\b(pemerintah|pemerintahan|desa|kelurahan|kecamatan|kementerian|dinas|pertahanan|polri|tni)\b/.test(fullLow);

  const hasKegTopic = kegGroups.some((g) => !GENERIC_ACTION_TERMS.has(g.primary));
  const hasProdTopic = prodGroups.some((g) => !GENERIC_ACTION_TERMS.has(g.primary));
  const priorMap = rankPriors instanceof Map ? rankPriors : new Map();
  const bonusMap = extraBonuses instanceof Map ? extraBonuses : new Map();
  const hasFarmCue = /\b(tanam|tanaman|budidaya|budi daya|kebun|sawah|ternak|memelihara|pembibitan|panen|padi|ikan|tambak|petani)\b/.test(fullLow);

  const scored = [];
  for (const idx of candIdxs) {
    const it = items[idx];
    if (allowedSet && !allowedSet.has(it.kategori)) continue;

    const kegRes = kegGroups.length ? scoreGroupField(kegGroups, it) : { score: 0, topicHits: 0, matchedCount: 0, matchedTerms: [] };
    const prodRes = prodGroups.length ? scoreGroupField(prodGroups, it) : { score: 0, topicHits: 0, matchedCount: 0, matchedTerms: [] };
    const namaRes = namaGroups.length ? scoreGroupField(namaGroups, it) : { score: 0, topicHits: 0, matchedCount: 0, matchedTerms: [] };

    const uniqueTopicTerms = Array.from(
      new Set([...kegRes.matchedTerms, ...prodRes.matchedTerms, ...namaRes.matchedTerms])
    );
    const uniqueTopicCount = uniqueTopicTerms.length;
    const totalTopicHits = kegRes.topicHits + prodRes.topicHits + namaRes.topicHits;
    const fieldsCovered =
      (kegRes.topicHits > 0 ? 1 : 0) +
      (prodRes.topicHits > 0 ? 1 : 0) +
      (namaRes.topicHits > 0 ? 1 : 0);

    // Avoid amplifying a single repeated word across Nama/Kegiatan/Produk into a multi-field score spike
    const kegNewWeight = 1.65;
    const prodNewTerms = prodRes.matchedTerms.filter((t) => !kegRes.matchedTerms.includes(t)).length;
    const prodWeight = prodRes.topicHits > 0 ? (prodNewTerms > 0 ? 1.25 : 0.35) : 1.0;
    const namaNewTerms = namaRes.matchedTerms.filter(
      (t) => !kegRes.matchedTerms.includes(t) && !prodRes.matchedTerms.includes(t)
    ).length;
    const namaWeight = namaRes.topicHits > 0 ? (namaNewTerms > 0 ? 0.95 : 0.25) : 0.8;

    let totalScore = kegRes.score * kegNewWeight + prodRes.score * prodWeight + namaRes.score * namaWeight;

    // Cross-field synergy ONLY when at least 2 distinct topic concepts align across fields
    if (fieldsCovered >= 2 && uniqueTopicCount >= 2) {
      totalScore += (fieldsCovered - 1) * 90;
    } else if (hasKegTopic && hasProdTopic && kegRes.topicHits === 0 && namaRes.topicHits === 0 && prodRes.topicHits > 0) {
      // Guard against single-field traps (e.g. matching only "novel, cerpen" while ignoring "Jasa tugas kuliah" + "PRIN")
      totalScore *= 0.45;
    }

    const prior = priorMap.get(it.kode) || 0;
    const inSaranList = prior > 0;

    // Hard domain-cue guard for external Master candidates (non-GenAI) in highly specific sectors
    if (!inSaranList) {
      const canSkipSector = !allowedSet || allowedSet.size > 1;
      if (canSkipSector) {
        if (it.kategori === "Q" && !hasEduCue) continue;
        if (it.kategori === "B" && !hasMiningCue) continue;
        if (it.kategori === "F" && !hasConstCue) continue;
        if ((it.kategori === "P" || it.kategori === "U" || it.kategori === "V") && !hasGovCue) continue;
      }
    }

    // Sector-intent alignment & out-of-sector guardrails
    if (prefKat && it.kategori === prefKat) {
      totalScore += 135;
    }
    if (hasTrade && !hasMake && it.kategori === "C" && (!allowedSet || allowedSet.has("G"))) {
      totalScore -= 320;
    }
    if (hasTrade && !hasMake && !hasFarmCue && it.kategori === "A" && (!allowedSet || allowedSet.has("G"))) {
      totalScore -= 260;
    }
    if (hasTrade && !hasMake && it.kategori === "L" && (!allowedSet || allowedSet.has("G"))) {
      totalScore -= 260;
    }
    if (hasTrade && !hasMake && it.kategori === "L" && !/\b(bank|kredit|pinjaman|asuransi|gadai|saham|kripto|bulion|pembiayaan)\b/.test(fullLow)) {
      totalScore -= 300;
    }
    if (hasMake && !hasTrade && (it.kategori === "I" || it.kategori === "G") && (!allowedSet || allowedSet.has("C"))) {
      totalScore -= 150;
    }
    if (hasService && !hasMake && !hasTrade && it.kategori === "C" && !/\b(cetak|percetakan|sablon)\b/.test(kegLow)) {
      totalScore -= 60;
    }
    if (
      (it._judulLow.startsWith("industri mesin") || it._judulLow.includes("industri peralatan")) &&
      !/\b(mesin|pabrik|manufaktur)\b/.test(fullLow)
    ) {
      totalScore -= 260;
    }
    if (hasService && !/\b(masak|catering|katering|boga|makanan|makan|minum|nasi|kue|warung|kedai)\b/.test(kegLow) && it.kategori === "I") {
      totalScore -= 120;
    }
    if (
      it._judulLow.includes("intermediasi") &&
      !/\b(intermediasi|platform|aplikasi|online|daring|afiliasi|makelar|broker|perantara)\b/.test(fullLow)
    ) {
      totalScore -= 95;
    }

    const asalBonus =
      totalTopicHits >= 1 && !it._judulLow.includes("ytdl") && !/^96900|47192|47799|85699|74999$/.test(it.kode)
        ? bonusMap.get(it.kode) || 0
        : 0;
    if (it._judulLow.includes("ytdl")) {
      totalScore -= 260;
    }
    if (
      !inSaranList &&
      (it._judulLow.includes("ytdl") || it.kode.startsWith("91")) &&
      !/\b(museum|cagar|budaya|purbakala|warisan|arsip|perpustakaan)\b/.test(fullLow)
    ) {
      totalScore -= 300;
    }
    totalScore += prior + asalBonus;

    if (totalTopicHits === 0 && prior === 0 && totalScore <= 0) continue;

    scored.push({
      item: it,
      score: totalScore,
      totalTopicHits,
      fieldsCovered,
      kegHits: kegRes.topicHits,
      prodHits: prodRes.topicHits,
      namaHits: namaRes.topicHits,
      matchedTerms: [...new Set([...kegRes.matchedTerms, ...prodRes.matchedTerms, ...namaRes.matchedTerms])],
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.fieldsCovered - a.fieldsCovered ||
      b.totalTopicHits - a.totalTopicHits ||
      a.item.kode.localeCompare(b.item.kode)
  );

  return scored.slice(0, limit).map((x) => ({
    kode: x.item.kode,
    kategori: x.item.kategori,
    judul: x.item.judul,
    deskripsi: x.item.deskripsi,
    score: Math.round(x.score),
    fieldsCovered: x.fieldsCovered,
    kegHits: x.kegHits,
    prodHits: x.prodHits,
    namaHits: x.namaHits,
    matchedTerms: x.matchedTerms,
  }));
}

function hasKeywordPhrase(haystackUpper, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`).test(haystackUpper);
}

function findHintInText(searchUpper, fullUpper, { isTrade, isMake, allowedSet }) {
  for (const entry of KEYWORD_KBLI_HINTS) {
    if (!entry.keywords.some((kw) => hasKeywordPhrase(searchUpper, kw))) continue;
    if (entry.excludeRe && entry.excludeRe.test(fullUpper)) continue;

    const primaryRec = getMasterKbliItem(entry.kode);
    const altRec = entry.altKode ? getMasterKbliItem(entry.altKode) : null;

    const primaryAllowed = primaryRec && (!allowedSet || allowedSet.has(primaryRec.kategori));
    const altAllowed = altRec && (!allowedSet || allowedSet.has(altRec.kategori));

    if (altAllowed && isTrade && !isMake && primaryRec?.kategori === "C") {
      return { kode: altRec.kode, kategori: altRec.kategori, judul: altRec.judul, reason: entry.altReason || altRec.judul };
    }
    if (primaryAllowed) {
      return { kode: primaryRec.kode, kategori: primaryRec.kategori, judul: primaryRec.judul, reason: entry.reason };
    }
    if (altAllowed) {
      return { kode: altRec.kode, kategori: altRec.kategori, judul: altRec.judul, reason: entry.altReason || entry.reason };
    }
  }
  return null;
}

export function getKeywordHint(text, allowedCats = null, fields = null) {
  const rawStr = String(text || "");
  const upper = rawStr.toUpperCase();
  const activityStr = fields ? `${fields.kegiatan || ""} ${fields.produk || ""}`.trim() : "";
  const activityUpper = activityStr.toUpperCase();
  const low = tokenizeText(activityStr || rawStr).join(" ");
  const isTrade = TRADE_VERB_RE.test(low);
  const isMake = MAKE_VERB_RE.test(low);
  const allowedSet = Array.isArray(allowedCats) && allowedCats.length > 0 ? new Set(allowedCats) : null;

  // Islamic preschool check (RA / Raudhatul Athfal / Bustanul Athfal) before secular TK 85102
  if (/\bRA\b/i.test(rawStr) && /\b(USIA DINI|PAUD|ANAK|TK|PENDIDIKAN)\b/i.test(upper)) {
    const rec85103 = getMasterKbliItem("85103");
    if (rec85103 && (!allowedSet || allowedSet.has(rec85103.kategori))) {
      return { kode: "85103", kategori: rec85103.kategori, judul: rec85103.judul, reason: "Pendidikan Prasekolah Keagamaan Islam (RA/PAUD)" };
    }
  }

  // Prefer explicit match inside Kegiatan + Produk before falling back to Nama Usaha
  if (activityUpper) {
    const fromActivity = findHintInText(activityUpper, upper, { isTrade, isMake, allowedSet });
    if (fromActivity) return fromActivity;
  }
  return findHintInText(upper, upper, { isTrade, isMake, allowedSet });
}

/** Builds a clean, uniform Kolom M ("Deskripsi Usulan") string for KBLI Konfirmasi Data without #DC_ codes. */
export function formatKbliKonfirmasiDeskripsi({ rec = {}, kbliFinal = "", alasan = "" } = {}) {
  const code = normalizeKbli(kbliFinal || rec?.rec_kbli || rec?.kbli_asal);
  const masterItem = code ? getMasterKbliItem(code) : null;
  const masterTitle =
    masterItem?.judul ||
    (code && code === normalizeKbli(rec?.rec_kbli) ? String(rec?.rec_judul || "").trim() : "") ||
    "";

  const cleaned = String(alasan || "")
    .replace(/^#DC_\d{2}:\s*/i, "")
    .trim();

  if (/^Perbaikan KBLI\b/i.test(cleaned)) {
    return cleaned;
  }

  const isSystemNoise =
    !cleaned ||
    /^Mengikuti saran$/i.test(cleaned) ||
    /^Sesuai kondisi lapangan$/i.test(cleaned) ||
    /^Layer\s+\d/i.test(cleaned) ||
    /^Cocok\s+(rincian|uraian|aturan|kata)/i.test(cleaned) ||
    /^Perlu cek/i.test(cleaned) ||
    /^Perbaikan KBLI dari\s+\d+/i.test(cleaned);

  if (isSystemNoise) {
    return masterTitle ? `Perbaikan KBLI: ${masterTitle}` : code ? `Perbaikan KBLI (${code})` : "Perbaikan KBLI";
  }

  if (masterTitle) {
    if (cleaned.toLowerCase().includes(masterTitle.toLowerCase())) {
      return `Perbaikan KBLI: ${cleaned}`;
    }
    return `Perbaikan KBLI: ${masterTitle} (${cleaned})`;
  }

  return `Perbaikan KBLI: ${cleaned}`;
}
