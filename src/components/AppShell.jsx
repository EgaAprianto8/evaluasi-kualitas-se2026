"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard,
  Tags,
  AlertTriangle,
  FileSearch,
  FileSpreadsheet,
  ShieldCheck,
  Eye,
  Save,
  HelpCircle,
  Upload,
  LogOut,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { CheckpointModal, GuideModal, PreviewModal, UploadFilesModal } from "@/components/AppModals";
import Modal from "@/components/Modal";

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
    openExportPreview,
    setCheckpointOpen,
    setGuideOpen,
    setUploadModalOpen,
    switchSimulationMode,
    logout,
  } = useSession();
  const [modeModalOpen, setModeModalOpen] = useState(false);

  if (pathname === "/login") {
    return children;
  }

  const isSim = summary?.simulation_mode !== false;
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

        <div className="hidden border-t border-slate-100 p-4 text-xs text-slate-500 lg:mt-auto lg:block">
          <div className="font-medium text-slate-700">Pemrosesan Lokal Browser</div>
          <div className="mt-1">
            {isSim ? "Mode Simulasi (hanya di layar)" : "Mode Kerja (tersimpan di browser)"}
          </div>
          <div className="mt-1 text-slate-400">Data Excel tidak diunggah ke server</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  isSim
                    ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                    : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {isSim ? "Mode Simulasi Aktif (Aman)" : "Mode Kerja Nyata"}
              </span>
              {isSim && (
                <span className="hidden text-xs text-slate-500 md:inline">
                  Perubahan sementara hanya di layar dan tidak menulis file Excel
                </span>
              )}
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
                onClick={() => setModeModalOpen(true)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  isSim
                    ? "bg-orange-600 text-white hover:bg-orange-700"
                    : "border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                }`}
              >
                {isSim ? "Aktifkan Mode Kerja" : "Kembali ke Simulasi"}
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

      <Modal
        open={modeModalOpen}
        onClose={() => setModeModalOpen(false)}
        title={isSim ? "Beralih ke Mode Kerja Nyata?" : "Kembali ke Mode Simulasi?"}
        subtitle={
          isSim
            ? "Di Mode Kerja Nyata, progres tersimpan otomatis di browser dan file Excel dapat diunduh."
            : "Di Mode Simulasi, perubahan hanya berjalan sementara di layar."
        }
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs text-slate-600">
          {isSim ? (
            <>
              <p>Pilih apakah percobaan simulasi saat ini ingin dibawa atau dimulai dari awal:</p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await switchSimulationMode(false, false);
                    setModeModalOpen(false);
                  }}
                  className="w-full rounded-xl bg-orange-600 px-4 py-2.5 font-semibold text-white hover:bg-orange-700"
                >
                  Mulai Bersih di Mode Kerja Nyata (Disarankan)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await switchSimulationMode(false, true);
                    setModeModalOpen(false);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  Bawa Hasil Simulasi Sekarang ke Mode Kerja Nyata
                </button>
              </div>
            </>
          ) : (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModeModalOpen(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await switchSimulationMode(true, false);
                  setModeModalOpen(false);
                }}
                className="rounded-lg bg-violet-700 px-4 py-2 font-semibold text-white hover:bg-violet-800"
              >
                Aktifkan Mode Simulasi
              </button>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
