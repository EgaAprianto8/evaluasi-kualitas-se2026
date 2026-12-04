"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, AlertTriangle, FileSpreadsheet, FolderSync, Upload } from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { INPUT_SLOT_LABELS, INPUT_UPLOAD_GUIDE } from "@/lib/engines/constants";
import { isFolderPickerSupported } from "@/lib/engines/folderSync";
import { fmtRp } from "@/lib/formatters";
import Badge from "@/components/Badge";
import UploadGuideList from "@/components/UploadGuideList";

export default function HomePage() {
  const {
    summary,
    loading,
    triggerExport,
    syncFromOneDriveFolder,
    loadMultipleFilesAuto,
    loadSingleSlotFile,
  } = useSession();
  const [showFiles, setShowFiles] = useState(false);

  const kbli = summary?.kbli || {};
  const ntb = summary?.ntb || {};
  const ekstrim = summary?.ekstrim || {};
  const konf = summary?.konfirmasi || {};
  const tables = summary?.datasets?.dashboardTables || [];
  const isSim = summary?.simulation_mode !== false;
  const hasAnyFile = Object.values(summary?.inputs || {}).some((x) => x.exists);
  const [canPickFolder, setCanPickFolder] = useState(false);

  useEffect(() => {
    setCanPickFolder(isFolderPickerSupported());
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Ringkasan Pemeriksaan</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Seluruh file Excel diproses langsung di browser Anda secara aman.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPickFolder && (
            <button
              type="button"
              onClick={syncFromOneDriveFolder}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <FolderSync className="h-4 w-4 text-orange-600" />
              Cek Update Folder OneDrive
            </button>
          )}
          <button
            type="button"
            onClick={() => triggerExport("konfirmasi")}
            className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-orange-700"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {isSim ? "Preview Hasil Export" : "Unduh Konfirmasi Data"}
          </button>
        </div>
      </div>

      {/* Onboarding Upload Banner saat belum ada file Excel yang dimuat */}
      {!loading && !hasAnyFile && (
        <div className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50/60 p-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">Muat Data Excel SE2026 dari Komputer Anda</h2>
            <p className="mt-1 text-xs text-slate-600">
              Pilih folder lokal tempat Anda menyimpan file unduhan, atau pilih langsung beberapa file <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">.xlsx</code> sekaligus. Sistem otomatis mengenali jenis file, menyaring data wilayah kerja Anda, dan memprosesnya langsung di browser.
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {canPickFolder && (
                <button
                  type="button"
                  onClick={syncFromOneDriveFolder}
                  className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  <FolderSync className="h-4 w-4" /> Pilih Folder OneDrive / Lokal
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                <Upload className="h-4 w-4" /> Pilih Banyak File Excel (.xlsx)
                <input
                  type="file"
                  multiple
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => loadMultipleFilesAuto(e.target.files)}
                />
              </label>
            </div>
          </div>

          <div className="border-t border-orange-200/70 pt-4">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-orange-800">
              Panduan File yang Perlu Diunggah (Urutan Utama → Opsional)
            </h3>
            <UploadGuideList inputsStatus={summary?.inputs} />
          </div>
        </div>
      )}

      {/* 4 Kartu Angka Utama */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/kbli"
          className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Cek KBLI</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {fmtRp(kbli.reviewed_in_session || 0)}{" "}
            <span className="text-sm font-normal text-slate-400">/ {fmtRp(kbli.total || 0)}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">Usaha sudah dicek di sesi ini</div>
        </Link>

        <Link
          href="/ntb"
          className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>KBLI NTB Minus</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-600">
            {fmtRp(ntb.ntb_minus_count || 0)}
            <span className="ml-1.5 text-sm font-normal text-slate-400">/ {fmtRp(ntb.total_kbli || 0)}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">Kode KBLI perlu dicek atau diminta IPAS</div>
        </Link>

        <Link
          href="/ntb?tab=ekstrim"
          className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Data Ekstrim</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-600">{ekstrim.total_3206 || 0} usaha</div>
          <div className="mt-1 text-xs text-slate-500">Angka pekerja atau keuangan tidak wajar</div>
        </Link>

        <Link
          href="/export"
          className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Siap Konfirmasi</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-600">{konf.drafts_count || 0} baris</div>
          <div className="mt-1 text-xs text-slate-500">Sudah ada di Excel: {konf.existing_3206 || 0} baris</div>
        </Link>
      </div>

      {/* Monitoring Sebaran Usaha */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">Monitoring Sebaran Usaha</h2>
          <p className="text-xs text-slate-500">Ringkasan angka publikasi perbandingan antar wilayah.</p>
        </div>

        {tables.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            Belum ada file Monitoring Sebaran Usaha yang dimuat.
          </p>
        ) : (
          <div className="space-y-4">
            {tables.map((t, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200/80 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{t.title}</div>
                    {t.subtitle && <div className="text-xs text-slate-500">{t.subtitle}</div>}
                  </div>
                  {t.anomalies?.length > 0 ? (
                    <Badge tone="amber">
                      <AlertTriangle className="h-3 w-3" /> {t.anomalies.length} catatan
                    </Badge>
                  ) : (
                    <Badge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" /> Normal
                    </Badge>
                  )}
                </div>

                {t.anomalies?.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-700">
                    {t.anomalies.map((a, ai) => (
                      <li key={ai}>{a}</li>
                    ))}
                  </ul>
                )}

                {t.row_3206 && (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-100">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">Wilayah</th>
                          {t.row_3206.cells.slice(2, 8).map((c, ci) => (
                            <th key={ci} className="px-3 py-2 font-medium">
                              {c.header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {[t.row_3206, t.row_3278_kota, t.row_prov_32]
                          .filter(Boolean)
                          .map((r, ri) => (
                            <tr key={ri} className={r.kode === "3206" ? "bg-blue-50/40 font-medium" : ""}>
                              <td className="px-3 py-2 text-slate-800">
                                {r.kode} — {r.nama}
                              </td>
                              {r.cells.slice(2, 8).map((c, ci) => (
                                <td key={ci} className="px-3 py-2 font-mono text-slate-700">
                                  {c.num !== null && c.num !== undefined ? fmtRp(c.num) : String(c.value ?? "-")}
                                </td>
                              ))}
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Kelengkapan 6 File Excel */}
      <section className="rounded-2xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowFiles((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-4 text-left"
        >
          <div>
            <div className="text-sm font-semibold text-slate-900">Kelengkapan 6 File Excel Lokal</div>
            <div className="text-xs text-slate-500">
              {showFiles
                ? "Klik untuk menutup daftar file sumber"
                : "Klik untuk melihat slot file, muat folder OneDrive, atau unggah update terbaru"}
            </div>
          </div>
          <span className="text-xs font-medium text-slate-600">{showFiles ? "Tutup" : "Kelola File"}</span>
        </button>

        {showFiles && summary?.inputs && (
          <div className="space-y-3 border-t border-slate-100 p-5">
            <div className="flex flex-wrap gap-2">
              {canPickFolder && (
                <button
                  type="button"
                  onClick={syncFromOneDriveFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-700"
                >
                  <FolderSync className="h-3.5 w-3.5" /> Pindai Folder OneDrive Terbaru
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" /> Pilih Banyak File Sekaligus
                <input
                  type="file"
                  multiple
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => loadMultipleFilesAuto(e.target.files)}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {Object.entries(summary.inputs).map(([key, info]) => {
                const guideItem = INPUT_UPLOAD_GUIDE.find((g) => g.key === key);
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800">{INPUT_SLOT_LABELS[key] || key}</div>
                      <div className="truncate font-mono text-[11px] text-slate-400">
                        {info.exists ? info.name : `Contoh: ${guideItem?.pattern || "-"}`}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={info.exists ? "emerald" : "slate"}>
                        {info.exists ? "Siap" : "Belum diisi"}
                      </Badge>
                      <label className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
                        Pilih File
                        <input
                          type="file"
                          accept=".xlsx"
                          className="hidden"
                          onChange={(e) => loadSingleSlotFile(key, e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
