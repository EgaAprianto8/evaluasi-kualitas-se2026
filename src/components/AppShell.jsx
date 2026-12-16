"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Tags,
  AlertTriangle,
  FileSearch,
  FileSpreadsheet,
  Activity,
  FolderArchive,
  Eye,
  HelpCircle,
  LogOut,
  Database,
  RefreshCw,
  UserCheck,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { ActorSelectModal, GuideModal, PreviewModal, SourceConfirmModal } from "@/components/AppModals";
import ExportWorkflowModal from "@/components/ExportWorkflowModal";
import { INPUT_UPLOAD_GUIDE } from "@/lib/engines/constants";
import { getFileFreshness } from "@/lib/formatters";

const NAV_ITEMS = [
  { href: "/", label: "Beranda", icon: LayoutDashboard },
  { href: "/kbli", label: "Cek KBLI", icon: Tags, countKey: "kbli" },
  { href: "/ntb", label: "Minus & Ekstrim", icon: AlertTriangle, countKey: "ntb" },
  { href: "/ipas", label: "Permintaan Data", icon: FileSearch, countKey: "ipas" },
  { href: "/export", label: "Hasil & Export", icon: FileSpreadsheet, countKey: "export" },
  { href: "/monitor", label: "Monitor Progress", icon: Activity, countKey: "monitor" },
  { href: "/data", label: "Data & File", icon: FolderArchive, countKey: "data" },
];

export default function AppShell({ children }) {
  const pathname = usePathname();
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const {
    summary,
    loading,
    actorName,
    setActorModalOpen,
    refreshFromNeon,
    openExportPreview,
    setGuideOpen,
    logout,
  } = useSession();

  if (pathname === "/login") {
    return children;
  }

  const db = summary?.db_status || {};
  const kbliReviewed = summary?.kbli?.reviewed_in_session || 0;
  const kbliTotal = summary?.kbli?.total || 0;
  const ntbCount = summary?.ntb?.ntb_minus_count || 0;
  const ipasCount = summary?.ipas?.drafts_count || 0;
  const konfCount = summary?.konfirmasi?.drafts_count || 0;
  const actorCount = summary?.team_actors?.length || 0;
  const inputsMap = summary?.inputs || {};
  const sourceStatusMap = db.sourceSyncStatus || {};
  const staleFilesCount = loading
    ? 0
    : INPUT_UPLOAD_GUIDE.filter((guide) => {
        const info = inputsMap[guide.key] || {};
        const st = sourceStatusMap[guide.key] || {};
        return getFileFreshness(info.syncedAt || st.synced_at || null).needsAttention;
      }).length;

  const badgeText = (key) => {
    if (!summary || loading) return null;
    if (key === "kbli") return `${kbliReviewed}/${kbliTotal}`;
    if (key === "ntb") return `${ntbCount}`;
    if (key === "ipas") return ipasCount > 0 ? `${ipasCount}` : null;
    if (key === "export") return konfCount > 0 ? `${konfCount}` : null;
    if (key === "monitor") return actorCount > 0 ? `${actorCount}` : null;
    if (key === "data") return staleFilesCount > 0 ? `${staleFilesCount}` : null;
    return null;
  };

  const sidebarDbLabel =
    loading || db.syncing
      ? "Menghubungkan Database..."
      : db.connected
        ? "Database Tim Aktif"
        : "Koneksi DB Terputus";

  const needsActorSelection = !loading && db.connected && !actorName;

  return (
    <div className="min-h-screen">
      <div>
      {/* Backdrop overlay when vertical sidebar drawer is opened on narrow screens */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px] lg:hidden"
        />
      )}

      <aside
        aria-label="Navigasi Utama"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white shadow-lg transition-transform duration-200 ease-out lg:z-40 lg:shadow-none ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        } ${desktopSidebarOpen ? "lg:translate-x-0" : "lg:-translate-x-full"}`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold leading-tight text-slate-900">
              Kualitas Data SE2026
            </div>
            <div className="truncate text-xs text-slate-500">Sensus Ekonomi 2026</div>
          </div>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Tutup Sidebar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setDesktopSidebarOpen(false)}
            title="Sembunyikan Sidebar"
            aria-label="Sembunyikan Sidebar"
            className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:inline-flex"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
            const Icon = item.icon;
            const b = badgeText(item.countKey);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileSidebarOpen(false)}
                className={`flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-orange-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-orange-50/70 hover:text-orange-900"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {b && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      active
                        ? "bg-white/20 text-white"
                        : item.countKey === "data"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {b}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto space-y-2 border-t border-slate-100 p-4 text-xs text-slate-500">
          <div className="flex items-center justify-between gap-1 font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Database
                className={`h-3.5 w-3.5 ${
                  loading || db.syncing
                    ? "text-amber-500"
                    : db.connected
                      ? "text-emerald-600"
                      : "text-rose-500"
                }`}
              />
              {sidebarDbLabel}
            </span>
          </div>
          {!loading && !db.syncing && !db.connected ? (
            <div className="space-y-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-700">
              <div>{db.syncError || "Server aplikasi lokal belum berjalan atau gagal menjangkau database."}</div>
              <button
                type="button"
                onClick={() => refreshFromNeon()}
                className="font-semibold underline hover:text-rose-900"
              >
                Coba sambungkan ulang
              </button>
            </div>
          ) : (
            <Link
              href="/monitor?tab=riwayat"
              onClick={() => setMobileSidebarOpen(false)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-orange-700"
            >
              <span>Lihat Log Tim &amp; Riwayat &rarr;</span>
            </Link>
          )}
        </div>
      </aside>

      <div
        className={`flex min-w-0 flex-1 flex-col transition-[padding] duration-200 ease-out ${
          desktopSidebarOpen ? "lg:pl-64" : "lg:pl-0"
        }`}
      >
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen((v) => !v)}
                aria-label={mobileSidebarOpen ? "Sembunyikan Sidebar" : "Tampilkan Sidebar"}
                title={mobileSidebarOpen ? "Sembunyikan Sidebar" : "Tampilkan Sidebar"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 lg:hidden"
              >
                {mobileSidebarOpen ? (
                  <PanelLeftClose className="h-4 w-4 text-slate-600" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4 text-slate-600" />
                )}
                <span>Menu</span>
              </button>

              <button
                type="button"
                onClick={() => setDesktopSidebarOpen((v) => !v)}
                aria-label={desktopSidebarOpen ? "Sembunyikan Sidebar" : "Tampilkan Sidebar"}
                title={desktopSidebarOpen ? "Sembunyikan Sidebar" : "Tampilkan Sidebar"}
                className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 lg:inline-flex"
              >
                {desktopSidebarOpen ? (
                  <PanelLeftClose className="h-4 w-4 text-slate-600" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4 text-orange-600" />
                )}
                <span>{desktopSidebarOpen ? "Tutup Sidebar" : "Tampilkan Sidebar"}</span>
              </button>

              <button
                type="button"
                onClick={() => setActorModalOpen(true)}
                title="Pilih atau tambahkan pemegang akun yang sedang bekerja"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition ${
                  actorName
                    ? "border-slate-200 bg-slate-50/90 text-slate-700 hover:bg-slate-100"
                    : "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100"
                }`}
              >
                <UserCheck className={`h-3.5 w-3.5 shrink-0 ${actorName ? "text-orange-600" : "text-orange-700"}`} />
                <span className="text-[11px] font-medium text-slate-500">Pemegang Akun:</span>
                <span className="font-semibold text-slate-900">
                  {actorName || "Pilih / Tambah Nama"}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => refreshFromNeon()}
                disabled={db.syncing}
                title="Ambil progres terbaru tim dan file sumber dari database"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${db.syncing ? "animate-spin text-orange-600" : "text-slate-500"}`} />
                <span className="hidden sm:inline">{db.syncing ? "Menyinkronkan..." : "Segarkan Data"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openExportPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" /> Preview Hasil
              </button>
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <HelpCircle className="h-3.5 w-3.5" /> Panduan
              </button>
              <button
                type="button"
                onClick={logout}
                title="Keluar"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" /> Keluar
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-5">
          {needsActorSelection && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-900">
              <span>
                Mode lihat saja: pilih atau tambahkan nama pemegang akun sebelum menyimpan perubahan.
              </span>
              <button
                type="button"
                onClick={() => setActorModalOpen(true)}
                className="shrink-0 rounded-lg bg-orange-600 px-3 py-1 font-semibold text-white transition hover:bg-orange-700"
              >
                Pilih / Tambah Nama
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
      </div>

      <ActorSelectModal />
      <PreviewModal />
      <GuideModal />
      <ExportWorkflowModal />
      <SourceConfirmModal />
    </div>
  );
}
