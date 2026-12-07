"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Upload, FolderSync, RotateCcw, CheckCircle2, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import Modal from "@/components/Modal";
import Badge from "@/components/Badge";
import UploadGuideList from "@/components/UploadGuideList";
import { isFolderPickerSupported } from "@/lib/engines/folderSync";
import { fmtDraftNilai } from "@/lib/formatters";
import { useSession } from "@/context/SessionContext";

export function PreviewModal() {
  const { previewOpen, setPreviewOpen, previewData } = useSession();
  const k = previewData?.kbli || {};
  const c = previewData?.konfirmasi || {};
  const ip = previewData?.ipas || {};
  const sheets = Object.entries(c.by_sheet || {});

  return (
    <Modal
      open={previewOpen}
      onClose={() => setPreviewOpen(false)}
      title="Preview Hasil Export"
      subtitle="Ringkasan perubahan KBLI, draft Konfirmasi Data, dan permintaan IPAS sebelum diunduh ke Excel."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs font-medium text-slate-500">Perubahan KBLI</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{k.total_reviewed || 0}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Diubah: {k.changed_count || 0} · Tetap: {k.kept_count || 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs font-medium text-slate-500">Draft Konfirmasi</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{c.total_drafts || 0}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Siap kirim: {c.valid_count || 0} · Perlu cek: {c.invalid_count || 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs font-medium text-slate-500">Permintaan IPAS</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{ip.total_drafts || 0}</div>
            <div className="mt-0.5 text-xs text-slate-500">Antrean ke IT Provinsi</div>
          </div>
        </div>

        {sheets.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Tujuan Sheet Sektor
            </div>
            <div className="flex flex-wrap gap-2">
              {sheets.map(([sheet, count]) => (
                <Badge key={sheet} tone="blue">
                  {sheet}: {count} baris
                </Badge>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Contoh Perubahan KBLI (Sebelum → Sesudah)
          </div>
          {k.samples?.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Nama Usaha</th>
                    <th className="px-3 py-2 font-medium">Sebelum</th>
                    <th className="px-3 py-2 font-medium">Sesudah</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {k.samples.slice(0, 8).map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-medium text-slate-800">{row.nama_usaha}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{row.before}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-blue-700">{row.after}</td>
                      <td className="px-3 py-2">
                        <Badge tone="emerald">
                          {row.status_verifikasi || (row.changed ? "Diubah" : "Tetap")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 py-4 text-center text-xs text-slate-400">
              Belum ada perubahan KBLI yang dicatat di sesi ini.
            </p>
          )}
        </div>

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Contoh Baris File Konfirmasi
          </div>
          {c.samples?.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Sheet</th>
                    <th className="px-3 py-2 font-medium">Usaha</th>
                    <th className="px-3 py-2 font-medium">Rincian</th>
                    <th className="px-3 py-2 font-medium">Nilai Baru</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {c.samples.slice(0, 8).map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 text-slate-600">{row.sheet}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{row.nama_usaha}</td>
                      <td className="px-3 py-2 text-slate-600">{row.variabel}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                        {fmtDraftNilai(row.variabel, row.nilai_usulan)}
                      </td>
                      <td className="px-3 py-2">
                        {row.valid ? (
                          <Badge tone="emerald">
                            <CheckCircle2 className="h-3 w-3" /> Valid
                          </Badge>
                        ) : (
                          <Badge tone="rose">
                            <AlertCircle className="h-3 w-3" /> Perlu Cek
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 py-4 text-center text-xs text-slate-400">
              Belum ada draft untuk File Konfirmasi.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function CheckpointModal() {
  const { checkpointOpen, setCheckpointOpen, summary, downloadCheckpoint, uploadCheckpoint, resetSession } =
    useSession();
  const [mergeMode, setMergeMode] = useState("merge");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const r = await uploadCheckpoint(file, mergeMode);
      toast.success(
        `Checkpoint dimuat (${r.restored_kbli || 0} KBLI, ${r.restored_konfirmasi || 0} konfirmasi).`
      );
      setCheckpointOpen(false);
    } catch (err) {
      toast.error(err.message || "Gagal memuat file checkpoint.");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await resetSession();
      toast.success("Sesi pekerjaan di layar dibersihkan.");
      setCheckpointOpen(false);
    } catch (err) {
      toast.error(err.message || "Gagal mereset sesi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={checkpointOpen}
      onClose={() => setCheckpointOpen(false)}
      title="Simpan & Lanjutkan Pekerjaan (Checkpoint)"
      subtitle="Simpan progres ke file JSON agar bisa dilanjutkan nanti atau digabung antar anggota tim."
      maxWidth="max-w-lg"
    >
      <div className="space-y-5 text-sm">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="font-medium text-slate-800">1. Unduh Checkpoint Saat Ini</div>
          <p className="mt-1 text-xs text-slate-500">
            Menyimpan hasil review KBLI, konfirmasi, dan permintaan IPAS dari sesi Anda dalam format JSON.
          </p>
          <button
            type="button"
            onClick={downloadCheckpoint}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-orange-700"
          >
            <Download className="h-3.5 w-3.5" /> Unduh Checkpoint (.json)
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="font-medium text-slate-800">2. Muat File Checkpoint Sebelumnya</div>
          <div className="mt-2.5 flex flex-col gap-2 text-xs text-slate-600">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="cpMode"
                value="merge"
                checked={mergeMode === "merge"}
                onChange={() => setMergeMode("merge")}
              />
              <span>Gabungkan dengan progres sekarang (lewati yang sudah beres di Excel baru)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="cpMode"
                value="replace"
                checked={mergeMode === "replace"}
                onChange={() => setMergeMode("replace")}
              />
              <span>Ganti seluruh progres sesi dengan isi file checkpoint</span>
            </label>
          </div>
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleUpload} />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="mt-3 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" /> Pilih File Checkpoint (.json)
          </button>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500">
            Seluruh progres aktif tersinkron langsung ke Database Neon tim.
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Kosongkan Sesi
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function GuideModal() {
  const { guideOpen, setGuideOpen, summary, loadSingleSlotFile } = useSession();

  return (
    <Modal
      open={guideOpen}
      onClose={() => setGuideOpen(false)}
      title="Panduan Singkat Penggunaan"
      subtitle="Daftar file upload & alur kerja pemeriksaan kualitas data Sensus Ekonomi 2026."
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-sm text-slate-700">
        <div className="space-y-2 rounded-xl border border-orange-200/70 bg-orange-50/40 p-3.5">
          <div className="text-xs font-bold uppercase tracking-wide text-orange-800">
            Daftar File dari Peningkatan Kualitas Data SE2026
          </div>
          <UploadGuideList inputsStatus={summary?.inputs} compact onUploadSlot={loadSingleSlotFile} />
        </div>

        <div className="space-y-2">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="font-semibold text-slate-900">1. Cek KBLI</div>
            <p className="mt-0.5 text-xs text-slate-600">
              Cocokkan kode KBLI dengan kegiatan &amp; produk usaha. Terima saran atau cari kode KBLI 2025 yang tepat (default remark <span className="font-mono font-semibold">#DC_01</span>).
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="font-semibold text-slate-900">2. Nilai Minus (Rekap KBLI) &amp; Data Per Usaha (Ekstrim / IPAS)</div>
            <p className="mt-0.5 text-xs text-slate-600">
              Cek KBLI dengan total NTB minus untuk dimintakan daftar usahanya ke Provinsi lewat Permintaan IPAS, lalu periksa dan beri saran angka perbaikan per individu usaha pada file Data Ekstrim atau balasan IPAS (default remark <span className="font-mono font-semibold">#DC_04</span>).
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="font-semibold text-slate-900">3. Permintaan Data (IPAS) &amp; Export</div>
            <p className="mt-0.5 text-xs text-slate-600">
              Setiap keputusan tersimpan otomatis di Database Neon dan langsung siap diunduh menjadi file Excel resmi per sheet sektor.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <div className="mb-1.5 font-semibold text-slate-800">Kode Catatan (Remark):</div>
          <ul className="space-y-1">
            <li><span className="font-mono font-semibold text-slate-900">#DC_00</span> — Data sesuai lapangan, tidak berubah</li>
            <li><span className="font-mono font-semibold text-slate-900">#DC_01</span> — Salah paham konsep / salah entri kuesioner</li>
            <li><span className="font-mono font-semibold text-slate-900">#DC_02</span> — Hasil konfirmasi / kunjungan ulang responden</li>
            <li><span className="font-mono font-semibold text-slate-900">#DC_03</span> — Data survei rutin / administrasi</li>
            <li><span className="font-mono font-semibold text-slate-900">#DC_04</span> — Informasi lain di luar kriteria di atas</li>
          </ul>
        </div>
      </div>
    </Modal>
  );
}

export function UploadFilesModal() {
  const {
    uploadModalOpen,
    setUploadModalOpen,
    summary,
    syncFromOneDriveFolder,
    loadMultipleFilesAuto,
    loadSingleSlotFile,
  } = useSession();
  const [canPickFolder, setCanPickFolder] = useState(false);

  useEffect(() => {
    setCanPickFolder(isFolderPickerSupported());
  }, []);

  const inputEntries = Object.values(summary?.inputs || {});
  const loadedCount = inputEntries.filter((x) => x.exists).length;
  const totalSlots = inputEntries.length || 6;

  return (
    <Modal
      open={uploadModalOpen}
      onClose={() => setUploadModalOpen(false)}
      title={`Kelola & Upload File Excel (${loadedCount}/${totalSlots} Dimuat)`}
      subtitle="Unggah file SE2026 secara bertahap — Anda tetap dapat menambah file yang belum diisi kapan saja."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-orange-200 bg-orange-50/60 p-3.5">
          <div className="text-slate-700">
            <span className="font-semibold text-slate-900">
              {loadedCount === totalSlots
                ? "Semua 6 file Excel sudah dimuat."
                : `${totalSlots - loadedCount} file belum diunggah.`}
            </span>{" "}
            Pilih beberapa file sekaligus atau unggah satu per satu pada daftar di bawah.
          </div>
          <div className="flex flex-wrap gap-2">
            {canPickFolder && (
              <button
                type="button"
                onClick={syncFromOneDriveFolder}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FolderSync className="h-3.5 w-3.5 text-orange-600" /> Pindai Folder
              </button>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
              <Upload className="h-3.5 w-3.5" /> Pilih Banyak File (.xlsx)
              <input
                type="file"
                multiple
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = "";
                  if (files.length > 0) loadMultipleFilesAuto(files);
                }}
              />
            </label>
          </div>
        </div>

        <UploadGuideList inputsStatus={summary?.inputs} onUploadSlot={loadSingleSlotFile} />
      </div>
    </Modal>
  );
}
