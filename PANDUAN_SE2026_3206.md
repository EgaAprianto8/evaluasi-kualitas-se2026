# Panduan Sederhana Kualitas Data SE2026 — Kabupaten Tasikmalaya (`3206`)

Dokumen ini merangkum seluruh alur kerja pemeriksaan kualitas data SE2026 dengan **bahasa sehari-hari**, supaya mudah dipahami tanpa perlu pusing dengan istilah teknis.

---

## 1. Inti Pekerjaan Tim `3206` (Hanya 4 Hal Utama)

Dari sekian banyak file di folder SharePoint Provinsi Jawa Barat, pekerjaan tim Kabupaten Tasikmalaya (`3206`) sebenarnya hanya berputar pada 4 tugas ini:

1. **Pantau Posisi Data (`Dashboard Monitoring`)**
   Melihat gambaran umum angka `3206` dibanding kabupaten/kota lain, supaya cepat sadar kalau ada sektor atau jumlah usaha yang terlihat janggal.
2. **Periksa & Perbaiki Kode KBLI (`3206.xlsx` — 4.893 usaha)**
   Mengecek daftar usaha yang kode usahanya (`KBLI 5 digit`) dicurigai tidak sesuai dengan keterangan kegiatan usaha yang dicatat petugas lapangan.
3. **Cek Usaha dengan Nilai Tambah Minus & Data Ekstrim (`Tabulasi NTB` & `Data Ekstrim`)**
   - Mencari jenis usaha (KBLI) yang total pendapatannya lebih kecil daripada total biayanya (**NTB minus**).
   - Memeriksa **3 usaha** di `3206` yang angkanya terlalu ekstrem (contoh: bengkel tercatat punya `4.000.000` pekerja).
   - Jika butuh melihat *daftar usaha di balik angka rekap*, tim daerah bisa mengirim permintaan ke Tim IT Provinsi lewat tabel **Permintaan IPAS**.
4. **Kumpulkan Semua Hasil Perbaikan ke File Konfirmasi (`3206_Konfirmasi_Data.xlsx`)**
   Semua usaha yang kode KBLI atau angka keuangannya diperbaiki dimasukkan ke sheet sektor yang sesuai, diberi kode alasan (`#DC_00` s.d. `#DC_04`), lalu hasil akhirnya diunggah kembali ke OneDrive Provinsi.

---

## 2. Daftar 6 File Kerja & Fungsinya

| Nama File | Isinya Apa? | Dipakai Untuk Apa? |
| :--- | :--- | :--- |
| `PUBLIKASI__1._Sebaran_Usaha...xlsx` | Angka perbandingan antar Kab/Kota di Jabar | Melihat posisi `3206` dan mengecek jika ada angka janggal dibanding daerah lain |
| `3206.xlsx` | **4.893 usaha** yang KBLI-nya perlu dicek | Dicek satu per satu atau per kelompok usaha untuk menentukan KBLI 2025 yang benar |
| `3206_Tabulasi_KBLI_5_Digit...xlsx` | Rekap nilai pendapatan, biaya & NTB per KBLI (`954` KBLI) | Mencari kode KBLI mana yang NTB-nya minus (rugi/salah entri biaya) |
| `Data_Ekstrim.xlsx` | Daftar usaha berangka tidak wajar se-Jabar (**3 usaha `3206`**) | Bahan konfirmasi angka pekerja, pendapatan, biaya, dan aset |
| `Permintaan_Eksplorasi_data_IPAS.xlsx` | Formulir permintaan tarik data usaha ke Tim IT Provinsi (`IPDS 3200`) | Mengajukan permintaan jika perlu tahu nama usaha penyumbang anomali di KBLI tertentu |
| `3206_Konfirmasi_Data.xlsx` | Formulir laporan final berisi tabulasi per sektor | Tempat menyalin semua hasil perbaikan `3206` sebelum diserahkan ke Provinsi |

---

## 3. Kamus Singkat Istilah yang Sering Bikin Bingung

### A. Tentang Pengecekan KBLI (`3206.xlsx`)
* **KBLI (5 digit) & Kategori (`A` s.d. `V`):** Kode klasifikasi jenis usaha resmi. *Penting:* kode yang berawalan nol seperti `02402` di Excel sering terpotong menjadi `2402`, padahal di pelaporan harus tetap 5 digit (`02402`).
* **`LAYER_1`:** Usaha terdeteksi salah karena **Kategori KBLI bentrok dengan jawaban Rincian 13b** (atau kodenya kosong / `99999`).
* **`LAYER_3`:** Kategori sudah sesuai R13b, tetapi **kode KBLI dicurigai tidak nyambung dengan teks Kegiatan Utama / Produk** yang ditulis petugas.
* **GenAI (`Flag GenAI` & `Saran 1–5 GenAI`):** Ini **bukan AI dari web lokal ini**, melainkan hasil pengecekan AI yang sudah dilakukan **Tim Kualitas BPS Provinsi** langsung di dalam Excel `3206.xlsx`:
  * `SESUAI`: KBLI petugas dianggap cocok oleh AI Provinsi (tetapi tetap harus dicek apabila terkena aturan `LAYER_1`).
  * `TIDAK_SESUAI`: KBLI petugas tidak masuk dalam 5 tebakan teratas AI Provinsi.
  * `AMBIGU`: Keterangan usaha kurang jelas atau kode KBLI asalnya kosong/`99999`.
  * *Catatan penting:* **Saran GenAI hanya petunjuk awal, bukan jawaban pasti.** Tetap utamakan membaca kolom **Nama Usaha + Kegiatan + Produk**.

### B. Tentang Nilai Tambah (NTB), Data Ekstrim, dan Request IPAS
* **NTB (Nilai Tambah Bruto):** Selisih antara output/pendapatan dengan biaya produksi/pembelian barang dagangan. Kalau biayanya tercatat jauh lebih besar dari pendapatan (misalnya tertukar antara biaya produksi dan biaya pembelian barang dagangan, atau salah ketik nol), hasilnya menjadi **NTB Minus**.
* **Request IPAS:** Tiket permintaan ke **Tim IT / IPDS Provinsi (`3200`)** untuk menarik daftar usaha (data mikro) berdasarkan syarat tertentu, karena di file Tabulasi NTB yang terlihat baru angka rekap per KBLI, belum terlihat nama usahanya.
* **Data Ekstrim (`3` usaha di `3206`):** Tiga kasus nyata `3206` yang tercatat di `Data_Ekstrim.xlsx` adalah:
  1. `BENGKEL BINTANG JAYA 2` (tenaga kerja tercatat 4 juta orang)
  2. `RSUD KIAI HAJI ZAINAL MUSTHAFA KABUPATEN TASIKMALAYA`
  3. `HINI DAIKI INDONESIA, PT`

### C. Tentang Pengisian File Konfirmasi (`3206_Konfirmasi_Data.xlsx`)
* **Pemisahan Sheet Sektor (PJK):** File Konfirmasi memisahkan data ke beberapa sheet berdasarkan sektor penanggung jawabnya (`A`, `B,D,E`, `C`, `F`, `G,H`, `I,J,K,L,S,T(95)`, `M,N,O,Q, R(86,88906-88907)`, `R(87,88101-88905),T(94)`, dan `V`).
* **Kode Catatan / Remark (`#DC_00` – `#DC_04`):**
  * `#DC_00` — Data sesuai kondisi lapangan, tidak berubah
  * `#DC_01` — Salah paham konsep petugas atau salah entri kuesioner
  * `#DC_02` — Hasil konfirmasi / kunjungan ulang ke responden
  * `#DC_03` — Bersumber dari survei rutin / data administrasi lain
  * `#DC_04` — Informasi/metode lain di luar kriteria di atas

---

## 4. Urutan Kerja yang Paling Aman & Praktis

1. **Gunakan Mode Simulasi terlebih dahulu** saat mencoba atau meninjau data (aman, tidak mengubah file apa pun di disk).
2. Mulai dari **Cek KBLI**: saring usaha yang sejenis (misal *penjahit*, *warung*, *bengkel*, *PAUD*) agar bisa dicek lebih cepat dengan tetap melihat `Kegiatan Utama` & `Produk`.
3. Lanjutkan memeriksa **NTB Minus & 3 Usaha Ekstrim**: catat jika ada KBLI yang perlu dimintakan daftar usahanya ke Provinsi (**Permintaan IPAS**), dan hitung angka usulan perbaikan untuk kasus ekstrim.
4. Simpan progres ke file checkpoint JSON (`.json`) di komputer Anda agar pekerjaan bisa dilanjutkan kapan saja atau dibagikan ke anggota tim `3206` lain via Upload Checkpoint.
5. **Seluruh file Excel diproses langsung di browser Anda (tidak dikirim ke server internet maupun SharePoint).** Saat Mode Kerja Nyata diaktifkan, hasil unduhan `.xlsx` tetap Anda review sendiri terlebih dahulu sebelum diunggah secara manual ke OneDrive Provinsi.

---

## 5. Cara Deploy ke Vercel dengan Aman (Login 1 Akun `bps3206`)

Proyek ini sudah disiapkan agar dapat langsung di-push ke **GitHub Private** lalu di-hosting ke **Vercel**:

1. **Pastikan Data BPS Tidak Ikut Ter-push:** File `.gitignore` dan `.vercelignore` sudah otomatis memblokir `data/input/`, `data/checkpoints/`, `data/exports/`, `*.xlsx`, dan `.env.local` agar data mikro usaha tidak pernah masuk GitHub maupun server Vercel.
2. **Atur Environment Variables di Vercel** (*Project Settings → Environment Variables*):
   - `AUTH_USER` = `bps3206`
   - `AUTH_PASSWORD` = kata sandi tim `3206` yang Anda inginkan
   - `AUTH_SECRET` = teks acak panjang (minimal 32 karakter)
3. **Cara Pakai Setelah Web Vercel Dibuka:**
   - Buka link Vercel → login menggunakan ID `bps3206` dan kata sandi Anda.
   - Di halaman **Beranda**, klik **Pilih Folder OneDrive Lokal** *(di Chrome/Edge)* untuk langsung menarik file terbaru dari folder OneDrive yang tersinkron di laptop, atau unggah file `.xlsx` secara langsung.
   - Untuk berbagi progres antar anggota tim `3206`, gunakan menu **Checkpoint** (`Unduh Checkpoint .json` / `Muat File Checkpoint`).
