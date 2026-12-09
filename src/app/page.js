"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Upload,
  Database,
  Clock,
  ExternalLink,
  RefreshCw,
  Download,
  RotateCcw,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { INPUT_SLOT_LABELS, INPUT_UPLOAD_GUIDE, SE2026_SOURCE_URL } from "@/lib/engines/constants";
import { fmtRelativeAge, fmtRp, fmtWib, getFileFreshness } from "@/lib/formatters";
import Badge from "@/components/Badge";
import PendingExportBanner from "@/components/PendingExportBanner";

/** Groups raw triple Excel headers ("Category | Metric") into clean rows without repetitive pipe prefixes. */
function groupMonitoringCells(cells = []) {
  const order = [];
  const map = new Map();

  for (const cell of cells.slice(2)) {
    const raw = String(cell?.header || "").trim();
    if (!raw) continue;
    const parts = raw.split("|").map((p) => p.trim()).filter(Boolean);
    const metricRaw = (parts[parts.length - 1] || "").toLowerCase();
    const labelRaw =
      parts.length >= 2
        ? parts.length >= 3 && parts[0].toLowerCase().startsWith("sebaran usaha")
          ? parts.slice(1, -1).join(" · ")
          : parts.slice(0, -1).join(" · ")
        : raw;

    let key = labelRaw || raw;
    if (parts.length === 1) {
      key = raw;
    }

    if (!map.has(key)) {
      const entry = { label: key, awal: null, terbaru: null, delta: null, single: null };
      map.set(key, entry);
      order.push(entry);
    }
    const entry = map.get(key);
    const numVal = cell?.num !== null && cell?.num !== undefined ? cell.num : null;
    const val = numVal !== null ? numVal : cell?.value ?? null;

    if (metricRaw === "awal") entry.awal = val;
    else if (metricRaw === "terbaru") entry.terbaru = val;
    else if (metricRaw.includes("perubahan") || metricRaw.includes("Δ")) entry.delta = val;
    else entry.single = val;
  }

  return order;
}

export default function HomePage() {
  const {
    summary,
    loading,
    refreshFromNeon,
    triggerExport,
    loadMultipleFilesAuto,
    loadSingleSlotFile,
    downloadBackupSnapshot,
    restoreBackupFromFile,
    backupBusy,
  } = useSession();
  const [showSyncLogs, setShowSyncLogs] = useState(false);
  const [activeRegionKode, setActiveRegionKode] = useState("3206");

  const kbli = summary?.kbli || {};
  const ntb = summary?.ntb || {};
  const ekstrim = summary?.ekstrim || {};
  const konf = summary?.konfirmasi || {};
  const db = summary?.db_status || {};
  const lastWork = db.lastDecisionSync;
  const lastSrc = db.lastSourceSync;
  const lastBackup = db.lastBackupSync;
  const sourceStatusMap = db.sourceSyncStatus || {};
  const syncLogs = db.syncLogs || [];
  const tables = summary?.datasets?.dashboardTables || [];
  const inputsMap = summary?.inputs || {};
  const loadedCount = Object.values(inputsMap).filter((x) => x.exists).length;
  const totalSlots = INPUT_UPLOAD_GUIDE.length;

  const slotStatuses = useMemo(() => {
    return INPUT_UPLOAD_GUIDE.map((guide) => {
      const info = inputsMap[guide.key] || { exists: false };
      const st = sourceStatusMap[guide.key] || {};
      const lastUpdated = info.syncedAt || st.synced_at || null;
      const freshness = getFileFreshness(lastUpdated);
      return {
        guide,
        info,
        st,
        lastUpdated,
        freshness,
      };
    });
  }, [inputsMap, sourceStatusMap]);

  const attentionSlots = useMemo(
    () => slotStatuses.filter((s) => s.freshness.needsAttention),
    [slotStatuses]
  );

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
            Data sumber dan hasil kerja tim tersimpan terpusat di database tim untuk Satker 3206.
          </p>
        </div>
        <button
          type="button"
          onClick={() => triggerExport("konfirmasi")}
          className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-orange-700"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Unduh Konfirmasi Data (.xlsx)
        </button>
      </div>

      {/* Banner batch menunggu konfirmasi setor */}
      <PendingExportBanner showHistoryLink={true} />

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
          <div className="mt-1 text-xs text-slate-500">Usaha sudah dicek di database tim</div>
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

      {/* Status Pembaruan Database & Manajemen Upload File Berbasis Umur Update */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Terakhir Database Diperbarui
                </h2>
                <Badge tone={loading || db.syncing ? "amber" : db.connected ? "emerald" : "rose"}>
                  {loading || db.syncing
                    ? "Menghubungkan..."
                    : db.connected
                      ? `Terhubung · ${loadedCount}/${totalSlots} file`
                      : "Koneksi Gagal"}
                </Badge>
              </div>
              <p className="text-xs text-slate-500">
                Pantau progres kerja tim dan perbarui file langsung jika ada versi lebih baru di portal{" "}
                <a
                  href={SE2026_SOURCE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-medium text-orange-700 hover:underline"
                >
                  Peningkatan Kualitas SE2026 <ExternalLink className="h-3 w-3" />
                </a>
                .
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50/80 px-3 py-1.5 text-xs font-semibold text-orange-800 hover:bg-orange-100">
              <Upload className="h-3.5 w-3.5" />
              Upload Beberapa File (.xlsx)
              <input type="file" multiple accept=".xlsx" className="hidden" onChange={handleMultiChange} />
            </label>
            <button
              type="button"
              onClick={() => refreshFromNeon()}
              disabled={db.syncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${db.syncing ? "animate-spin text-orange-600" : ""}`} />
              Segarkan
            </button>
            <button
              type="button"
              onClick={() => setShowSyncLogs((v) => !v)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {showSyncLogs ? "Tutup Log" : `Log Tim (${syncLogs.length})`}
            </button>
            <Link
              href="/monitor"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Monitor Progress <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Clock className="h-3.5 w-3.5 text-emerald-600" />
                Update Kerja Tim Terakhir
              </span>
              {lastWork?.actor_name && <Badge tone="blue">Oleh: {lastWork.actor_name}</Badge>}
            </div>
            <div className="mt-1.5 font-mono text-sm font-bold text-slate-900">
              {lastWork?.updated_at ? fmtWib(lastWork.updated_at) : "Belum ada pengerjaan tercatat"}
            </div>
            <div className="mt-1 text-slate-500">
              {lastWork?.summary || "Mulai pemeriksaan KBLI, Data Ekstrim, atau IPAS untuk melihat histori tim."}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <FileSpreadsheet className="h-3.5 w-3.5 text-orange-600" />
                Update File Sumber Terbaru
              </span>
              {lastSrc?.synced_by_name && <Badge tone="amber">Oleh: {lastSrc.synced_by_name}</Badge>}
            </div>
            <div className="mt-1.5 font-mono text-sm font-bold text-slate-900">
              {lastSrc?.synced_at
                ? `${fmtWib(lastSrc.synced_at)} (${fmtRelativeAge(lastSrc.synced_at)})`
                : "Belum ada file sumber di database"}
            </div>
            <div className="mt-1 truncate text-slate-500">
              {lastSrc ? (
                <span className="font-mono text-slate-700">{lastSrc.file_name}</span>
              ) : (
                "Unggah file .xlsx di bawah ini agar seluruh tim langsung mengakses data yang sama."
              )}
            </div>
          </div>
        </div>

        {/* Pengingat & Tombol Cadangan Snapshot JSON + Pulihkan dari Cadangan */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-slate-800">
              Cadangan terakhir:{" "}
              <span className="font-mono font-bold text-slate-900">
                {lastBackup?.created_at
                  ? `${fmtWib(lastBackup.created_at)} (${fmtRelativeAge(lastBackup.created_at)})`
                  : "Belum ada cadangan snapshot tercatat"}
              </span>
              {lastBackup?.actor_name && (
                <span className="ml-2 text-[11px] font-normal text-slate-500">· Oleh {lastBackup.actor_name}</span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              Unduh snapshot harian sebelum mengganti file sumber. Data cadangan bersifat rahasia — simpan aman dan jangan kirim lewat aplikasi pesan.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => downloadBackupSnapshot()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-emerald-700" />
              {backupBusy ? "Memproses..." : "Cadangan Snapshot JSON"}
            </button>
            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 ${
                backupBusy ? "pointer-events-none opacity-50" : ""
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5 text-orange-600" />
              Pulihkan dari Cadangan
              <input
                type="file"
                accept=".json,.gz,.json.gz,application/json,application/gzip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) restoreBackupFromFile(f);
                }}
              />
            </label>
          </div>
        </div>

        {/* Notifikasi Perhatian jika ada file sumber belum diisi atau sudah bukan update hari ini */}
        {!loading && attentionSlots.length > 0 ? (
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300/90 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-semibold">
                  Perhatian Pembaruan Database ({attentionSlots.length} file perlu dicek)
                </div>
                <p className="mt-0.5 text-amber-800">
                  File berikut belum ada atau terakhir diperbarui sebelum hari ini:{" "}
                  <span className="font-semibold">
                    {attentionSlots.map((s) => INPUT_SLOT_LABELS[s.guide.key] || s.guide.label).join(", ")}
                  </span>
                  . Cek portal SE2026 secara berkala — bila ada versi terbaru, klik <b>Perbarui File</b> pada kartu di bawah.
                </p>
              </div>
            </div>
          </div>
        ) : (
          !loading &&
          loadedCount === totalSlots && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                Seluruh {totalSlots} file sumber SE2026 sudah diperbarui hari ini. Jika ada rilis susulan dari Provinsi, klik <b>Perbarui File</b> kapan saja pada file yang berubah.
              </span>
            </div>
          )
        )}

        {/* Daftar 6 File Sumber dengan Info Update Terakhir & Tombol Upload Langsung per Slot */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {slotStatuses.map(({ guide, info, st, lastUpdated, freshness }) => {
            const uploader = info.syncedByName || st.synced_by_name;
            const modFile = info.lastModified || st.file_last_modified;
            return (
              <div
                key={guide.key}
                className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs transition ${
                  freshness.state === "missing"
                    ? "border-rose-200 bg-rose-50/30"
                    : freshness.state === "stale"
                      ? "border-amber-200 bg-amber-50/20"
                      : "border-slate-200 bg-white"
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{guide.label}</span>
                    <Badge tone={freshness.tone}>{freshness.label}</Badge>
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-500">
                    {info.exists ? info.name : `Contoh: ${guide.pattern}`}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {info.exists && lastUpdated ? (
                      <>
                        Update DB: <span className="font-medium text-slate-700">{fmtWib(lastUpdated)}</span>
                        {uploader ? ` · ${uploader}` : ""}
                      </>
                    ) : (
                      <span>
                        Ambil di portal: <span className="font-semibold text-orange-800">{guide.portalNav}</span>
                      </span>
                    )}
                  </div>
                  {info.exists && modFile && (
                    <div className="text-[11px] text-slate-400">
                      Modifikasi file: {fmtWib(modFile)} · Portal: {guide.portalNav}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {guide.portalUrl && (
                    <a
                      href={guide.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Buka ${guide.portalNav} untuk unduh data terbaru`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Unduh
                    </a>
                  )}

                  <label
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      freshness.needsAttention
                        ? "bg-orange-600 text-white hover:bg-orange-700"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Upload className="h-3 w-3" />
                    {info.exists ? "Perbarui File" : "Upload File"}
                    <input
                      type="file"
                      accept=".xlsx"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) loadSingleSlotFile(guide.key, f);
                      }}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        {showSyncLogs && (
          <div className="border-t border-slate-100 pt-4 text-xs">
            <div className="mb-2 font-semibold text-slate-800">Log Aktivitas Tim Terbaru ({syncLogs.length})</div>
            {syncLogs.length === 0 ? (
              <p className="text-slate-400">Belum ada aktivitas tercatat di database tim.</p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {syncLogs.slice(0, 12).map((log) => (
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
        )}
      </section>

      {/* Monitoring Sebaran Usaha (Rapi: 4 Kolom Ringkas per Status Badan Usaha) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        {(() => {
          const dashInfo = inputsMap.dashboard || {};
          const dashSt = sourceStatusMap.dashboard || {};
          const dashUpdated = dashInfo.syncedAt || dashSt.synced_at || null;
          const dashFresh = getFileFreshness(dashUpdated);
          return (
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">Monitoring Sebaran Usaha</h2>
                  <Badge tone={dashFresh.tone}>{dashFresh.label}</Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Ringkasan perbandingan jumlah usaha menurut status badan usaha per wilayah.{" "}
                  <span className="text-slate-400">
                    (Unduh dari{" "}
                    <a
                      href={SE2026_SOURCE_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-orange-700 hover:underline"
                    >
                      Portal SE2026
                    </a>{" "}
                    → <b>01. Tabel Dashboard Data Processing</b> → <b>Usaha</b> →{" "}
                    <span className="font-mono">[PUBLIKASI]_1._Sebaran_Usaha_...xlsx</span>)
                  </span>
                </p>
              </div>
              <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/80 px-3.5 py-2 text-xs font-semibold text-orange-800 transition hover:bg-orange-100">
                <Upload className="h-3.5 w-3.5" />
                {dashInfo.exists ? "Perbarui Data Sebaran (.xlsx)" : "Upload Data Sebaran (.xlsx)"}
                <input
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) loadSingleSlotFile("dashboard", f);
                  }}
                />
              </label>
            </div>
          );
        })()}

        {tables.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            <div>Belum ada file Monitoring Sebaran Usaha yang dimuat.</div>
            <div className="mt-1 text-[11px] text-slate-400">
              Ambil file <span className="font-mono">[PUBLIKASI]_1._Sebaran_Usaha_Menurut_Status_Badan_Usaha_*.xlsx</span> di folder{" "}
              <b>01. Tabel Dashboard Data Processing → Usaha</b>.
            </div>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
              <Upload className="h-3.5 w-3.5" /> Upload File Sebaran Usaha (.xlsx)
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) loadSingleSlotFile("dashboard", f);
                }}
              />
            </label>
          </div>
        ) : (
          <div className="space-y-4">
            {tables.map((t, idx) => {
              const regions = [
                t.row_3206 ? { kode: "3206", label: "Kab. Tasikmalaya (3206)", row: t.row_3206 } : null,
                t.row_3278_kota ? { kode: "3278", label: "Kota Tasikmalaya (3278)", row: t.row_3278_kota } : null,
                t.row_prov_32 ? { kode: "32", label: "Prov. Jawa Barat (32)", row: t.row_prov_32 } : null,
              ].filter(Boolean);
              const selectedRegion = regions.find((r) => r.kode === activeRegionKode) || regions[0];
              const groupedRows = selectedRegion ? groupMonitoringCells(selectedRegion.row.cells) : [];
              const totalEntry = groupedRows.find((g) => g.label.toLowerCase().includes("total usaha"));
              const detailEntries = groupedRows.filter((g) => g !== totalEntry);
              const sumAwal = detailEntries.reduce((s, r) => s + (Number(r.awal) || 0), 0);
              const sumTerbaru = detailEntries.reduce((s, r) => s + (Number(r.terbaru) || 0), 0);
              const sumDelta = detailEntries.reduce((s, r) => s + (Number(r.delta) || 0), 0);
              const isPctTotal = totalEntry && Number(totalEntry.awal) === 100 && sumAwal > 100;
              const summaryTotal =
                totalEntry && !isPctTotal
                  ? { awal: totalEntry.awal ?? 0, terbaru: totalEntry.terbaru ?? 0, delta: totalEntry.delta ?? 0 }
                  : detailEntries.length > 0
                    ? { awal: sumAwal, terbaru: sumTerbaru, delta: sumDelta }
                    : null;

              return (
                <div key={idx} className="space-y-4 rounded-xl border border-slate-200/80 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{t.title}</div>
                      {t.subtitle && <div className="text-xs text-slate-500">{t.subtitle}</div>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {t.anomalies?.length > 0 ? (
                        <Badge tone="amber">
                          <AlertTriangle className="h-3 w-3" /> {t.anomalies.length} catatan snapshot
                        </Badge>
                      ) : (
                        <Badge tone="emerald">
                          <CheckCircle2 className="h-3 w-3" /> Normal
                        </Badge>
                      )}
                    </div>
                  </div>

                  {regions.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-1.5">
                        {regions.map((reg) => {
                          const active = selectedRegion?.kode === reg.kode;
                          return (
                            <button
                              key={reg.kode}
                              type="button"
                              onClick={() => setActiveRegionKode(reg.kode)}
                              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                                active
                                  ? "bg-slate-900 text-white"
                                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {reg.label}
                            </button>
                          );
                        })}
                      </div>

                      {summaryTotal && (
                        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                          <span className="font-semibold text-slate-700">Total Terjumlah:</span>
                          <span>
                            Awal: <b className="font-mono text-slate-900">{fmtRp(summaryTotal.awal)}</b>
                          </span>
                          <span>
                            Terbaru: <b className="font-mono text-slate-900">{fmtRp(summaryTotal.terbaru)}</b>
                          </span>
                          <span>
                            Perubahan:{" "}
                            <b
                              className={`font-mono ${
                                summaryTotal.delta < 0
                                  ? "text-rose-600"
                                  : summaryTotal.delta > 0
                                    ? "text-emerald-700"
                                    : "text-slate-700"
                              }`}
                            >
                              {summaryTotal.delta > 0 ? `+${fmtRp(summaryTotal.delta)}` : fmtRp(summaryTotal.delta)}
                            </b>
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {t.anomalies?.length > 0 && (
                    <div className="rounded-lg bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800">
                      {t.anomalies.join(" · ")}
                    </div>
                  )}

                  {detailEntries.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3.5 py-2.5 font-semibold">Status Badan Usaha</th>
                            <th className="w-28 px-3.5 py-2.5 text-right font-semibold">Awal</th>
                            <th className="w-28 px-3.5 py-2.5 text-right font-semibold">Terbaru</th>
                            <th className="w-32 px-3.5 py-2.5 text-right font-semibold">Perubahan (Δ)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailEntries.map((row, ri) => {
                            const delta = row.delta;
                            const hasTriple =
                              row.awal !== null || row.terbaru !== null || delta !== null;
                            return (
                              <tr key={ri} className="hover:bg-slate-50/70">
                                <td className="px-3.5 py-2 font-medium text-slate-800">{row.label}</td>
                                <td className="px-3.5 py-2 text-right font-mono text-slate-700">
                                  {hasTriple
                                    ? row.awal !== null
                                      ? fmtRp(row.awal)
                                      : "-"
                                    : row.single !== null
                                      ? fmtRp(row.single)
                                      : "-"}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono text-slate-800">
                                  {row.terbaru !== null ? fmtRp(row.terbaru) : "-"}
                                </td>
                                <td
                                  className={`px-3.5 py-2 text-right font-mono font-semibold ${
                                    (delta || 0) < 0
                                      ? "text-rose-600"
                                      : (delta || 0) > 0
                                        ? "text-emerald-700"
                                        : "text-slate-500"
                                  }`}
                                >
                                  {delta !== null && delta !== undefined
                                    ? delta > 0
                                      ? `+${fmtRp(delta)}`
                                      : fmtRp(delta)
                                    : "-"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
