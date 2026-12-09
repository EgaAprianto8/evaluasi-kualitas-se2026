/** BPS SE2026 Satker 3206 constants, official sector rules, and questionnaire variables. */

export const SATKER_CODE = "3206";
export const SATKER_NAME = "Kabupaten Tasikmalaya";

export const NTB_RATIO_RANGES = {
  A: { label: "Pertanian, Kehutanan, dan Perikanan", min: 0.6694897, max: 0.878262 },
  B: { label: "Pertambangan dan Penggalian", min: 0.5942059, max: 0.6716045 },
  C: { label: "Industri Pengolahan", min: 0.3374526, max: 0.7720449 },
  D: { label: "Pengadaan Listrik dan Gas", min: 0.1008974, max: 0.6706738 },
  E: { label: "Pengadaan Air, Pengelolaan Sampah, Limbah", min: 0.6034608, max: 0.6034608 },
  F: { label: "Konstruksi", min: 0.4291593, max: 0.4291593 },
  G: { label: "Perdagangan Besar dan Eceran; Reparasi Mobil & Motor", min: 0.7086587, max: 0.738484 },
  H: { label: "Transportasi dan Pergudangan", min: 0.3443854, max: 0.6111054 },
  I: { label: "Penyediaan Akomodasi dan Makan Minum", min: 0.4585873, max: 0.6407699 },
  J: { label: "Aktivitas Penerbitan, Penyiaran, dan Konten", min: 0.6582902, max: 0.6582902 },
  K: { label: "Telekomunikasi dan Aktivitas Pemrograman IT", min: 0.6582902, max: 0.6582902 },
  L: { label: "Jasa Keuangan dan Asuransi", min: 0.6880838, max: 0.8218542 },
  M: { label: "Real Estat", min: 0.8677771, max: 0.8677771 },
  N: { label: "Aktivitas Profesional, Ilmiah, dan Teknis", min: 0.5952136, max: 0.5952136 },
  O: { label: "Aktivitas Penyewaan, Ketenagakerjaan, Penunjang Usaha", min: 0.5952136, max: 0.5952136 },
  P: { label: "Administrasi Pemerintahan dan Pertahanan", min: 0.6035018, max: 0.6035018 },
  Q: { label: "Jasa Pendidikan", min: 0.7043665, max: 0.7043665 },
  R: { label: "Jasa Kesehatan dan Kegiatan Sosial", min: 0.5400133, max: 0.5400133 },
  S: { label: "Kesenian, Hiburan, Rekreasi & Jasa Lainnya", min: 0.68, max: 0.68 },
  T: { label: "Aktivitas Jasa Lainnya / Organisasi / Reparasi Personal", min: 0.68, max: 0.68 },
  U: { label: "Aktivitas Rumah Tangga Sebagai Pemberi Kerja", min: 0.68, max: 0.68 },
  V: { label: "Aktivitas Badan Internasional dan Ekstrateritorial", min: 0.68, max: 0.68 },
};

export const SPECIAL_NTB_CATEGORIES = new Set(["N", "S", "L", "T", "J", "H"]);

export const REMARK_CODES = {
  "#DC_00": "Data sesuai kondisi lapangan, tidak mengalami perubahan",
  "#DC_01": "Kesalahan pemahaman petugas terhadap konsep atau kesalahan entri kuesioner",
  "#DC_02": "Hasil konfirmasi/revisit kepada responden",
  "#DC_03": "Informasi bersumber dari survei rutin/data administrasi",
  "#DC_04": "Metode atau informasi lain di luar kriteria #DC_01–#DC_03",
};

export const PJK_SHEETS = [
  "A",
  "B,D,E",
  "C",
  "F",
  "I,J,K,L,S,T(95)",
  "G,H",
  "V",
  "M,N,O,Q, R(86,88906-88907)",
  "R(87,88101-88905),T(94)",
];

export const SIMPLE_CATEGORY_TO_SHEET = {
  A: "A",
  B: "B,D,E",
  D: "B,D,E",
  E: "B,D,E",
  C: "C",
  F: "F",
  G: "G,H",
  H: "G,H",
  I: "I,J,K,L,S,T(95)",
  J: "I,J,K,L,S,T(95)",
  K: "I,J,K,L,S,T(95)",
  L: "I,J,K,L,S,T(95)",
  S: "I,J,K,L,S,T(95)",
  M: "M,N,O,Q, R(86,88906-88907)",
  N: "M,N,O,Q, R(86,88906-88907)",
  O: "M,N,O,Q, R(86,88906-88907)",
  Q: "M,N,O,Q, R(86,88906-88907)",
  V: "V",
};

export const R_NERACA_PROD_EXTRA = new Set(["88906", "88907"]);

export const STD_VARS = {
  UMKM: {
    kbli: "[Blok II] R13g. Kode KBLI",
    kategori: "[Blok II] R13h. Kategori lapangan usaha",
    kegiatan: "[Blok II] R13a. Kegiatan utama usaha/perusahaan",
    produk: "[Blok II] R13f. Produk utama yang dihasilkan",
    tk_laki: "[Blok II] R24a1. Pekerja laki-laki",
    tk_pr: "[Blok II] R24b1. Pekerja perempuan",
    tk_total: "[Blok II] R24c1. Total pekerja (laki-laki + perempuan)",
    upah: "[Blok II] R26a. Pengeluaran 2025: upah dan gaji, serta jaminan sosial pegawai",
    biaya_produksi: "[Blok II] R26b. Pengeluaran 2025: biaya produksi",
    biaya_pembelian: "[Blok II] R26c. Pengeluaran 2025: biaya pembelian barang yang terjual",
    operasional: "[Blok II] R26d. Pengeluaran 2025: biaya operasional",
    non_operasional: "[Blok II] R26e. Pengeluaran 2025: biaya nonoperasional",
    total_pengeluaran: "[Blok II] R26f. Pengeluaran 2025: total pengeluaran",
    pendapatan_utama: "[Blok II] R27a. Pendapatan 2025: nilai produksi/penjualan/pendapatan barang dan jasa",
    pendapatan_lain: "[Blok II] R27b. Pendapatan 2025: pendapatan lainnya",
    total_pendapatan: "[Blok II] R27c. Pendapatan 2025: total nilai produksi/penjualan/pendapatan",
    aset_tanah: "[Blok II] R28a. Nilai aset tanah dan bangunan (31 Des 2025)",
    aset_lain: "[Blok II] R28b. Nilai aset selain tanah dan bangunan (31 Des 2025)",
    total_aset: "[Blok II] R28c. Nilai total aset (31 Des 2025)",
  },
  UB: {
    kbli: "[Blok I] R9g. Kode KBLI",
    kategori: "[Blok I] R9h. Kategori lapangan usaha",
    kegiatan: "[Blok I] R9a. Kegiatan utama perusahaan",
    produk: "[Blok I] R9f. Produk utama yang dihasilkan",
    tk_laki: "[Blok I] R20a. Jumlah pekerja laki-laki",
    tk_pr: "[Blok I] R20b. Jumlah pekerja perempuan",
    tk_total: "[Blok I] R20c. Total pekerja",
    upah: "[Blok I] R22a. Pengeluaran 2025: upah dan gaji, serta jaminan sosial pegawai",
    biaya_produksi: "[Blok I] R22b. Pengeluaran 2025: biaya produksi",
    biaya_pembelian: "[Blok I] R22c. Pengeluaran 2025: biaya pembelian barang yang terjual",
    operasional: "[Blok I] R22d. Pengeluaran 2025: biaya operasional",
    non_operasional: "[Blok I] R22e. Pengeluaran 2025: biaya nonoperasional",
    total_pengeluaran: "[Blok I] R22f. Pengeluaran 2025: total pengeluaran",
    pendapatan_utama: "[Blok I] R23a. Pendapatan 2025: nilai produksi/penjualan/pendapatan barang dan jasa",
    pendapatan_lain: "[Blok I] R23b. Pendapatan 2025: pendapatan lainnya",
    total_pendapatan: "[Blok I] R23c. Pendapatan 2025: total nilai produksi/penjualan/pendapatan",
    aset_tanah: "[Blok I] R24a. Nilai aset tanah dan bangunan (31 Des 2025)",
    aset_lain: "[Blok I] R24b. Nilai aset selain tanah dan bangunan (31 Des 2025)",
    total_aset: "[Blok I] R24c. Nilai total aset (31 Des 2025)",
  },
};

export const SE2026_SOURCE_URL = "https://s.bps.go.id/32_KualitasSE2026";

/** Batas jam peringatan batch Menunggu disetor ganda (mudah diubah antara 3-5 jam). */
export const EXPORT_DUPLICATE_WARN_HOURS = 3;

export const EXPORT_KIND_LABELS = {
  konfirmasi: "Konfirmasi Data",
  kbli: "KBLI Terverifikasi",
  ipas: "Permintaan IPAS",
};

export const EXPORT_BATCH_STATUS_LABELS = {
  MENUNGGU_DISETOR: "Menunggu disetor",
  DISETOR: "Disetor",
  DIGANTIKAN: "Digantikan",
  DIBATALKAN: "Dibatalkan",
};

export const SE2026_PORTAL_LINKS = {
  panduan: "https://s.bps.go.id/32_KualitasSE2026/i/204",
  dashboard: "https://s.bps.go.id/32_KualitasSE2026/i/76",
  kbli: "https://license365bps-my.sharepoint.com/personal/diana_fitrisia_license365bps_onmicrosoft_com/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fdiana%5Ffitrisia%5Flicense365bps%5Fonmicrosoft%5Fcom%2FDocuments%2F1%2E%20SE2026%2FCek%20IPAS%2F00%2E%20Cek%20KBLI%20Kako&ga=1",
  ekstrim: "https://s.bps.go.id/32_KualitasSE2026/i/187",
  ntb: "https://s.bps.go.id/32_KualitasSE2026/i/75",
  sosialEkonomi: "https://s.bps.go.id/32_KualitasSE2026/i/205",
  konfirmasi: "https://license365bps-my.sharepoint.com/personal/diana_fitrisia_license365bps_onmicrosoft_com/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fdiana%5Ffitrisia%5Flicense365bps%5Fonmicrosoft%5Fcom%2FDocuments%2F1%2E%20SE2026%2FCek%20IPAS%2F02%2E%20Template%20Konfirmasi%20data&ga=1",
  ipas: "https://license365bps-my.sharepoint.com/personal/diana_fitrisia_license365bps_onmicrosoft_com/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fdiana%5Ffitrisia%5Flicense365bps%5Fonmicrosoft%5Fcom%2FDocuments%2F1%2E%20SE2026%2FCek%20IPAS%2F04%2E%20Usulan%20Eksplorasi%20Ipas&ga=1",
};

export const INPUT_SLOT_LABELS = {
  kbli: "Daftar Cek KBLI (.xlsx)",
  ntb: "Tabulasi NTB per KBLI",
  ekstrim: "Data Ekstrim",
  konfirmasi: "Template Konfirmasi Data",
  ipas: "Permintaan Data (IPAS)",
  dashboard: "Monitoring Sebaran Usaha",
};

export const INPUT_UPLOAD_GUIDE = [
  {
    key: "kbli",
    label: "Daftar Cek KBLI",
    portalNav: "02. KBLI",
    portalUrl: SE2026_PORTAL_LINKS.kbli,
    pattern: "<kode_wilayah>.xlsx",
    menu: "Cek KBLI",
    priority: "Utama",
    desc: "Daftar usaha untuk pengecekan dan perbaikan kode KBLI 2025.",
  },
  {
    key: "konfirmasi",
    label: "Template Konfirmasi Data",
    portalNav: "06.Usulan Perbaikan",
    portalUrl: SE2026_PORTAL_LINKS.konfirmasi,
    pattern: "<kode_wilayah>_Konfirmasi_Data.xlsx",
    menu: "Hasil & Export",
    priority: "Utama",
    desc: "Template resmi 9 sheet PJK (unduh dari menu 06.Usulan Perbaikan) untuk menulis hasil perbaikan KBLI & NTB.",
  },
  {
    key: "ntb",
    label: "Tabulasi NTB per KBLI",
    portalNav: "04. NTB",
    portalUrl: SE2026_PORTAL_LINKS.ntb,
    pattern: "<kode_wilayah>_Tabulasi_KBLI_5_Digit_*.xlsx",
    menu: "Minus & Ekstrim",
    priority: "Utama",
    desc: "Rekap nilai tambah (NTB) minus per KBLI untuk saran perbaikan & request IPAS.",
  },
  {
    key: "ekstrim",
    label: "Data Ekstrim",
    portalNav: "03. Nilai Ekstrim",
    portalUrl: SE2026_PORTAL_LINKS.ekstrim,
    pattern: "Data_Ekstrim.xlsx",
    menu: "Minus & Ekstrim",
    priority: "Utama",
    desc: "Daftar usaha berangka ekstrim se-provinsi (otomatis disaring per wilayah).",
  },
  {
    key: "ipas",
    label: "Permintaan Data (IPAS)",
    portalNav: "07. Permintaan Eksplorasi IPAS",
    portalUrl: SE2026_PORTAL_LINKS.ipas,
    pattern: "Permintaan_Eksplorasi_data_IPAS.xlsx",
    menu: "Permintaan Data",
    priority: "Opsional",
    desc: "Formulir pengajuan tarik daftar usaha ke Tim Provinsi jika NTB butuh rincian mikro.",
  },
  {
    key: "dashboard",
    label: "Monitoring Sebaran Usaha",
    portalNav: "01. Tabel Dashboard Data Processing → Usaha",
    portalUrl: SE2026_PORTAL_LINKS.dashboard,
    pattern: "[PUBLIKASI]_1._Sebaran_Usaha_Menurut_Status_Badan_Usaha_*.xlsx",
    menu: "Data & File → Sebaran Usaha",
    priority: "Opsional",
    desc: "Tabel publikasi sebaran badan usaha antar wilayah pada halaman Data & File.",
  },
];

export function detectInputKindByFilename(filename) {
  const f = String(filename || "").trim().toLowerCase();
  if (!f.endsWith(".xlsx") || f.startsWith("~$")) return null;
  if (f.includes("konfirmasi")) return "konfirmasi";
  if (f.includes("tabulasi")) return "ntb";
  if (f.includes("ekstrim") || f.includes("ekstrem")) return "ekstrim";
  if (f.includes("ipas")) return "ipas";
  if (f.includes("publikasi") || f.includes("sebaran") || f.includes("dashboard")) return "dashboard";
  if (/^\d{4}(?:[ _(-].*)?\.xlsx$/.test(f)) return "kbli";
  return null;
}
