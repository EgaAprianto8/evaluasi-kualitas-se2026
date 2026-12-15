"use client";

import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  FolderKanban,
  History,
  Layers,
  RefreshCw,
  Search,
  Tags,
  Users,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { buildProgressMonitor } from "@/lib/monitorStats";
import { buildAccountTableModel, formatCategoryChips } from "@/lib/monitorAccountTable";
import {
  groupConsecutiveLogs,
  LOG_QUICK_CHIPS,
  matchesLogQuickChip,
  normalizeMonitorTab,
} from "@/lib/monitorViewHelpers";
import { isSameActor } from "@/lib/syncState";
import { fmtPct, fmtRelativeAge, fmtRp, fmtWib } from "@/lib/formatters";
import Badge from "@/components/Badge";
import { PanelSkeleton, StatCardSkeleton } from "@/components/LoadingSkeleton";
import Modal from "@/components/Modal";
import TablePagination from "@/components/TablePagination";

const ACTION_TYPE_META = {
  kbli: { label: "Cek KBLI", tone: "blue" },
  konfirmasi: { label: "Konfirmasi Data", tone: "emerald" },
  ekstrim: { label: "Data Ekstrim", tone: "amber" },
  ipas: { label: "Permintaan IPAS", tone: "indigo" },
  ipas_result: { label: "Hasil IPAS", tone: "indigo" },
  source_sync: { label: "Update File", tone: "slate" },
  workspace: { label: "Sinkronisasi", tone: "slate" },
};

function SortHeaderButton({ label, sortKey, currentSort, sortDir, onSort, align = "left", title = "" }) {
  const active = currentSort === sortKey;
  const Icon = !active ? ArrowUpDown : sortDir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      title={title || `Urutkan berdasarkan ${label}`}
      className={`inline-flex items-center gap-0.5 leading-tight font-medium transition hover:text-slate-900 xl:gap-1 xl:whitespace-nowrap ${
        align === "right" ? "ml-auto flex-row-reverse text-right" : "text-left"
      } ${active ? "text-orange-700" : "text-slate-600"}`}
    >
      <span>{label}</span>
      <Icon className={`h-3 w-3 shrink-0 ${active ? "text-orange-600" : "text-slate-400"}`} />
    </button>
  );
}

function ActorDetailPanel({ actor, onFilterLogs }) {
  const activeCat = actor.active_category;
  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <FolderKanban className="h-3.5 w-3.5 text-orange-600" />
              KBLI yang sedang dikerjakan
            </span>
            {activeCat && (
              <span className="font-mono text-[11px] font-semibold text-orange-700">
                {fmtRp(activeCat.count)} / {fmtRp(activeCat.total_in_cat)} usaha
              </span>
            )}
          </div>

          {activeCat ? (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="inline-flex items-center rounded-md bg-orange-100 px-2 py-0.5 font-mono text-[11px] font-bold text-orange-800">
                    Kategori {activeCat.kategori}
                  </span>{" "}
                  <span className="font-medium text-slate-800">{activeCat.label}</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  Porsi: <b className="text-slate-800">{fmtPct(activeCat.pct_by_actor_of_cat / 100)}</b>
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-orange-500 transition-all"
                  style={{ width: `${Math.max(4, Math.min(100, activeCat.pct_by_actor_of_cat))}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="mt-1.5 text-[11px] text-slate-400">
              Belum ada pemeriksaan KBLI yang tersimpan oleh akun ini.
            </div>
          )}

          {actor.kbli_categories.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
              {actor.kbli_categories.map((cat) => (
                <span
                  key={cat.kategori}
                  title={`${cat.label} — ${cat.count} usaha dicek oleh ${actor.name} (${cat.changed} ubah, ${cat.kept} tetap)`}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                >
                  <span className="font-mono font-bold text-orange-700">Kat. {cat.kategori}</span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-slate-900">{fmtRp(cat.count)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3.5 lg:col-span-6">
          <div className="space-y-2 text-[11px]">
            <div>
              <div className="font-medium text-slate-400">Usaha terakhir</div>
              {actor.active_kbli_sample ? (
                <div className="mt-0.5 text-slate-700">
                  <span className="font-semibold text-slate-900">{actor.active_kbli_sample.nama_usaha}</span>{" "}
                  <span className="text-slate-400">→</span>{" "}
                  <span className="font-mono font-semibold text-slate-800">
                    {actor.active_kbli_sample.kategori_final} {actor.active_kbli_sample.kbli_final}
                  </span>
                </div>
              ) : (
                <div className="mt-0.5 text-slate-400">Belum ada usaha yang dicek.</div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-2">
              <div className="font-medium text-slate-400">Aktivitas terakhir</div>
              {actor.last_log ? (
                <div className="mt-0.5 text-slate-700">
                  <span className="font-medium text-slate-800">{actor.last_log.summary}</span>
                  {actor.last_log.created_at && (
                    <span className="ml-1.5 text-slate-400">
                      ({fmtRelativeAge(actor.last_log.created_at)} · {fmtWib(actor.last_log.created_at)})
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-0.5 text-slate-400">Belum ada log aktivitas.</div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px]">
            <span className="text-slate-500">
              Ubah: <b className="text-slate-800">{fmtRp(actor.kbli_changed)}</b> · Tetap:{" "}
              <b className="text-slate-800">{fmtRp(actor.kbli_kept)}</b> · Upload:{" "}
              <b className="text-slate-800">{fmtRp(actor.upload_total)}</b>
            </span>
            <button
              type="button"
              onClick={onFilterLogs}
              className="font-semibold text-orange-700 hover:underline"
            >
              Filter Aktivitas Akun
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MonitorProgressContent() {
  const { summary, loading, teamActors, actorName, refreshFromNeon } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeTab = normalizeMonitorTab(searchParams.get("tab"));

  const [accountActorFilter, setAccountActorFilter] = useState("");
  const [logActorFilter, setLogActorFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [actionChip, setActionChip] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [onlyActiveCats, setOnlyActiveCats] = useState(true);
  const [sortBy, setSortBy] = useState("last_activity_at");
  const [sortDir, setSortDir] = useState("desc");
  const [expandedActors, setExpandedActors] = useState({});
  const [expandedLogGroups, setExpandedLogGroups] = useState({});
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(25);
  const [categoryActorsModal, setCategoryActorsModal] = useState(null);

  const db = summary?.db_status || {};
  const kbliRecords = summary?.datasets?.kbliRecords || [];
  const kbliDecisions = summary?.datasets?.kbliDecisions || {};
  const konfirmasiDrafts = summary?.datasets?.konfirmasiDrafts || [];
  const ipasDrafts = summary?.datasets?.ipasDrafts || [];
  const ipasResultFiles = summary?.datasets?.ipasResultFiles || [];
  const syncLogs = db.syncLogs || [];

  useEffect(() => {
    refreshFromNeon({ silent: true });
  }, [refreshFromNeon]);

  const switchTab = (nextTab) => {
    const normalized = normalizeMonitorTab(nextTab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", normalized);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const monitor = useMemo(
    () =>
      buildProgressMonitor({
        teamActors,
        currentActor: actorName || summary?.raw_actor_name || "",
        kbliRecords,
        kbliDecisions,
        konfirmasiDrafts,
        ipasDrafts,
        ipasResultFiles,
        syncLogs,
      }),
    [teamActors, actorName, summary?.raw_actor_name, kbliRecords, kbliDecisions, konfirmasiDrafts, ipasDrafts, ipasResultFiles, syncLogs]
  );

  const accountTable = useMemo(
    () =>
      buildAccountTableModel(monitor.actors, {
        actorFilter: accountActorFilter,
        sortBy,
        sortDir,
      }),
    [monitor.actors, accountActorFilter, sortBy, sortDir]
  );

  const handleSort = (key) => {
    if (sortBy === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const toggleActorRow = (name) => {
    const k = String(name || "").toLowerCase();
    setExpandedActors((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  const toggleLogGroup = (key) => {
    setExpandedLogGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleFilterActorInHistory = (name) => {
    setLogActorFilter(name || "");
    setLogPage(1);
    switchTab("riwayat");
  };

  const displayedCategories = useMemo(() => {
    if (!onlyActiveCats) return monitor.categories;
    return monitor.categories.filter((c) => (c.combined_reviewed ?? c.reviewed) > 0);
  }, [monitor.categories, onlyActiveCats]);

  const filteredLogs = useMemo(() => {
    const ql = logSearch.trim().toLowerCase();
    return syncLogs.filter((log) => {
      if (logActorFilter && !isSameActor(log.actor_name, logActorFilter)) return false;
      if (actionChip && !matchesLogQuickChip(log, actionChip)) return false;
      if (actionFilter && log.action_type !== actionFilter) return false;
      if (ql) {
        const blob = `${log.actor_name || ""} ${log.action_type || ""} ${log.summary || ""}`.toLowerCase();
        if (!blob.includes(ql)) return false;
      }
      return true;
    });
  }, [syncLogs, logActorFilter, actionChip, actionFilter, logSearch]);

  const groupedLogs = useMemo(() => groupConsecutiveLogs(filteredLogs), [filteredLogs]);

  const totalLogPages = Math.max(1, Math.ceil(groupedLogs.length / Math.max(1, logPageSize)));
  const safeLogPage = Math.min(logPage, totalLogPages);
  const pagedLogGroups = groupedLogs.slice((safeLogPage - 1) * logPageSize, safeLogPage * logPageSize);

  const showAndaBadge = !logActorFilter;
  const { overview } = monitor;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Monitor Progress Tim</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Pantau progres setiap pemegang akun, kategori KBLI yang sedang dikerjakan, dan riwayat aktivitas terbaru.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => refreshFromNeon()}
            disabled={db.syncing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${db.syncing ? "animate-spin" : ""}`} />
            Segarkan Progress
          </button>
        </div>
      </div>

      {/* 4 Kartu Ringkasan Tim */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pemegang Akun</span>
              <Users className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{overview.total_actors} akun</div>
            <div className="mt-1 text-xs text-slate-500">
              Aktif hari ini: <b className="text-emerald-700">{overview.active_actors_today} akun</b>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Cek KBLI Tim</span>
              <Tags className="h-4 w-4 text-orange-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {fmtRp(overview.kbli_combined_reviewed ?? overview.kbli_reviewed)}{" "}
              <span className="text-sm font-normal text-slate-400">/ {fmtRp(overview.kbli_total)}</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Tercapai:{" "}
              <b className="text-orange-700">
                {fmtPct((overview.kbli_combined_pct ?? overview.kbli_pct) / 100)}
              </b>
              {Number(overview.kbli_excel_reviewed || 0) > 0 && (
                <span className="ml-1 text-slate-500">
                  ({fmtRp(overview.kbli_reviewed)} akun + {fmtRp(overview.kbli_excel_reviewed)} Excel lainnya)
                </span>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Draft Konfirmasi Data</span>
              <FileCheck2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-emerald-700">{fmtRp(overview.konfirmasi_total)} baris</div>
            <div className="mt-1 text-xs text-slate-500">
              Antrean IPAS: <b>{fmtRp(overview.ipas_drafts_total)}</b> · Hasil IPAS: <b>{overview.ipas_uploads_total} file</b>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Log Aktivitas Terbaru</span>
              <Activity className="h-4 w-4 text-blue-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{fmtRp(overview.logs_count)}</div>
            <div className="mt-1 text-xs text-slate-500">Tercatat otomatis di database tim</div>
          </div>
        </div>
      )}

      {/* Tab Halaman Monitor: Per Akun | Per Kategori | Riwayat Aktivitas */}
      <div
        role="tablist"
        aria-label="Tab Monitor Progress"
        className="flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible sm:pb-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "akun"}
          onClick={() => switchTab("akun")}
          className={`flex min-w-[215px] shrink-0 items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left transition sm:min-w-0 ${
            activeTab === "akun"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/20"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Users className={`h-4 w-4 shrink-0 ${activeTab === "akun" ? "text-orange-600" : "text-slate-400"}`} />
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-900">
                Per Akun ({accountTable.visibleRows.length})
              </div>
              <div className="truncate text-[11px] text-slate-500">Progres per pemegang akun</div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
            {accountTable.visibleRows.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "kategori"}
          onClick={() => switchTab("kategori")}
          className={`flex min-w-[215px] shrink-0 items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left transition sm:min-w-0 ${
            activeTab === "kategori"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/20"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Layers className={`h-4 w-4 shrink-0 ${activeTab === "kategori" ? "text-orange-600" : "text-slate-400"}`} />
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-900">
                Per Kategori ({displayedCategories.length})
              </div>
              <div className="truncate text-[11px] text-slate-500">Sebaran cek KBLI A–V</div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
            {displayedCategories.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "riwayat"}
          onClick={() => switchTab("riwayat")}
          className={`flex min-w-[215px] shrink-0 items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left transition sm:min-w-0 ${
            activeTab === "riwayat"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/20"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <History className={`h-4 w-4 shrink-0 ${activeTab === "riwayat" ? "text-orange-600" : "text-slate-400"}`} />
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-900">
                Riwayat Aktivitas ({filteredLogs.length})
              </div>
              <div className="truncate text-[11px] text-slate-500">Jejak aksi &amp; filter cepat</div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
            {groupedLogs.length}
          </span>
        </button>
      </div>

      {/* Tab 1: Progress per Pemegang Akun */}
      {loading ? (
        <PanelSkeleton rows={6} />
      ) : activeTab === "akun" && (
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-orange-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Progress per Pemegang Akun ({accountTable.visibleRows.length})
              </h2>
              <p className="text-xs text-slate-500">
                Klik baris untuk melihat kategori KBLI yang sedang dikerjakan, usaha terakhir, dan tautan riwayat.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {accountActorFilter && (
              <button
                type="button"
                onClick={() => setAccountActorFilter("")}
                className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
              >
                Tampilkan Semua Akun
              </button>
            )}

            <select
              value={accountActorFilter}
              onChange={(e) => setAccountActorFilter(e.target.value)}
              aria-label="Filter Pemegang Akun"
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-orange-400"
            >
              <option value="">Semua Pemegang Akun ({accountTable.totalVisibleCount})</option>
              {accountTable.dropdownActors.map((a) => (
                <option key={a.name} value={a.name}>
                  {a.name}
                  {a.is_test_actor ? " [Uji]" : ""} — {fmtRp(a.kbli_total)} KBLI
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Baris Ringkasan Tim di Atas Tabel */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span className="font-semibold text-slate-900">Ringkasan Tim</span>
            <span className="text-slate-400">·</span>
            <span>
              <b className="text-slate-800">{accountTable.teamTotals.account_count}</b> akun
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
            <span title="Total usaha yang sudah dicek oleh pemegang akun (termasuk yang sudah masuk Excel OneDrive)">
              Cek KBLI Akun:{" "}
              <b className="font-mono text-slate-900">{fmtRp(accountTable.teamTotals.kbli_total)}</b>
            </span>
            {Number(overview.kbli_excel_reviewed || 0) > 0 && (
              <span title="Baris yang sudah terisi di file Excel OneDrive tanpa catatan pemegang akun">
                Excel Lainnya:{" "}
                <b className="font-mono text-teal-700">{fmtRp(overview.kbli_excel_reviewed)}</b>
              </span>
            )}
            <span>
              Konfirmasi:{" "}
              <b className="font-mono text-emerald-700">{fmtRp(accountTable.teamTotals.konfirmasi_total)}</b>
            </span>
            <span>
              Ekstrim:{" "}
              <b className="font-mono text-amber-700">{fmtRp(accountTable.teamTotals.konfirmasi_ekstrim)}</b>
            </span>
          </div>
        </div>

        {accountTable.visibleRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            Belum ada pemegang akun aktif yang tercatat di database.
          </div>
        ) : (
          <>
            {/* Tabel Desktop (>= 1024px) */}
            <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white lg:block">
              <table className="w-full table-fixed text-left text-xs">
                <colgroup>
                  <col className="w-[18%]" />
                  <col className="w-[11.5%]" />
                  <col className="w-[8.5%]" />
                  <col className="w-[7%]" />
                  <col className="w-[7%]" />
                  <col className="w-[11%]" />
                  <col className="w-[8.5%]" />
                  <col className="w-[8.5%]" />
                  <col className="w-[8%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                  <tr>
                    <th className="px-2.5 py-2.5 xl:px-3">
                      <SortHeaderButton
                        label="Akun"
                        sortKey="name"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-1 py-2 xl:px-2">
                      <SortHeaderButton
                        label="Terakhir aktif"
                        sortKey="last_activity_at"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Cek KBLI"
                        sortKey="kbli_total"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Ubah"
                        sortKey="kbli_changed"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Tetap"
                        sortKey="kbli_kept"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Konfirmasi"
                        sortKey="konfirmasi_total"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Ekstrim"
                        sortKey="konfirmasi_ekstrim"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Minta IPAS"
                        sortKey="ipas_drafts_count"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1 py-2 text-right xl:px-2">
                      <SortHeaderButton
                        label="Upload"
                        sortKey="upload_total"
                        currentSort={sortBy}
                        sortDir={sortDir}
                        onSort={handleSort}
                        align="right"
                      />
                    </th>
                    <th className="px-1.5 py-2 leading-tight font-medium text-slate-600 xl:px-3">Kategori dikerjakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accountTable.visibleRows.map((a) => {
                    const rowKey = a.name.toLowerCase();
                    const isExpanded = Boolean(expandedActors[rowKey]);
                    const chips = formatCategoryChips(a.kbli_categories, 3);
                    const fullDate = a.last_activity_at ? fmtWib(a.last_activity_at) : "Belum ada aktivitas";
                    return (
                      <Fragment key={rowKey}>
                        <tr
                          tabIndex={0}
                          aria-expanded={isExpanded}
                          onClick={() => toggleActorRow(a.name)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleActorRow(a.name);
                            }
                          }}
                          className={`h-[52px] cursor-pointer transition ${
                            a.is_me
                              ? "bg-orange-50/40 hover:bg-orange-50/75"
                              : "hover:bg-slate-50"
                          }`}
                        >
                        <td className="px-2.5 py-2 xl:px-3">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            )}
                            {a.active_recently && (
                              <span
                                title="Aktif baru saja"
                                aria-label="Aktif"
                                className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                              />
                            )}
                            <span title={a.name} className="truncate font-semibold text-slate-900">
                              {a.name}
                            </span>
                            {a.is_test_actor && (
                              <span className="shrink-0 rounded bg-slate-200/80 px-1 py-0.5 text-[9px] font-semibold text-slate-600">
                                Uji
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-1.5 py-2 xl:px-2">
                          <span
                            title={fullDate}
                            className="block truncate text-[11px] text-slate-600"
                          >
                            {a.last_activity_at ? fmtRelativeAge(a.last_activity_at) : "-"}
                          </span>
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono font-semibold tabular-nums text-slate-900 xl:px-2">
                          {fmtRp(a.kbli_total)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-700 xl:px-2">
                          {fmtRp(a.kbli_changed)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-700 xl:px-2">
                          {fmtRp(a.kbli_kept)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono font-semibold tabular-nums text-emerald-700 xl:px-2">
                          {fmtRp(a.konfirmasi_total)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono tabular-nums text-amber-700 xl:px-2">
                          {fmtRp(a.konfirmasi_ekstrim)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono font-semibold tabular-nums text-indigo-700 xl:px-2">
                          {fmtRp(a.ipas_drafts_count)}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-800 xl:px-2">
                          {fmtRp(a.upload_total)}
                        </td>
                        <td className="px-1.5 py-2 xl:px-3">
                          {chips.visible.length === 0 ? (
                            <span className="text-slate-400">-</span>
                          ) : (
                            <div className="flex flex-nowrap items-center gap-0.5 overflow-hidden xl:gap-1">
                              {chips.visible.map((cat) => (
                                <span
                                  key={cat.kategori}
                                  title={`${cat.label} — ${fmtRp(cat.count)} usaha`}
                                  className="inline-flex shrink-0 items-center rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] font-bold text-orange-700 xl:px-1.5"
                                >
                                  {cat.kategori}
                                </span>
                              ))}
                              {chips.overflowCount > 0 && (
                                <span
                                  title={`${chips.overflowCount} kategori lainnya`}
                                  className="inline-flex shrink-0 items-center rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-600"
                                >
                                  +{chips.overflowCount}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={10} className="px-4 py-3.5">
                            <ActorDetailPanel
                              actor={a}
                              onFilterLogs={() => handleFilterActorInHistory(a.name)}
                            />
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Kartu Ringkas Responsif (< 1024px) */}
            <div className="space-y-2.5 lg:hidden">
              {accountTable.visibleRows.map((a) => {
                const rowKey = a.name.toLowerCase();
                const isExpanded = Boolean(expandedActors[rowKey]);
                return (
                  <div
                    key={rowKey}
                    className={`overflow-hidden rounded-2xl border bg-white transition ${
                      a.is_me ? "border-orange-300/90 ring-1 ring-orange-100" : "border-slate-200"
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleActorRow(a.name)}
                      className="w-full p-3.5 text-left transition hover:bg-slate-50/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {a.active_recently && (
                            <span
                              title="Aktif baru saja"
                              className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                            />
                          )}
                          <span className="truncate text-sm font-bold text-slate-900">{a.name}</span>
                          {a.is_test_actor && (
                            <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              Uji
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-500">
                          <span title={a.last_activity_at ? fmtWib(a.last_activity_at) : ""}>
                            {a.last_activity_at ? fmtRelativeAge(a.last_activity_at) : "-"}
                          </span>
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-slate-400" />
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-xl bg-slate-50 px-2.5 py-2 text-center">
                        <div>
                          <div className="text-[10px] text-slate-400">Cek KBLI</div>
                          <div className="font-mono text-xs font-bold text-slate-900">{fmtRp(a.kbli_total)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">Konfirmasi</div>
                          <div className="font-mono text-xs font-bold text-emerald-700">
                            {fmtRp(a.konfirmasi_total)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">Ekstrim</div>
                          <div className="font-mono text-xs font-bold text-amber-700">
                            {fmtRp(a.konfirmasi_ekstrim)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">Minta IPAS</div>
                          <div className="font-mono text-xs font-bold text-indigo-700">
                            {fmtRp(a.ipas_drafts_count)}
                          </div>
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-100 bg-slate-50/70 p-3.5">
                        <ActorDetailPanel
                          actor={a}
                          onFilterLogs={() => handleFilterActorInHistory(a.name)}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
      )}

      {/* Tab 2: Sebaran Progress KBLI per Kategori (A-V) */}
      {!loading && activeTab === "kategori" && (
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-orange-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Progress Cek KBLI per Kategori Usaha ({displayedCategories.length})
              </h2>
              <p className="text-xs text-slate-500">
                Memudahkan pembagian tugas agar tiap kategori KBLI jelas siapa yang sedang mengerjakan.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyActiveCats}
              onChange={(e) => setOnlyActiveCats(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-orange-600"
            />
            <span>Hanya kategori yang sudah mulai dicek</span>
          </label>
        </div>

        {displayedCategories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
            Belum ada kategori KBLI yang cocok dengan filter saat ini.
          </p>
        ) : (
          <div className="overflow-x-auto lg:overflow-visible rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 xl:px-4">Kategori</th>
                  <th className="px-3 py-2.5 xl:px-4">Progress Cek</th>
                  <th className="px-3 py-2.5 xl:px-4">Dikerjakan Oleh</th>
                  <th className="px-3 py-2.5 xl:px-4">Update Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedCategories.map((cat) => (
                  <tr key={cat.kategori} className="transition hover:bg-slate-50/80">
                    <td className="px-3 py-3 align-middle xl:px-4">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 px-1.5 font-mono text-[11px] font-bold text-white">
                          {cat.kategori}
                        </span>
                        <span className="font-medium text-slate-800">{cat.label}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top lg:min-w-[140px] xl:px-4">
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-slate-900">
                          {fmtRp(cat.combined_reviewed ?? cat.reviewed)} / {fmtRp(cat.total)}
                        </span>
                        <span className="text-slate-500">{fmtPct((cat.combined_pct ?? cat.pct) / 100)}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{
                            width: `${(cat.combined_reviewed ?? cat.reviewed) > 0 ? Math.max(3, cat.combined_pct ?? cat.pct) : 0}%`,
                          }}
                        />
                      </div>
                      {Number(cat.excel_reviewed || 0) > 0 && (
                        <div className="mt-1 text-[10px] text-slate-500">
                          Akun: {fmtRp(cat.reviewed)} · Excel lainnya: {fmtRp(cat.excel_reviewed)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top xl:px-4">
                      {cat.actors.length === 0 ? (
                        cat.excel_reviewed > 0 ? (
                          <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-teal-800">
                            Terisi di Excel OneDrive
                          </span>
                        ) : (
                          <span className="text-slate-400">Belum ada yang mengerjakan</span>
                        )
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cat.actors.slice(0, 2).map((act) => (
                            <button
                              key={act.name}
                              type="button"
                              onClick={() => handleFilterActorInHistory(act.name)}
                              title={`Lihat aktivitas ${act.name} di tab Riwayat`}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                act.is_me
                                  ? "border-orange-200 bg-orange-50 text-orange-800 hover:bg-orange-100"
                                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              <span>{act.name}</span>
                              <span className="font-mono font-bold">({fmtRp(act.count)})</span>
                            </button>
                          ))}
                          {cat.actors.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setCategoryActorsModal(cat)}
                              title={`Lihat semua ${cat.actors.length} akun di Kategori ${cat.kategori}`}
                              className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700 transition hover:bg-orange-100"
                            >
                              (+{cat.actors.length - 2})
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 align-top text-slate-500 xl:px-4">
                      {cat.last_at ? (
                        <div>
                          <div className="font-medium text-slate-700">{fmtRelativeAge(cat.last_at)}</div>
                          <div className="text-[10px] text-slate-400">{fmtWib(cat.last_at)}</div>
                        </div>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* Tab 3: Riwayat Aktivitas Tiap Pemegang Akun */}
      {!loading && activeTab === "riwayat" && (
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-orange-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Riwayat Aktivitas Tim ({filteredLogs.length})
              </h2>
              <p className="text-xs text-slate-500">
                Rekam jejak pemeriksaan KBLI, draft konfirmasi, permintaan IPAS, hingga pembaruan file sumber.
                {groupedLogs.length < filteredLogs.length && (
                  <span className="ml-1 text-slate-600">
                    · Ringkas menjadi <b>{groupedLogs.length}</b> baris beruntun
                  </span>
                )}
              </p>
            </div>
          </div>

          {logActorFilter && (
            <button
              type="button"
              onClick={() => {
                setLogActorFilter("");
                setLogPage(1);
              }}
              className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
            >
              Reset Filter Akun ({logActorFilter})
            </button>
          )}
        </div>

        {/* Chip Filter Cepat Jenis Aktivitas */}
        <div className="flex flex-wrap items-center gap-1.5">
          {LOG_QUICK_CHIPS.map((chip) => {
            const active = actionChip === chip.key && !actionFilter;
            return (
              <button
                key={chip.key || "all"}
                type="button"
                onClick={() => {
                  setActionChip(chip.key);
                  setActionFilter("");
                  setLogPage(1);
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-orange-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => {
                setLogSearch(e.target.value);
                setLogPage(1);
              }}
              placeholder="Cari aktivitas, nama usaha, atau akun..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-orange-400 focus:bg-white"
            />
          </div>

          <select
            value={logActorFilter}
            onChange={(e) => {
              setLogActorFilter(e.target.value);
              setLogPage(1);
            }}
            aria-label="Filter Akun Riwayat"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400"
          >
            <option value="">Semua Pemegang Akun</option>
            {monitor.actors.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setActionChip("");
              setLogPage(1);
            }}
            aria-label="Filter Jenis Aktivitas"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400"
          >
            <option value="">Semua Jenis Aktivitas</option>
            <option value="kbli">Cek KBLI</option>
            <option value="konfirmasi">Konfirmasi Data</option>
            <option value="ekstrim">Data Ekstrim</option>
            <option value="ipas">Permintaan IPAS</option>
            <option value="ipas_result">Upload Hasil IPAS</option>
            <option value="source_sync">Update File Sumber</option>
          </select>
        </div>

        <div className="overflow-x-auto lg:overflow-visible rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
              <tr>
                <th className="px-3 py-2.5 xl:px-4">Waktu</th>
                <th className="px-3 py-2.5 xl:px-4">Pemegang Akun</th>
                <th className="px-3 py-2.5 xl:px-4">Jenis</th>
                <th className="px-3 py-2.5 xl:px-4">Detail Aktivitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedLogGroups.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    Tidak ada aktivitas yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                pagedLogGroups.map((group) => {
                  const log = group.primary;
                  const meta = ACTION_TYPE_META[log.action_type] || {
                    label: log.action_type || "Aktivitas",
                    tone: "slate",
                  };
                  const mine = showAndaBadge && isSameActor(log.actor_name, actorName);
                  const isMulti = group.count > 1;
                  const isOpen = Boolean(expandedLogGroups[group.key]);

                  return (
                    <Fragment key={group.key}>
                      <tr
                        tabIndex={isMulti ? 0 : undefined}
                        onClick={isMulti ? () => toggleLogGroup(group.key) : undefined}
                        onKeyDown={
                          isMulti
                            ? (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  toggleLogGroup(group.key);
                                }
                              }
                            : undefined
                        }
                        aria-expanded={isMulti ? isOpen : undefined}
                        className={`transition ${
                          isMulti ? "cursor-pointer hover:bg-slate-50/80" : "hover:bg-slate-50/80"
                        }`}
                      >
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-slate-500 xl:px-4">
                          <div className="font-medium text-slate-700">{fmtRelativeAge(log.created_at)}</div>
                          <div className="text-[10px] text-slate-400">{fmtWib(log.created_at)}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top xl:px-4">
                          <div className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                            <span>{log.actor_name}</span>
                            {mine && <Badge tone="emerald">Anda</Badge>}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top xl:px-4">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="px-3 py-2.5 align-top text-slate-700 xl:px-4">
                          <div className="flex items-start justify-between gap-2">
                            <span className="min-w-0 break-words">{log.summary}</span>
                            {isMulti && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 font-mono text-[10px] font-bold text-orange-800">
                                x{group.count}
                                {isOpen ? (
                                  <ChevronDown className="h-3 w-3" />
                                ) : (
                                  <ChevronRight className="h-3 w-3" />
                                )}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isMulti && isOpen && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={4} className="px-4 py-2.5">
                            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px]">
                              <div className="font-semibold text-slate-700">
                                Rincian {group.count} kejadian beruntun ({log.actor_name})
                              </div>
                              <div className="divide-y divide-slate-100">
                                {group.items.map((item, idx) => (
                                  <div
                                    key={item.id || `${group.key}-item-${idx}`}
                                    className="flex flex-wrap items-center justify-between gap-2 py-1 text-slate-600"
                                  >
                                    <span className="min-w-0 flex-1 break-words">{item.summary}</span>
                                    <span className="shrink-0 font-mono text-[10px] text-slate-400">
                                      {fmtWib(item.created_at)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
          <TablePagination
            totalItems={groupedLogs.length}
            page={safeLogPage}
            pageSize={logPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            onPageChange={setLogPage}
            onPageSizeChange={setLogPageSize}
            itemLabel="baris aktivitas"
          />
        </div>
      </section>
      )}

      <Modal
        open={Boolean(categoryActorsModal)}
        onClose={() => setCategoryActorsModal(null)}
        title={`Pemegang Akun — Kategori ${categoryActorsModal?.kategori || ""}`}
        subtitle={categoryActorsModal?.label || ""}
        maxWidth="max-w-md"
      >
        {categoryActorsModal && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-600">
              <span>Total dikerjakan di kategori ini</span>
              <span className="font-mono font-bold text-slate-900">
                {fmtRp(categoryActorsModal.reviewed)} / {fmtRp(categoryActorsModal.total)} usaha
              </span>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {categoryActorsModal.actors.map((act) => (
                <div key={act.name} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{act.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {act.last_at ? `${fmtRelativeAge(act.last_at)} · ${fmtWib(act.last_at)}` : "-"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono font-bold text-slate-800">
                      {fmtRp(act.count)} usaha
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryActorsModal(null);
                        handleFilterActorInHistory(act.name);
                      }}
                      className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 font-semibold text-orange-700 hover:bg-orange-100"
                    >
                      Filter
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setCategoryActorsModal(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function MonitorProgressPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
          Memuat Monitor Progress...
        </div>
      }
    >
      <MonitorProgressContent />
    </Suspense>
  );
}
