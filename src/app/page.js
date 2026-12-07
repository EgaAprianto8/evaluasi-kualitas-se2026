"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  FolderSync,
  Upload,
  Database,
  Clock,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { INPUT_SLOT_LABELS, INPUT_UPLOAD_GUIDE, SE2026_SOURCE_URL } from "@/lib/engines/constants";
import { isFolderPickerSupported } from "@/lib/engines/folderSync";
import { fmtRp, fmtWib } from "@/lib/formatters";
import Badge from "@/components/Badge";
import UploadGuideList from "@/components/UploadGuideList";

export default function HomePage() {
  const {
    summary,
    loading,
    refreshFromNeon,
    triggerExport,
    syncFromOneDriveFolder,
    loadMultipleFilesAuto,
    loadSingleSlotFile,
  } = useSession();
  const [showFiles, setShowFiles] = useState(null);
  const [showSyncLogs, setShowSyncLogs] = useState(false);

  const kbli = summary?.kbli || {};
  const ntb = summary?.ntb || {};
  const ekstrim = summary?.ekstrim || {};
  const konf = summary?.konfirmasi || {};
  const db = summary?.db_status || {};
  const lastWork = db.lastDecisionSync;
  const lastSrc = db.lastSourceSync;
  const sourceStatusMap = db.sourceSyncStatus || {};
  const syncLogs = db.syncLogs || [];
  const tables = summary?.datasets?.dashboardTables || [];
  const inputList = Object.values(summary?.inputs || {});
  const loadedCount = inputList.filter((x) => x.exists).length;
  const totalSlots = inputList.length || 6;
  const allFilesLoaded = loadedCount >= totalSlots;
  const hasAnyFile = loadedCount > 0;
  const isFilesOpen = showFiles !== null ? showFiles : hasAnyFile && !allFilesLoaded;
  const [canPickFolder, setCanPickFolder] = useState(false);

  useEffect(() => {
    setCanPickFolder(isFolderPickerSupported());
  }, []);

  const handleMultiChange = (e) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length > 0) loadMultipleFilesAuto(files);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Ringkasan Pemeriksaan</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Data sumber dan hasil kerja tim tersimpan terpusat di Database Neon untuk Satker 3206.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50">
            <Upload className="h-4 w-4 text-orange-600" />
            Pilih File Excel (.xlsx)
            <input type="file" multiple accept=".xlsx" className="hidden" onChange={handleMultiChange} />
          </label>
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
            Unduh Konfirmasi Data (.xlsx)
          </button>
        </div>
      </div>

      {/* Onboarding & Lengkapi Upload Banner selama belum semua 6 file Excel dimuat */}
      {!loading && !allFilesLoaded && (
        <div className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50/60 p-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {hasAnyFile
                ? `Lengkapi File Excel Lainnya (${loadedCount} dari ${totalSlots} Dimuat)`
                : "Muat Data Excel SE2026 dari Komputer Anda"}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              {hasAnyFile
                ? "Anda baru mengunggah sebagian file. Pilih banyak file sekaligus, pindai folder, atau klik Pilih File pada masing-masing baris yang masih bertanda Belum diisi."
                : "Pilih folder lokal tempat Anda menyimpan file unduhan, atau pilih langsung beberapa file .xlsx sekaligus. Sistem otomatis mengenali jenis file, menyaring data wilayah kerja Anda, dan memprosesnya langsung di browser."}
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
                  onChange={handleMultiChange}
                />
              </label>
            </div>
          </div>

          <div className="border-t border-orange-200/70 pt-4">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-orange-800">
              Panduan &amp; Upload File Sumber (Urutan Utama → Opsional)
            </h3>
            <UploadGuideList inputsStatus={summary?.inputs} onUploadSlot={loadSingleSlotFile} />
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

      {/* Status Pembaruan Database Neon & Portal Sumber SE2026 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Terakhir Database Diperbarui (Neon PostgreSQL)
                </h2>
                <Badge tone={db.connected ? "emerald" : "slate"}>
                  {db.connected ? "Terhubung" : db.syncError ? "Terputus" : "Memuat..."}
                </Badge>
              </div>
              <p className="text-xs text-slate-500">
                Pantau kapan hasil kerja tim terakhir disimpan dan kapan file dari portal{" "}
                <a
                  href={SE2026_SOURCE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-medium text-orange-700 hover:underline"
                >
                  Peningkatan Kualitas SE2026 <ExternalLink className="h-3 w-3" />
                </a>{" "}
                terakhir diperbarui.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => refreshFromNeon()}
              disabled={db.syncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${db.syncing ? "animate-spin text-orange-600" : ""}`} />
              Segarkan Status
            </button>
            <button
              type="button"
              onClick={() => setShowSyncLogs((v) => !v)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {showSyncLogs ? "Tutup Riwayat" : `Riwayat Update (${syncLogs.length})`}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Clock className="h-3.5 w-3.5 text-emerald-600" />
                Update Terakhir Hasil Kerja Tim
              </span>
              {lastWork?.actor_name && <Badge tone="blue">Oleh: {lastWork.actor_name}</Badge>}
            </div>
            <div className="mt-1.5 font-mono text-sm font-bold text-slate-900">
              {lastWork?.updated_at ? fmtWib(lastWork.updated_at) : "Belum ada pembaruan di Mode Kerja"}
            </div>
            <div className="mt-1 text-slate-500">
              {lastWork?.summary || "Belum ada keputusan tersimpan di database Neon."}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <FileSpreadsheet className="h-3.5 w-3.5 text-orange-600" />
                Update Terakhir File Sumber Portal
              </span>
              {lastSrc?.synced_by_name && <Badge tone="amber">Oleh: {lastSrc.synced_by_name}</Badge>}
            </div>
            <div className="mt-1.5 font-mono text-sm font-bold text-slate-900">
              {lastSrc?.synced_at ? fmtWib(lastSrc.synced_at) : "Belum ada file portal tersimpan di Neon"}
            </div>
            <div className="mt-1 text-slate-500">
              {lastSrc ? (
                <>
                  <span className="font-mono text-slate-700">{lastSrc.file_name}</span>
                  {lastSrc.file_last_modified && ` · Modifikasi file: ${fmtWib(lastSrc.file_last_modified)}`}
                  {lastSrc.file_sha256 && ` · Hash #${lastSrc.file_sha256.slice(0, 8)}`}
                </>
              ) : (
                "Unggah file .xlsx di sini agar seluruh anggota tim langsung melihat data tanpa upload ulang."
              )}
            </div>
          </div>
        </div>

        {showSyncLogs && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 text-xs">
            {Object.keys(sourceStatusMap).length > 0 && (
              <div>
                <div className="mb-2 font-semibold text-slate-800">Status Sinkronisasi File Sumber</div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Slot</th>
                        <th className="px-3 py-2 font-medium">Nama File &amp; Hash</th>
                        <th className="px-3 py-2 font-medium">Waktu File Asli</th>
                        <th className="px-3 py-2 font-medium">Masuk DB Neon</th>
                        <th className="px-3 py-2 font-medium">Oleh</th>
                        <th className="px-3 py-2 font-medium">Ringkasan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {Object.values(sourceStatusMap).map((st) => (
                        <tr key={st.slot_key}>
                          <td className="px-3 py-2 font-semibold text-slate-800">
                            {INPUT_SLOT_LABELS[st.slot_key] || st.slot_key}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                            {st.file_name}{" "}
                            <span className="text-slate-400">#{String(st.file_sha256 || "").slice(0, 8)}</span>
                          </td>
                          <td className="px-3 py-2 text-slate-600">{fmtWib(st.file_last_modified)}</td>
                          <td className="px-3 py-2 text-slate-700">{fmtWib(st.synced_at)}</td>
                          <td className="px-3 py-2 font-medium text-slate-800">{st.synced_by_name}</td>
                          <td className="px-3 py-2 text-slate-500">{st.delta_summary || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <div className="mb-2 font-semibold text-slate-800">Log Aktivitas Terbaru ({syncLogs.length})</div>
              {syncLogs.length === 0 ? (
                <p className="text-slate-400">Belum ada aktivitas tercatat di database Neon.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {syncLogs.slice(0, 10).map((log) => (
                    <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
                      <div>
                        <span className="font-medium text-slate-800">{log.summary}</span>
                        <span className="ml-2 text-slate-500">· Oleh: {log.actor_name}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">{fmtWib(log.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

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
          onClick={() => setShowFiles((v) => !(v !== null ? v : hasAnyFile && !allFilesLoaded))}
          className="flex w-full items-center justify-between px-5 py-4 text-left"
        >
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Kelengkapan {totalSlots} File Sumber SE2026 ({loadedCount}/{totalSlots} Siap)
            </div>
            <div className="text-xs text-slate-500">
              {isFilesOpen
                ? "Klik untuk menutup daftar file sumber"
                : "Klik untuk melihat slot file, muat folder OneDrive, atau unggah update terbaru"}
            </div>
          </div>
          <span className="text-xs font-medium text-slate-600">{isFilesOpen ? "Tutup" : "Kelola File"}</span>
        </button>

        {isFilesOpen && summary?.inputs && (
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
                  onChange={handleMultiChange}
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
                      {info.syncedAt && (
                        <div className="text-[11px] text-emerald-700">
                          Neon: {fmtWib(info.syncedAt)} · {info.syncedByName || "Tim 3206"}
                        </div>
                      )}
                      {info.localOnly && (
                        <div className="text-[11px] text-amber-700">Lokal browser (belum diunggah ke Neon)</div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={info.exists ? "emerald" : "slate"}>
                        {info.exists ? "Siap" : "Belum diisi"}
                      </Badge>
                      <label className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
                        {info.exists ? "Ganti" : "Pilih File"}
                        <input
                          type="file"
                          accept=".xlsx"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) loadSingleSlotFile(key, f);
                          }}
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
