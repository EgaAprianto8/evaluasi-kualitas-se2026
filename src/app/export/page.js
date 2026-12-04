"use client";

import { useState } from "react";
import { Download, CheckCircle2, AlertCircle, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import Badge from "@/components/Badge";

export default function ExportPage() {
  const { summary, deleteKonfirmasiDraft, triggerExport, loadSingleSlotFile } = useSession();
  const [selectedSheet, setSelectedSheet] = useState("");
  const [showExisting, setShowExisting] = useState(false);

  const sheets = summary?.constants?.pjk_sheets || [];
  const allDrafts = summary?.datasets?.konfirmasiDrafts || [];
  const existingBySheet = summary?.datasets?.konfirmasiExistingBySheet || {};

  const drafts = allDrafts.filter(
    (d) => !selectedSheet || (d.validation?.target_sheet || d.target_sheet) === selectedSheet
  );
  const existing3206 = Object.entries(existingBySheet).flatMap(([sheet, rows]) =>
    (rows || []).filter((r) => r.is_3206).map((r) => ({ ...r, sheet }))
  );
  const isSim = summary?.simulation_mode !== false;
  const hasKonfTemplate = Boolean(summary?.inputs?.konfirmasi?.exists);

  const handleDelete = async (id) => {
    await deleteKonfirmasiDraft(id);
    toast.success("Baris draft dihapus.");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Hasil &amp; Export File</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Kumpulan perbaikan siap diunduh menjadi file Excel resmi sesuai template Provinsi (langsung di browser Anda).
        </p>
      </div>

      {!hasKonfTemplate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50/70 p-4 text-xs">
          <div className="text-slate-700">
            <span className="font-semibold text-slate-900">Template Konfirmasi Data belum dimuat.</span>{" "}
            Unduh dari portal menu <b>06.Usulan Perbaikan</b> lalu unggah di sini agar hasil verifikasi siap diekspor.
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
            <Upload className="h-3.5 w-3.5" /> Upload Konfirmasi Data (.xlsx)
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) loadSingleSlotFile("konfirmasi", f);
              }}
            />
          </label>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">1. File Konfirmasi Data</div>
            <p className="mt-1 text-xs text-slate-500">
              {allDrafts.length} baris baru otomatis dipisahkan per sheet sektor.
            </p>
          </div>
          <button
            type="button"
            onClick={() => triggerExport("konfirmasi")}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
          >
            <Download className="h-3.5 w-3.5" />
            {isSim ? "Preview Hasil Konfirmasi" : "Unduh Konfirmasi Data (.xlsx)"}
          </button>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">2. File KBLI Terverifikasi</div>
            <p className="mt-1 text-xs text-slate-500">
              {(summary?.kbli?.reviewed_in_session || 0) > 0
                ? `${summary.kbli.reviewed_in_session} usaha hasil pemeriksaan KBLI siap diunduh (hanya baris yang diperiksa).`
                : "0 baris diperiksa di sesi ini. Periksa usaha di menu Cek KBLI sebelum mengunduh."}
            </p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => triggerExport("kbli", { onlyReviewed: true })}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50/70 px-3.5 py-2.5 text-xs font-semibold text-orange-800 hover:bg-orange-100"
            >
              <Download className="h-3.5 w-3.5" />
              {isSim
                ? "Preview Hasil KBLI"
                : `Unduh Hasil Pemeriksaan (${summary?.kbli?.reviewed_in_session || 0} baris)`}
            </button>
            {!isSim && (
              <button
                type="button"
                onClick={() => triggerExport("kbli", { onlyReviewed: false })}
                className="w-full text-center text-[11px] font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
              >
                Atau unduh salinan lengkap ({summary?.kbli?.total || 0} baris)
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">3. File Permintaan IPAS</div>
            <p className="mt-1 text-xs text-slate-500">
              {summary?.ipas?.drafts_count || 0} permintaan penarikan data baru untuk Tim IT Provinsi.
            </p>
          </div>
          <button
            type="button"
            onClick={() => triggerExport("ipas")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50/70 px-3.5 py-2.5 text-xs font-semibold text-orange-800 hover:bg-orange-100"
          >
            <Download className="h-3.5 w-3.5" />
            {isSim ? "Preview Hasil IPAS" : "Unduh Permintaan IPAS (.xlsx)"}
          </button>
        </div>
      </div>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Draft Masuk Konfirmasi Data ({drafts.length} baris)
          </h2>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedSheet("")}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                selectedSheet === "" ? "bg-orange-600 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              Semua ({allDrafts.length})
            </button>
            {sheets.map((sh) => {
              const count = allDrafts.filter(
                (d) => (d.validation?.target_sheet || d.target_sheet) === sh
              ).length;
              if (count === 0) return null;
              return (
                <button
                  key={sh}
                  type="button"
                  onClick={() => setSelectedSheet(sh)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    selectedSheet === sh
                      ? "bg-orange-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {sh} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {drafts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            Belum ada draft baru. Perubahan dari menu Cek KBLI maupun Data Ekstrim otomatis masuk ke sini.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Sheet Tujuan</th>
                  <th className="px-4 py-2.5 font-medium">Nama Usaha</th>
                  <th className="px-4 py-2.5 font-medium">Rincian</th>
                  <th className="px-4 py-2.5 font-medium">Nilai Baru</th>
                  <th className="px-4 py-2.5 font-medium">Validasi</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drafts.map((d) => {
                  const val = d.validation || {};
                  return (
                    <tr key={d.id}>
                      <td className="px-4 py-3 text-slate-700">{val.target_sheet || d.target_sheet}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{d.nama_usaha}</td>
                      <td className="px-4 py-3 text-slate-600">{d.variabel}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                        {String(d.nilai_usulan ?? "")}
                      </td>
                      <td className="px-4 py-3">
                        {val.valid ? (
                          <Badge tone="emerald">
                            <CheckCircle2 className="h-3 w-3" /> Valid
                          </Badge>
                        ) : (
                          <Badge tone="rose">
                            <AlertCircle className="h-3 w-3" /> Perlu Cek
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(d.id)}
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          title="Hapus"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowExisting((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-4 text-left"
        >
          <span className="text-sm font-semibold text-slate-900">
            Data Wilayah yang Sudah Terisi di Template Excel ({existing3206.length} baris)
          </span>
          <span className="text-xs font-medium text-slate-600">{showExisting ? "Tutup" : "Lihat"}</span>
        </button>

        {showExisting && (
          <div className="border-t border-slate-100 p-5">
            {existing3206.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada isian sebelumnya pada template.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Sheet</th>
                      <th className="px-4 py-2.5 font-medium">Nama Usaha</th>
                      <th className="px-4 py-2.5 font-medium">Rincian</th>
                      <th className="px-4 py-2.5 font-medium">Nilai Usulan</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {existing3206.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5 text-slate-600">{row.sheet}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{row.nama_usaha}</td>
                        <td className="px-4 py-2.5 text-slate-600">{row.variabel}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-800">
                          {String(row.nilai_usulan ?? "")}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{row.tindak_lanjut || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
