"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Activity, ArrowRight, Database, FileSpreadsheet, History, Users } from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { INPUT_UPLOAD_GUIDE } from "@/lib/engines/constants";
import {
  buildHomeRecentLogs,
  buildHomeTeamProgress,
  isBackupStaleOrMissing,
} from "@/lib/homeViewHelpers";
import { fmtRelativeAge, fmtRp, fmtWib, getFileFreshness } from "@/lib/formatters";
import { PanelSkeleton, StatCardSkeleton, StatusRowsSkeleton } from "@/components/LoadingSkeleton";
import PendingExportBanner from "@/components/PendingExportBanner";

export default function HomePage() {
  const { summary, loading, teamActors, actorName, triggerExport } = useSession();

  const kbli = summary?.kbli || {};
  const ntb = summary?.ntb || {};
  const ekstrim = summary?.ekstrim || {};
  const konf = summary?.konfirmasi || {};
  const db = summary?.db_status || {};
  const lastSrc = db.lastSourceSync;
  const lastBackup = db.lastBackupSync;
  const sourceStatusMap = db.sourceSyncStatus || {};
  const syncLogs = db.syncLogs || [];
  const inputsMap = summary?.inputs || {};
  const loadedCount = Object.values(inputsMap).filter((x) => x.exists).length;
  const totalSlots = INPUT_UPLOAD_GUIDE.length;

  const attentionFilesCount = useMemo(() => {
    if (loading) return 0;
    return INPUT_UPLOAD_GUIDE.filter((guide) => {
      const info = inputsMap[guide.key] || {};
      const st = sourceStatusMap[guide.key] || {};
      return getFileFreshness(info.syncedAt || st.synced_at || null).needsAttention;
    }).length;
  }, [inputsMap, loading, sourceStatusMap]);

  const teamProgress = useMemo(
    () =>
      buildHomeTeamProgress({
        teamActors,
        currentActor: actorName || summary?.raw_actor_name || "",
        kbliRecords: summary?.datasets?.kbliRecords || [],
        kbliDecisions: summary?.datasets?.kbliDecisions || {},
        konfirmasiDrafts: summary?.datasets?.konfirmasiDrafts || [],
        ipasDrafts: summary?.datasets?.ipasDrafts || [],
        ipasResultFiles: summary?.datasets?.ipasResultFiles || [],
        syncLogs,
        kbliTotalOverride: kbli.total ?? null,
      }),
    [
      teamActors,
      actorName,
      summary?.raw_actor_name,
      summary?.datasets?.kbliRecords,
      summary?.datasets?.kbliDecisions,
      summary?.datasets?.konfirmasiDrafts,
      summary?.datasets?.ipasDrafts,
      summary?.datasets?.ipasResultFiles,
      syncLogs,
      kbli.total,
    ]
  );

  const recentLogGroups = useMemo(() => buildHomeRecentLogs(syncLogs, 5), [syncLogs]);
  const backupDue = !loading && isBackupStaleOrMissing(lastBackup);

  return (
    <div className="space-y-6 overflow-x-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900">Ringkasan Pemeriksaan</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Data sumber dan hasil kerja tim tersimpan terpusat di database tim untuk Satker 3206.
          </p>
        </div>
        <button
          type="button"
          onClick={() => triggerExport("konfirmasi")}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-orange-700"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Unduh Konfirmasi Data (.xlsx)
        </button>
      </div>

      {/* Banner batch menunggu konfirmasi setor */}
      <PendingExportBanner showHistoryLink={true} />

      {/* 4 Kartu Angka Utama */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/kbli"
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Cek KBLI</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {fmtRp(teamProgress.combinedCheckedKbli ?? (kbli.reviewed_in_session || 0))}{" "}
              <span className="text-sm font-normal text-slate-400">/ {fmtRp(kbli.total || 0)}</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {teamProgress.excelKbli > 0
                ? `${fmtRp(teamProgress.excelKbli)} di Excel OneDrive + ${fmtRp(teamProgress.checkedKbli)} di website`
                : "Usaha sudah dicek di penyimpanan tim"}
            </div>
          </Link>

          <Link
            href="/ntb"
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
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
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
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
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Siap Konfirmasi</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
            </div>
            <div className="mt-2 text-2xl font-bold text-emerald-600">{konf.drafts_count || 0} baris</div>
            <div className="mt-1 text-xs text-slate-500">Sudah ada di Excel: {konf.existing_3206 || 0} baris</div>
          </Link>
        </div>
      )}

      {/* Ringkasan Status Sumber & Cadangan dalam 2 Baris Ringkas */}
      {loading ? (
        <StatusRowsSkeleton rows={2} />
      ) : (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-slate-700">
              <Database
                className={`h-3.5 w-3.5 shrink-0 ${
                  db.syncing
                    ? "text-amber-500"
                    : db.connected
                      ? "text-emerald-600"
                      : "text-rose-500"
                }`}
              />
              <span className="break-words">
                {db.syncing
                  ? `Data sumber ${loadedCount}/${totalSlots} · menyambungkan...`
                  : db.connected
                    ? `Data sumber ${loadedCount}/${totalSlots} terhubung · diperbarui ${
                        lastSrc?.synced_at ? fmtRelativeAge(lastSrc.synced_at) : "belum ada"
                      }`
                    : `Data sumber ${loadedCount}/${totalSlots} · koneksi terputus`}
              </span>
              {attentionFilesCount > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  {attentionFilesCount} perlu dicek
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <Link
                href="/monitor?tab=riwayat"
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
              >
                <History className="h-3.5 w-3.5" />
                Log Tim ({syncLogs.length})
              </Link>
              <Link
                href="/data?tab=file"
                className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:underline"
              >
                Kelola &rarr;
              </Link>
            </div>
          </div>

          {/* Baris Cadangan terakhir: font biasa; netral saat aman, kuning lembut tanpa ikon/lencana jika > 1 hari atau belum ada */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-b-2xl px-4 py-3 ${
              backupDue ? "bg-amber-50/70 text-amber-900" : "text-slate-700"
            }`}
          >
            <span className="min-w-0 break-words">
              Cadangan terakhir:{" "}
              <span className={backupDue ? "font-semibold text-amber-800" : "font-semibold text-slate-900"}>
                {lastBackup?.created_at
                  ? `${fmtWib(lastBackup.created_at)} (${fmtRelativeAge(lastBackup.created_at)})`
                  : "Belum ada cadangan tercatat"}
              </span>
            </span>

            <Link
              href="/data?tab=file#cadangan"
              className={`inline-flex shrink-0 items-center gap-1 font-medium ${
                backupDue ? "text-amber-800 hover:underline" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Cadangan &amp; Pulihkan <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      )}

      {/* 2 Blok Bawah: Progres Tim (gantikan Perlu perhatian) & Aktivitas Terbaru */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PanelSkeleton rows={3} showProgressBar />
          <PanelSkeleton rows={5} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Progres Tim (netral abu-abu / biru lembut tanpa merah/kuning/ikon peringatan) */}
        <section className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 shrink-0 text-sky-600" />
              <h2 className="text-sm font-semibold text-slate-900">Progres Tim</h2>
            </div>
            <Link
              href="/monitor"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
            >
              Lihat detail <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="mt-3 space-y-3">
            <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Total Cek KBLI</span>
                <span className="text-slate-800">
                  <b>{fmtRp(teamProgress.combinedCheckedKbli ?? teamProgress.checkedKbli)}</b> dari{" "}
                  <b>{fmtRp(teamProgress.totalKbli)}</b> (
                  <b>{(teamProgress.combinedPct ?? teamProgress.pct).toFixed(1).replace(".", ",")}%</b>)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-sky-600 transition-all"
                  style={{ width: `${teamProgress.combinedPct ?? teamProgress.pct}%` }}
                />
              </div>
              {teamProgress.excelKbli > 0 && (
                <div className="text-[11px] text-slate-500">
                  {fmtRp(teamProgress.excelKbli)} sudah di Excel OneDrive · {fmtRp(teamProgress.checkedKbli)} dikerjakan di website
                </div>
              )}
            </div>

            {teamProgress.operators.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-400">
                Belum ada progres petugas aktif tercatat.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {teamProgress.operators.map((op) => (
                  <div key={op.name} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-semibold capitalize text-slate-800">{op.name}</span>
                      {op.is_me && (
                        <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                          Anda
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-[11px] text-slate-600">
                      <span>
                        <b className="text-slate-900">{fmtRp(op.kbli_total)}</b> dicek
                      </span>
                      <span
                        className="text-slate-400"
                        title={op.last_activity_at ? fmtWib(op.last_activity_at) : ""}
                      >
                        {op.last_activity_at ? fmtRelativeAge(op.last_activity_at) : "-"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Aktivitas terbaru */}
        <section className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 shrink-0 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">Aktivitas terbaru</h2>
            </div>
            <Link
              href="/monitor?tab=riwayat"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
            >
              Lihat semua <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {recentLogGroups.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-6 text-xs text-slate-400">
              Belum ada aktivitas tercatat di database tim.
            </div>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-xs">
              {recentLogGroups.map((grp) => {
                const log = grp.primary;
                return (
                  <li
                    key={grp.key}
                    className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-slate-800 break-words">{log.summary}</span>
                      {grp.count > 1 && (
                        <span className="ml-1.5 inline-flex items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          &times;{grp.count}
                        </span>
                      )}
                      <span className="ml-2 text-slate-500">· Oleh: {log.actor_name}</span>
                    </div>
                    <span
                      className="shrink-0 text-[11px] text-slate-400"
                      title={fmtWib(log.created_at)}
                    >
                      {fmtRelativeAge(log.created_at)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        </div>
      )}
    </div>
  );
}
