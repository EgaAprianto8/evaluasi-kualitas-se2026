"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Clock,
  FileCheck2,
  FolderKanban,
  Layers,
  RefreshCw,
  Search,
  Tags,
  UserCheck,
  Users,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { buildProgressMonitor } from "@/lib/monitorStats";
import { isSameActor } from "@/lib/syncState";
import { fmtPct, fmtRelativeAge, fmtRp, fmtWib } from "@/lib/formatters";
import Badge from "@/components/Badge";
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

export default function MonitorProgressPage() {
  const { summary, teamActors, actorName, refreshFromNeon } = useSession();

  const [actorFilter, setActorFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [onlyActiveCats, setOnlyActiveCats] = useState(true);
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

  const displayedActors = useMemo(() => {
    if (!actorFilter) return monitor.actors;
    return monitor.actors.filter((a) => isSameActor(a.name, actorFilter));
  }, [monitor.actors, actorFilter]);

  const displayedCategories = useMemo(() => {
    if (!onlyActiveCats && !actorFilter) return monitor.categories;
    return monitor.categories.filter((c) => {
      if (onlyActiveCats && c.reviewed === 0) return false;
      if (actorFilter && !c.actors.some((a) => isSameActor(a.name, actorFilter))) return false;
      return true;
    });
  }, [monitor.categories, onlyActiveCats, actorFilter]);

  const filteredLogs = useMemo(() => {
    const ql = logSearch.trim().toLowerCase();
    return syncLogs.filter((log) => {
      if (actorFilter && !isSameActor(log.actor_name, actorFilter)) return false;
      if (actionFilter && log.action_type !== actionFilter) return false;
      if (ql) {
        const blob = `${log.actor_name || ""} ${log.action_type || ""} ${log.summary || ""}`.toLowerCase();
        if (!blob.includes(ql)) return false;
      }
      return true;
    });
  }, [syncLogs, actorFilter, actionFilter, logSearch]);

  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / Math.max(1, logPageSize)));
  const safeLogPage = Math.min(logPage, totalLogPages);
  const pagedLogs = filteredLogs.slice((safeLogPage - 1) * logPageSize, safeLogPage * logPageSize);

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
            {fmtRp(overview.kbli_reviewed)}{" "}
            <span className="text-sm font-normal text-slate-400">/ {fmtRp(overview.kbli_total)}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Tercapai: <b className="text-orange-700">{fmtPct(overview.kbli_pct / 100)}</b>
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

      {/* Filter Pemegang Akun */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">
          Progress per Pemegang Akun ({displayedActors.length})
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {actorFilter && (
            <button
              type="button"
              onClick={() => {
                setActorFilter("");
                setLogPage(1);
              }}
              className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
            >
              Tampilkan Semua Akun
            </button>
          )}
          <select
            value={actorFilter}
            onChange={(e) => {
              setActorFilter(e.target.value);
              setLogPage(1);
            }}
            aria-label="Filter Pemegang Akun"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-orange-400"
          >
            <option value="">Semua Pemegang Akun ({monitor.actors.length})</option>
            {monitor.actors.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name} — {fmtRp(a.kbli_total)} KBLI
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Kartu Progress Tiap Pemegang Akun */}
      {displayedActors.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400">
          Belum ada pemegang akun atau aktivitas yang tercatat di database.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {displayedActors.map((a) => {
            const activeCat = a.active_category;
            return (
              <div
                key={a.name}
                className={`flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 transition ${
                  a.is_me ? "border-orange-300/90 ring-1 ring-orange-100" : "border-slate-200"
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold ${
                          a.is_me ? "bg-orange-600 text-white" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        <UserCheck className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900">{a.name}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Clock className="h-3 w-3" />
                          {a.last_activity_at
                            ? `Aktif ${fmtRelativeAge(a.last_activity_at)} (${fmtWib(a.last_activity_at)})`
                            : "Belum ada aktivitas tercatat"}
                        </div>
                      </div>
                    </div>

                    {a.active_recently && <Badge tone="blue">Aktif Baru Saja</Badge>}
                  </div>

                  {/* Sedang Mengerjakan Kategori KBLI Apa */}
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <FolderKanban className="h-3.5 w-3.5 text-orange-600" />
                        KBLI yang Sedang Dikerjakan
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
                            <span className="inline-flex items-center rounded-md bg-orange-100 px-2 py-0.5 font-mono text-xs font-bold text-orange-800">
                              Kategori {activeCat.kategori}
                            </span>{" "}
                            <span className="font-medium text-slate-800">{activeCat.label}</span>
                          </div>
                          <span className="text-[11px] text-slate-500">
                            Porsi di kategori ini: <b>{fmtPct(activeCat.pct_by_actor_of_cat / 100)}</b>
                          </span>
                        </div>

                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-orange-500 transition-all"
                            style={{ width: `${Math.max(4, Math.min(100, activeCat.pct_by_actor_of_cat))}%` }}
                          />
                        </div>

                        {a.active_kbli_sample && (
                          <div className="truncate text-[11px] text-slate-500">
                            Usaha terakhir:{" "}
                            <span className="font-medium text-slate-700">{a.active_kbli_sample.nama_usaha}</span> →{" "}
                            <span className="font-mono font-semibold text-slate-800">
                              {a.active_kbli_sample.kategori_final} {a.active_kbli_sample.kbli_final}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-slate-400">
                        Belum ada pemeriksaan KBLI yang tersimpan oleh akun ini.
                      </div>
                    )}
                  </div>

                  {/* Daftar Kategori KBLI yang Dikerjakan */}
                  {a.kbli_categories.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                        Kategori KBLI yang Sudah Dikerjakan ({a.kbli_categories.length} kategori):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {a.kbli_categories.map((cat) => (
                          <span
                            key={cat.kategori}
                            title={`${cat.label} — ${cat.count} usaha dicek oleh ${a.name} (${cat.changed} ubah, ${cat.kept} tetap)`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700"
                          >
                            <span className="font-mono font-bold text-orange-700">Kat. {cat.kategori}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-semibold text-slate-900">{fmtRp(cat.count)}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Angka Ringkas Aktivitas Akun */}
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <div className="text-[11px] text-slate-400">Cek KBLI</div>
                      <div className="font-mono font-bold text-slate-900">{fmtRp(a.kbli_total)}</div>
                      <div className="text-[10px] text-slate-500">
                        Ubah {a.kbli_changed} · Tetap {a.kbli_kept}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <div className="text-[11px] text-slate-400">Konfirmasi</div>
                      <div className="font-mono font-bold text-emerald-700">{fmtRp(a.konfirmasi_total)}</div>
                      <div className="text-[10px] text-slate-500">Ekstrim: {a.konfirmasi_ekstrim}</div>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <div className="text-[11px] text-slate-400">Minta IPAS</div>
                      <div className="font-mono font-bold text-indigo-700">{fmtRp(a.ipas_drafts_count)}</div>
                      <div className="text-[10px] text-slate-500">Antrean baru</div>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <div className="text-[11px] text-slate-400">Upload File</div>
                      <div className="font-mono font-bold text-slate-900">
                        {fmtRp(a.ipas_uploads_count + a.source_uploads_count)}
                      </div>
                      <div className="text-[10px] text-slate-500">Hasil IPAS: {a.ipas_uploads_count}</div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                  <div className="min-w-0 flex-1 truncate">
                    {a.last_log ? (
                      <>
                        Terakhir: <span className="font-medium text-slate-700">{a.last_log.summary}</span>
                      </>
                    ) : (
                      "Belum ada log aktivitas."
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActorFilter(isSameActor(actorFilter, a.name) ? "" : a.name);
                      setLogPage(1);
                    }}
                    className="shrink-0 font-semibold text-orange-700 hover:underline"
                  >
                    {isSameActor(actorFilter, a.name) ? "Tampilkan Semua" : "Filter Aktivitas Akun"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sebaran Progress KBLI per Kategori (A-V) */}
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
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Kategori</th>
                  <th className="px-4 py-2.5 font-medium">Progress Cek</th>
                  <th className="px-4 py-2.5 font-medium">Dikerjakan Oleh</th>
                  <th className="px-4 py-2.5 font-medium">Update Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedCategories.map((cat) => (
                  <tr key={cat.kategori} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-slate-900 px-1.5 font-mono text-[11px] font-bold text-white">
                          {cat.kategori}
                        </span>
                        <span className="font-medium text-slate-800">{cat.label}</span>
                      </div>
                    </td>
                    <td className="min-w-[180px] px-4 py-3 align-top">
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-slate-900">
                          {fmtRp(cat.reviewed)} / {fmtRp(cat.total)}
                        </span>
                        <span className="text-slate-500">{fmtPct(cat.pct / 100)}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${cat.reviewed > 0 ? Math.max(3, cat.pct) : 0}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {cat.actors.length === 0 ? (
                        <span className="text-slate-400">Belum ada yang mengerjakan</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cat.actors.slice(0, 2).map((act) => (
                            <button
                              key={act.name}
                              type="button"
                              onClick={() => {
                                setActorFilter(isSameActor(actorFilter, act.name) ? "" : act.name);
                                setLogPage(1);
                              }}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                act.is_me
                                  ? "border-orange-200 bg-orange-50 text-orange-800"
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
                    <td className="whitespace-nowrap px-4 py-3 align-top text-slate-500">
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

      {/* Riwayat Aktivitas Tiap Pemegang Akun */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Riwayat Aktivitas Tim ({filteredLogs.length})
            </h2>
            <p className="text-xs text-slate-500">
              Rekam jejak pemeriksaan KBLI, draft konfirmasi, permintaan IPAS, hingga pembaruan file sumber.
            </p>
          </div>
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
            value={actorFilter}
            onChange={(e) => {
              setActorFilter(e.target.value);
              setLogPage(1);
            }}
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
              setLogPage(1);
            }}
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

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Waktu</th>
                <th className="px-4 py-2.5 font-medium">Pemegang Akun</th>
                <th className="px-4 py-2.5 font-medium">Jenis</th>
                <th className="px-4 py-2.5 font-medium">Detail Aktivitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    Tidak ada aktivitas yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                pagedLogs.map((log) => {
                  const meta = ACTION_TYPE_META[log.action_type] || {
                    label: log.action_type || "Aktivitas",
                    tone: "slate",
                  };
                  const mine = isSameActor(log.actor_name, actorName);
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-4 py-2.5 align-top text-slate-500">
                        <div className="font-medium text-slate-700">{fmtRelativeAge(log.created_at)}</div>
                        <div className="text-[10px] text-slate-400">{fmtWib(log.created_at)}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 align-top">
                        <div className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                          <span>{log.actor_name}</span>
                          {mine && <Badge tone="emerald">Anda</Badge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 align-top">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                      <td className="px-4 py-2.5 align-top text-slate-700">{log.summary}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          <TablePagination
            totalItems={filteredLogs.length}
            page={safeLogPage}
            pageSize={logPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            onPageChange={setLogPage}
            onPageSizeChange={setLogPageSize}
            itemLabel="aktivitas"
          />
        </div>
      </section>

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
                        setActorFilter(act.name);
                        setLogPage(1);
                        setCategoryActorsModal(null);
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
