"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  History,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { INPUT_SLOT_LABELS, INPUT_UPLOAD_GUIDE, SE2026_SOURCE_URL } from "@/lib/engines/constants";
import { fmtRelativeAge, fmtRp, fmtWib, getFileFreshness, STALE_FILE_THRESHOLD_DAYS } from "@/lib/formatters";
import Badge from "@/components/Badge";
import { PanelSkeleton, SourceFileCardSkeleton } from "@/components/LoadingSkeleton";

const DATA_TABS = [
  { key: "file", label: "File Sumber", icon: FolderOpen },
  { key: "sebaran", label: "Sebaran Usaha", icon: FileSpreadsheet },
];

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

    const key = parts.length === 1 ? raw : labelRaw || raw;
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

function DataPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawTab = String(searchParams.get("tab") || "file").toLowerCase();
  const activeTab = rawTab === "sebaran" ? "sebaran" : "file";

  const {
    summary,
    loading,
    refreshFromNeon,
    loadMultipleFilesAuto,
    loadSingleSlotFile,
    downloadBackupSnapshot,
    restoreBackupFromFile,
    backupBusy,
  } = useSession();

  const [showSyncLogs, setShowSyncLogs] = useState(false);
  const [activeRegionKode, setActiveRegionKode] = useState("3206");

  const db = summary?.db_status || {};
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
      return { guide, info, st, lastUpdated, freshness };
    });
  }, [inputsMap, sourceStatusMap]);

  const attentionSlots = useMemo(
    () => slotStatuses.filter((s) => s.freshness.needsAttention),
    [slotStatuses]
  );

  const switchTab = (tabKey) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tabKey);
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleMultiChange = (e) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length > 0) loadMultipleFilesAuto(files);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Data &amp; File</h1>
            <Badge tone={loading || db.syncing ? "amber" : db.connected ? "emerald" : "rose"}>
              {loading || db.syncing
                ? "Menghubungkan..."
                : db.connected
                  ? `Terhubung · ${loadedCount}/${totalSlots} file`
                  : "Koneksi Gagal"}
            </Badge>
          </div>
          <p className="mt-0.5 text-sm text-slate-500">
            Kelola file sumber SE2026, cadangan database, dan monitoring sebaran usaha Satker 3206.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => refreshFromNeon()}
            disabled={db.syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${db.syncing ? "animate-spin text-orange-600" : ""}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => setShowSyncLogs((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <History className="h-3.5 w-3.5 text-slate-500" />
            {showSyncLogs ? "Tutup Log" : `Log Tim (${syncLogs.length})`}
          </button>
        </div>
      </div>

      {/* Log Tim Drawer (akses cepat selain Monitor Progress) */}
      {showSyncLogs && (
        <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-800">Log Aktivitas Tim Terbaru ({syncLogs.length})</span>
            <Link
              href="/monitor?tab=riwayat"
              className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:underline"
            >
              Lihat Riwayat Lengkap <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {syncLogs.length === 0 ? (
            <p className="text-slate-400">Belum ada aktivitas tercatat di database tim.</p>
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
        </section>
      )}

      {/* Tab Strip (disimpan di ?tab=file|sebaran) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {DATA_TABS.map((t) => {
          const active = activeTab === t.key;
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => switchTab(t.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              {!loading && t.key === "file" && attentionSlots.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? "bg-amber-400 text-slate-950" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {attentionSlots.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: FILE SUMBER & CADANGAN */}
      {activeTab === "file" && (
        <div className="space-y-5">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">File Sumber SE2026</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Unduh rilis terbaru dari{" "}
                  <a
                    href={SE2026_SOURCE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 font-medium text-orange-700 hover:underline"
                  >
                    Portal Peningkatan Kualitas SE2026 <ExternalLink className="h-3 w-3" />
                  </a>{" "}
                  (file ditandai usang bila belum diperbarui &ge; {STALE_FILE_THRESHOLD_DAYS} hari).
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/80 px-3.5 py-2 text-xs font-semibold text-orange-800 transition hover:bg-orange-100">
                <Upload className="h-3.5 w-3.5" />
                Upload Beberapa File (.xlsx)
                <input type="file" multiple accept=".xlsx" className="hidden" onChange={handleMultiChange} />
              </label>
            </div>

            {/* Banner ringkas hanya muncul bila ada file belum diunggah atau usang (>= 3 hari) */}
            {!loading && attentionSlots.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/90 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <span className="font-semibold">{attentionSlots.length} file perlu dicek/diunggah:</span>{" "}
                  <span>
                    {attentionSlots.map((s) => INPUT_SLOT_LABELS[s.guide.key] || s.guide.label).join(", ")}.
                  </span>
                </div>
              </div>
            )}

            {/* 6 Kartu File Sumber Ringkas (atau skeleton saat menghubungkan database) */}
            {loading ? (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {INPUT_UPLOAD_GUIDE.map((guide) => (
                  <SourceFileCardSkeleton key={guide.key} />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {slotStatuses.map(({ guide, info, st, lastUpdated, freshness }) => {
                const uploader = info.syncedByName || st.synced_by_name;
                const modFile = info.lastModified || st.file_last_modified;
                const cardTooltip = [
                  info.exists ? `File: ${info.name}` : `Pola: ${guide.pattern}`,
                  lastUpdated ? `Diperbarui: ${fmtWib(lastUpdated)}${uploader ? ` oleh ${uploader}` : ""}` : "Belum diunggah ke database",
                  modFile ? `Modifikasi file: ${fmtWib(modFile)}` : null,
                  `Portal: ${guide.portalNav}`,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <div
                    key={guide.key}
                    title={cardTooltip}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs transition ${
                      freshness.state === "missing"
                        ? "border-rose-200 bg-rose-50/30"
                        : freshness.state === "stale"
                          ? "border-amber-200 bg-amber-50/20"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{guide.label}</span>
                        {freshness.needsAttention && <Badge tone={freshness.tone}>{freshness.label}</Badge>}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500">
                        {info.exists ? info.name : `Contoh: ${guide.pattern}`}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {info.exists && lastUpdated ? (
                          <span>
                            Update: <span className="font-medium text-slate-700">{fmtWib(lastUpdated)}</span> ({freshness.ageText})
                          </span>
                        ) : (
                          <span>Belum diunggah · {guide.portalNav}</span>
                        )}
                      </div>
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
                        {info.exists ? "Perbarui" : "Upload"}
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
            )}
          </section>

          {/* Bagian Cadangan Snapshot JSON & Pulihkan dari Cadangan */}
          {loading ? (
            <PanelSkeleton rows={2} />
          ) : (
            <section id="cadangan" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Database className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-slate-900">Cadangan &amp; Pemulihan Database</h2>
                  <div className="text-xs text-slate-700">
                    Cadangan terakhir:{" "}
                    <span className="font-mono font-semibold text-slate-900">
                      {lastBackup?.created_at
                        ? `${fmtWib(lastBackup.created_at)} (${fmtRelativeAge(lastBackup.created_at)})`
                        : "Belum ada cadangan snapshot tercatat"}
                    </span>
                    {lastBackup?.actor_name && (
                      <span className="ml-1.5 text-[11px] text-slate-500">· Oleh {lastBackup.actor_name}</span>
                    )}
                  </div>
                  <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      Unduh snapshot harian sebelum mengganti file sumber. Data cadangan bersifat rahasia — simpan di folder aman dan jangan dikirim lewat aplikasi pesan.
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => downloadBackupSnapshot()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-700" />
                  {backupBusy ? "Memproses..." : "Cadangan Snapshot JSON"}
                </button>
                <label
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 ${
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
            </section>
          )}
        </div>
      )}

      {/* TAB 2: MONITORING SEBARAN USAHA */}
      {activeTab === "sebaran" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          {loading ? (
            <PanelSkeleton rows={5} />
          ) : (
            <>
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
                    {dashFresh.needsAttention && <Badge tone={dashFresh.tone}>{dashFresh.label}</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Ringkasan perbandingan jumlah usaha menurut status badan usaha per wilayah.{" "}
                    <span className="text-slate-400">
                      (Sumber:{" "}
                      <a
                        href={SE2026_SOURCE_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-orange-700 hover:underline"
                      >
                        Portal SE2026
                      </a>{" "}
                      → <b>01. Tabel Dashboard Data Processing</b> → <b>Usaha</b>)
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
                Ambil file <span className="font-mono">[PUBLIKASI]_1._Sebaran_Usaha_Menurut_Status_Badan_Usaha_*.xlsx</span> dari portal.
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

                const hasTerbaruRows = detailEntries.some((r) => r.terbaru !== null && r.terbaru !== undefined);
                const allTerbaruZero =
                  hasTerbaruRows &&
                  detailEntries.every((r) => r.terbaru === null || Number(r.terbaru) === 0);

                return (
                  <div key={idx} className="space-y-4 rounded-xl border border-slate-200/80 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{t.title}</div>
                        {t.subtitle && <div className="text-xs text-slate-500">{t.subtitle}</div>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {allTerbaruZero ? (
                          <Badge tone="slate">
                            <Info className="h-3 w-3" /> Nilai Terbaru Kosong (0)
                          </Badge>
                        ) : t.anomalies?.length > 0 ? (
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
                                  allTerbaruZero
                                    ? "text-slate-600"
                                    : summaryTotal.delta < 0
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

                    {allTerbaruZero ? (
                      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                        <span>
                          Semua nilai &apos;Terbaru&apos; pada file sumber bernilai 0. Periksa apakah snapshot di portal sudah diperbarui.
                        </span>
                      </div>
                    ) : (
                      t.anomalies?.length > 0 && (
                        <div className="rounded-lg bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800">
                          {t.anomalies.join(" · ")}
                        </div>
                      )
                    )}

                    {detailEntries.length > 0 && (
                      <div className="overflow-hidden rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3.5 py-2.5 font-semibold">Status Badan Usaha</th>
                              <th className="w-28 px-3.5 py-2.5 text-right font-semibold">Awal</th>
                              <th className="w-28 px-3.5 py-2.5 text-right font-semibold">Terbaru</th>
                              <th className="w-32 px-3.5 py-2.5 text-right font-semibold">Perubahan (&Delta;)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {detailEntries.map((row, ri) => {
                              const delta = row.delta;
                              const hasTriple = row.awal !== null || row.terbaru !== null || delta !== null;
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
                                      allTerbaruZero
                                        ? "text-slate-500"
                                        : (delta || 0) < 0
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
            </>
          )}
        </section>
      )}
    </div>
  );
}

export default function DataFilePage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400">Memuat halaman Data &amp; File...</div>}>
      <DataPageContent />
    </Suspense>
  );
}
