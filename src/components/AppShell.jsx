"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Tags,
  AlertTriangle,
  FileSearch,
  FileSpreadsheet,
  Eye,
  Save,
  HelpCircle,
  Upload,
  LogOut,
  Database,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { CheckpointModal, GuideModal, PreviewModal, UploadFilesModal } from "@/components/AppModals";
import { fmtWib } from "@/lib/formatters";

const NAV_ITEMS = [
  { href: "/", label: "Beranda", icon: LayoutDashboard },
  { href: "/kbli", label: "Cek KBLI", icon: Tags, countKey: "kbli" },
  { href: "/ntb", label: "Minus & Ekstrim", icon: AlertTriangle, countKey: "ntb" },
  { href: "/ipas", label: "Permintaan Data", icon: FileSearch, countKey: "ipas" },
  { href: "/export", label: "Hasil & Export", icon: FileSpreadsheet, countKey: "export" },
];

export default function AppShell({ children }) {
  const pathname = usePathname();
  const {
    summary,
    actorName,
    updateActorName,
    refreshFromNeon,
    openExportPreview,
    setCheckpointOpen,
    setGuideOpen,
    setUploadModalOpen,
    logout,
  } = useSession();

  if (pathname === "/login") {
    return children;
  }

  const db = summary?.db_status || {};
  const lastWork = db.lastDecisionSync;
  const lastSrc = db.lastSourceSync;
  const kbliReviewed = summary?.kbli?.reviewed_in_session || 0;
  const kbliTotal = summary?.kbli?.total || 0;
  const ntbCount = summary?.ntb?.ntb_minus_count || 0;
  const ipasCount = summary?.ipas?.drafts_count || 0;
  const konfCount = summary?.konfirmasi?.drafts_count || 0;
  const inputEntries = Object.values(summary?.inputs || {});
  const loadedInputs = inputEntries.filter((x) => x.exists).length;
  const totalInputs = inputEntries.length || 6;

  const badgeText = (key) => {
    if (!summary) return null;
    if (key === "kbli") return `${kbliReviewed}/${kbliTotal}`;
    if (key === "ntb") return `${ntbCount}`;
    if (key === "ipas") return ipasCount > 0 ? `${ipasCount}` : null;
    if (key === "export") return konfCount > 0 ? `${konfCount}` : null;
    return null;
  };

  return (
    <div className="min-h-screen flex flex-col lg:block">
      <aside className="border-b border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-64 lg:flex-col lg:border-b-0 lg:border-r">
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-100 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-xs font-bold text-white shadow-sm">
            SE26
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight text-slate-900">Kualitas Data SE2026</div>
            <div className="text-xs text-slate-500">Sensus Ekonomi 2026</div>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
            const Icon = item.icon;
            const b = badgeText(item.countKey);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-orange-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-orange-50/70 hover:text-orange-900"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </span>
                {b && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {b}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="hidden space-y-2 border-t border-slate-100 p-4 text-xs text-slate-500 lg:mt-auto lg:block">
          <div className="flex items-center justify-between gap-1 font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Database className={`h-3.5 w-3.5 ${db.connected ? "text-emerald-600" : "text-slate-400"}`} />
              {db.connected ? "Database Neon Aktif" : "Database Offline"}
            </span>
          </div>
          <div>Simpan otomatis ke Database Neon tim</div>
          {lastWork ? (
            <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] text-slate-600">
              <div className="font-semibold text-slate-700">Update Kerja Terakhir</div>
              <div className="mt-0.5">{fmtWib(lastWork.updated_at)}</div>
              <div className="text-slate-500">Oleh: {lastWork.actor_name}</div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-400">
              {lastSrc
                ? `File portal: ${fmtWib(lastSrc.synced_at)}`
                : "Belum ada pembaruan database"}
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  db.connected
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                {db.syncing
                  ? "Menyinkronkan Neon..."
                  : db.connected
                    ? "Tersinkron Neon"
                    : "Neon Terputus"}
              </span>

              <label
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs text-slate-600 focus-within:border-orange-400 focus-within:bg-white"
                title="Isi nama pemegang akun saat ini (tersimpan lokal browser, bebas tanpa syarat)"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">Pemegang Akun:</span>
                <input
                  type="text"
                  value={actorName}
                  onChange={(e) => updateActorName(e.target.value)}
                  placeholder="Isi nama Anda..."
                  aria-label="Nama pemegang akun"
                  className="w-28 bg-transparent text-xs font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 sm:w-32"
                />
              </label>

              <button
                type="button"
                onClick={() => refreshFromNeon()}
                disabled={db.syncing}
                title="Ambil progres terbaru tim dan file sumber dari Database Neon"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${db.syncing ? "animate-spin text-orange-600" : "text-slate-500"}`} />
                <span className="hidden md:inline">{db.syncing ? "Menyinkronkan..." : "Sinkronkan DB"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  loadedInputs < totalInputs
                    ? "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload File ({loadedInputs}/{totalInputs})
              </button>
              <button
                type="button"
                onClick={openExportPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" /> Preview Hasil
              </button>
              <button
                type="button"
                onClick={() => setCheckpointOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Save className="h-3.5 w-3.5" /> Checkpoint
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

        <main className="mx-auto w-full max-w-6xl flex-1 p-5">{children}</main>
      </div>

      <PreviewModal />
      <CheckpointModal />
      <GuideModal />
      <UploadFilesModal />
    </div>
  );
}
