"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Download, CheckCircle2, AlertCircle, Trash2, Upload, Eye, Lock, ChevronDown, ChevronUp, ExternalLink, History, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { SE2026_PORTAL_LINKS, SE2026_SOURCE_URL } from "@/lib/engines/constants";
import { getMasterKbliItem } from "@/lib/engines/kbliMaster";
import { isOwnedByOtherActor } from "@/lib/syncState";
import { fmtDraftNilai, fmtWib } from "@/lib/formatters";
import Badge from "@/components/Badge";
import ExportHistoryTab from "@/components/ExportHistoryTab";
import { ActionCardSkeleton, PanelSkeleton } from "@/components/LoadingSkeleton";
import Modal from "@/components/Modal";
import TablePagination from "@/components/TablePagination";

const SOURCE_LABEL = {
  kbli: "Menu Cek KBLI",
  ekstrim: "Data Ekstrim (Per Usaha)",
  ntb: "Tabulasi NTB",
  manual: "Input Manual",
};

function KbliInfoBox({ info, tone = "slate" }) {
  const [expanded, setExpanded] = useState(false);
  if (!info) return null;
  const isEmerald = tone === "emerald";
  const boxCls = isEmerald
    ? "border-emerald-200/80 bg-white/85 text-emerald-950"
    : "border-slate-200/80 bg-slate-50 text-slate-700";
  const titleCls = isEmerald ? "text-emerald-900" : "text-slate-900";
  const btnCls = isEmerald
    ? "text-emerald-700 hover:text-emerald-900"
    : "text-slate-600 hover:text-slate-900";
  const descCls = isEmerald ? "text-emerald-900/80" : "text-slate-600";

  return (
    <div className={`mt-2 space-y-1.5 rounded-lg border p-2.5 text-[11px] ${boxCls}`}>
      <div className={`font-semibold leading-snug ${titleCls}`}>
        Kat. {info.kategori} — {info.judul}
      </div>
      {info.deskripsi && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`inline-flex items-center gap-1 text-[11px] font-medium underline-offset-2 hover:underline ${btnCls}`}
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Sembunyikan penjelasan KBLI
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Lihat penjelasan KBLI
              </>
            )}
          </button>
          {expanded && (
            <p className={`mt-1.5 max-h-40 overflow-y-auto border-t border-current/10 pt-1.5 leading-relaxed ${descCls}`}>
              {info.deskripsi}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function ExportPage() {
  const { summary, loading, deleteKonfirmasiDraft, triggerExport, loadSingleSlotFile } = useSession();
  const [activeTab, setActiveTab] = useState("export");
  const [selectedSheet, setSelectedSheet] = useState("");
  const [showExisting, setShowExisting] = useState(false);
  const [detailDraft, setDetailDraft] = useState(null);
  const [draftPage, setDraftPage] = useState(1);
  const [draftPageSize, setDraftPageSize] = useState(25);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "history") {
      setActiveTab("history");
    }
  }, []);

  const exportBatches = summary?.datasets?.exportBatches || [];
  const pendingBatchCount = exportBatches.filter((b) => b.status === "MENUNGGU_DISETOR").length;

  const sheets = summary?.constants?.pjk_sheets || [];
  const allDrafts = (summary?.datasets?.konfirmasiDrafts || []).filter((d) => !d?.settled_in_excel);
  const existingBySheet = summary?.datasets?.konfirmasiExistingBySheet || {};

  const drafts = allDrafts.filter(
    (d) => !selectedSheet || (d.validation?.target_sheet || d.target_sheet) === selectedSheet
  );
  const totalDraftPages = Math.max(1, Math.ceil(drafts.length / Math.max(1, draftPageSize)));
  const safeDraftPage = Math.min(draftPage, totalDraftPages);
  const pagedDrafts = drafts.slice((safeDraftPage - 1) * draftPageSize, safeDraftPage * draftPageSize);
  const existing3206 = Object.entries(existingBySheet).flatMap(([sheet, rows]) =>
    (rows || []).filter((r) => r.is_3206).map((r) => ({ ...r, sheet }))
  );
  const hasKonfTemplate = Boolean(summary?.inputs?.konfirmasi?.exists);

  const handleDelete = async (id) => {
    const res = await deleteKonfirmasiDraft(id);
    if (!res?.deleted) return;
    if (detailDraft?.id === id) setDetailDraft(null);
    toast.success(
      res.canceled_kbli
        ? "Draft dihapus & status cek KBLI dikembalikan ke antrean Belum Dicek."
        : "Baris draft dihapus."
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Hasil &amp; Export File</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Kumpulan perbaikan siap diunduh menjadi file Excel resmi sesuai template Provinsi.
          </p>
        </div>
        <a
          href={SE2026_SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
        >
          Portal Utama SE2026
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {/* Tab Halaman: Export File vs Riwayat Unduh & Status Setor */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setActiveTab("export")}
          className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
            activeTab === "export"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/20"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className={`h-4 w-4 ${activeTab === "export" ? "text-orange-600" : "text-slate-400"}`} />
            <div>
              <div className="text-xs font-bold text-slate-900">Export File &amp; Draft Konfirmasi</div>
              <div className="text-[11px] text-slate-500">Unduh file cek/setor &amp; periksa antrean usulan</div>
            </div>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
            {allDrafts.length} draft
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("history")}
          className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
            activeTab === "history"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/20"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <History className={`h-4 w-4 ${activeTab === "history" ? "text-orange-600" : "text-slate-400"}`} />
            <div>
              <div className="text-xs font-bold text-slate-900">Riwayat Unduh &amp; Status Setor</div>
              <div className="text-[11px] text-slate-500">Lacak batch setor, konfirmasi, atau batalkan</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {pendingBatchCount > 0 && (
              <Badge tone="amber">{pendingBatchCount} menunggu</Badge>
            )}
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
              {exportBatches.length} batch
            </span>
          </div>
        </button>
      </div>

      {activeTab === "history" ? (
        <ExportHistoryTab />
      ) : (
        <>

      {!loading && !hasKonfTemplate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50/70 p-4 text-xs">
          <div className="text-slate-700">
            <span className="font-semibold text-slate-900">Template Konfirmasi Data belum dimuat.</span>{" "}
            Unduh dari portal menu{" "}
            <a
              href={SE2026_PORTAL_LINKS.konfirmasi}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-orange-700 underline-offset-2 hover:underline"
            >
              06.Usulan Perbaikan
            </a>{" "}
            lalu unggah di sini agar hasil verifikasi siap diekspor.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
              <Upload className="h-3.5 w-3.5" /> Upload Konfirmasi Data (.xlsx)
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) loadSingleSlotFile("konfirmasi", f);
                }}
              />
            </label>
            <Link
              href="/data?tab=file"
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-3 py-2 font-semibold text-amber-900 hover:bg-amber-50"
            >
              Data &amp; File <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <ActionCardSkeleton />
          <ActionCardSkeleton />
          <ActionCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div>
              <div className="text-sm font-semibold text-slate-900">1. File Konfirmasi Data</div>
              <p className="mt-1 text-xs text-slate-500">
                {allDrafts.length} baris baru otomatis dipisahkan per sheet sektor.
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => triggerExport("konfirmasi")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Konfirmasi Data (.xlsx)
              </button>
              <a
                href={SE2026_PORTAL_LINKS.konfirmasi}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
              >
                Buka 06.Usulan Perbaikan (Portal)
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">2. File KBLI Terverifikasi</div>
            <p className="mt-1 text-xs text-slate-500">
              {(() => {
                const reviewed = summary?.kbli?.reviewed_in_session || 0;
                const pendingExport = summary?.kbli?.pending_export_count ?? reviewed;
                const settledCount = Math.max(0, reviewed - pendingExport);
                const total = summary?.kbli?.total || 0;
                const pct = total > 0 ? ((reviewed / total) * 100).toFixed(1).replace(".", ",") : "0,0";
                if (settledCount > 0) {
                  return `${pendingExport.toLocaleString("id-ID")} baris belum masuk Excel (${reviewed.toLocaleString("id-ID")} oleh akun tim · ${settledCount.toLocaleString("id-ID")} sudah di Excel). Berisi 2 sheet: Sheet1 (posisi asli) + Sudah Diperiksa.`;
                }
                return `${reviewed} dari ${total} usaha (${pct}%) diperiksa. Berisi 2 sheet: Sheet1 (semua data posisi asli) + Sudah Diperiksa.`;
              })()}
            </p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => triggerExport("kbli")}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50/70 px-3.5 py-2.5 text-xs font-semibold text-orange-800 hover:bg-orange-100"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh KBLI Terverifikasi (.xlsx)
            </button>
            <a
              href={SE2026_PORTAL_LINKS.kbli}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
            >
              Buka 02. KBLI (Portal)
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">3. File Permintaan IPAS</div>
            <p className="mt-1 text-xs text-slate-500">
              {summary?.ipas?.drafts_count || 0} permintaan penarikan data baru untuk Tim IT Provinsi.
            </p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => triggerExport("ipas")}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50/70 px-3.5 py-2.5 text-xs font-semibold text-orange-800 hover:bg-orange-100"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh Permintaan IPAS (.xlsx)
            </button>
            <a
              href={SE2026_PORTAL_LINKS.ipas}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
            >
              Buka 07. Permintaan IPAS (Portal)
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
        </div>
      )}

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Draft Masuk Konfirmasi Data ({drafts.length} baris)
            </h2>
            <p className="text-xs text-slate-500">
              Klik <b>Detail</b> pada baris mana pun untuk melihat identitas usaha, nilai sebelum vs sesudah perbaikan, dan keterangan yang akan ditulis ke Excel.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedSheet("");
                setDraftPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                selectedSheet === "" ? "bg-orange-600 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              Semua ({allDrafts.length})
            </button>
            {sheets.map((sh) => {
              const count = allDrafts.filter(
                (d) => (d.validation?.target_sheet || d.target_sheet) === sh
              ).length;
              if (count === 0) return null;
              return (
                <button
                  key={sh}
                  type="button"
                  onClick={() => {
                    setSelectedSheet(sh);
                    setDraftPage(1);
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    selectedSheet === sh
                      ? "bg-orange-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {sh} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {loading && drafts.length === 0 ? (
          <PanelSkeleton rows={4} />
        ) : drafts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            Belum ada draft baru. Perubahan dari menu Cek KBLI maupun Per Usaha (Ekstrim &amp; IPAS) otomatis masuk ke sini.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Sheet Sektor</th>
                  <th className="px-4 py-2.5 font-medium">Usaha &amp; Rincian Kuesioner</th>
                  <th className="px-4 py-2.5 font-medium">Nilai Usulan Baru (Keterangan)</th>
                  <th className="px-4 py-2.5 font-medium">Validasi</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedDrafts.map((d) => {
                  const val = d.validation || {};
                  const hasAsal = d.nilai_asal !== null && d.nilai_asal !== undefined && d.nilai_asal !== "";
                  const isKbliVar = /kbli|r13g|r9g/i.test(String(d.variabel || ""));
                  const usulanKbliInfo = isKbliVar && d.nilai_usulan ? getMasterKbliItem(d.nilai_usulan) : null;
                  const asalKbliInfo = isKbliVar && hasAsal ? getMasterKbliItem(d.nilai_asal) : null;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 align-top text-slate-700">
                        <div className="font-medium">{val.target_sheet || d.target_sheet || "-"}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{d.ub_umkm || "UMKM"}</div>
                      </td>
                      <td className="max-w-xs px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900">{d.nama_usaha || "(Tanpa nama usaha)"}</div>
                        <div className="mt-0.5 text-slate-600">{d.variabel}</div>
                        <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-slate-400">
                          <span>{SOURCE_LABEL[d.source] || d.source || "-"}</span>
                          {d.updated_by_name && <span>· Oleh: {d.updated_by_name}</span>}
                        </div>
                      </td>
                      <td className="max-w-sm px-4 py-3 align-top">
                        <div className="font-mono font-bold text-slate-900">
                          {fmtDraftNilai(d.variabel, d.nilai_usulan)}
                        </div>
                        {usulanKbliInfo && (
                          <div className="mt-0.5 text-[11px] font-medium text-emerald-700">
                            {usulanKbliInfo.judul}
                          </div>
                        )}
                        {hasAsal && (
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            Nilai awal: <span className="font-mono">{fmtDraftNilai(d.variabel, d.nilai_asal)}</span>
                            {asalKbliInfo ? ` — ${asalKbliInfo.judul}` : ""}
                          </div>
                        )}
                        {d.deskripsi && (
                          <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500" title={d.deskripsi}>
                            {d.deskripsi}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {val.valid ? (
                          <Badge tone="emerald">
                            <CheckCircle2 className="h-3 w-3" /> Valid
                          </Badge>
                        ) : (
                          <Badge tone="rose">
                            <AlertCircle className="h-3 w-3" /> Perlu Cek
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailDraft(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                            title="Lihat Detail Draft Konfirmasi"
                          >
                            <Eye className="h-3.5 w-3.5" /> Detail
                          </button>
                          {isOwnedByOtherActor(d.updated_by_name, summary?.actor_name) ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-500"
                              title={`Milik ${d.updated_by_name} — tidak dapat dihapus oleh akun lain`}
                            >
                              <Lock className="h-3 w-3" />
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDelete(d.id)}
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                              title="Hapus draft saya"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <TablePagination
              totalItems={drafts.length}
              page={safeDraftPage}
              pageSize={draftPageSize}
              pageSizeOptions={[25, 50, 100, 200]}
              onPageChange={setDraftPage}
              onPageSizeChange={setDraftPageSize}
              itemLabel="baris"
            />
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowExisting((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-4 text-left"
        >
          <span className="text-sm font-semibold text-slate-900">
            Data Wilayah yang Sudah Terisi di Template Excel ({existing3206.length} baris)
          </span>
          <span className="text-xs font-medium text-slate-600">{showExisting ? "Tutup" : "Lihat"}</span>
        </button>

        {showExisting && (
          <div className="border-t border-slate-100 p-5">
            {existing3206.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada isian sebelumnya pada template.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Sheet</th>
                      <th className="px-4 py-2.5 font-medium">Nama Usaha</th>
                      <th className="px-4 py-2.5 font-medium">Rincian</th>
                      <th className="px-4 py-2.5 font-medium">Nilai Usulan</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {existing3206.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5 text-slate-600">{row.sheet}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{row.nama_usaha}</td>
                        <td className="px-4 py-2.5 text-slate-600">{row.variabel}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-800">
                          {fmtDraftNilai(row.variabel, row.nilai_usulan)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{row.tindak_lanjut || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
        </>
      )}

      <Modal
        open={Boolean(detailDraft)}
        onClose={() => setDetailDraft(null)}
        title={`Detail Draft Konfirmasi Data — ${detailDraft?.nama_usaha || ""}`}
        subtitle={`Sheet Sektor: ${detailDraft?.validation?.target_sheet || detailDraft?.target_sheet || "-"} · Sumber: ${SOURCE_LABEL[detailDraft?.source] || detailDraft?.source || "-"}`}
        maxWidth="max-w-2xl"
      >
        {detailDraft && (() => {
          const isKbliVar = /kbli|r13g|r9g/i.test(String(detailDraft.variabel || ""));
          const draftKbliInfo = detailDraft.kbli ? getMasterKbliItem(detailDraft.kbli) : null;
          const origKbliInfo = isKbliVar && detailDraft.nilai_asal ? getMasterKbliItem(detailDraft.nilai_asal) : null;
          const newKbliInfo = isKbliVar && detailDraft.nilai_usulan ? getMasterKbliItem(detailDraft.nilai_usulan) : null;
          return (
          <div className="space-y-4 text-xs text-slate-700">
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <div className="text-[11px] text-slate-400">Nama Usaha</div>
                <div className="mt-0.5 font-semibold text-slate-900">{detailDraft.nama_usaha || "-"}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">ID Assignment &amp; Index 1</div>
                <div className="mt-0.5 font-mono text-slate-800">
                  {detailDraft.id_assignment || "-"} {detailDraft.index_1 ? `(Idx: ${detailDraft.index_1})` : ""}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Skala / Kategori &amp; KBLI</div>
                <div className="mt-0.5 font-medium text-slate-800">
                  {detailDraft.ub_umkm || "UMKM"} · Kategori {detailDraft.kategori || "-"} · KBLI{" "}
                  <span className="font-mono">{detailDraft.kbli || "-"}</span>
                </div>
                {draftKbliInfo?.judul && (
                  <div className="mt-0.5 text-[11px] text-slate-600">{draftKbliInfo.judul}</div>
                )}
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Sheet Sektor Tujuan (PJK)</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {detailDraft.validation?.target_sheet || detailDraft.target_sheet || "-"}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] text-slate-400">Rincian / Variabel Kuesioner (Kolom L Excel)</div>
                <div className="mt-0.5 font-medium text-slate-900">{detailDraft.variabel || "-"}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-400">Nilai Awal (Sebelum Perbaikan)</div>
                <div className="mt-1 font-mono text-sm font-bold text-slate-700">
                  {fmtDraftNilai(detailDraft.variabel, detailDraft.nilai_asal)}
                </div>
                {detailDraft.nilai_asal !== null && detailDraft.nilai_asal !== undefined && detailDraft.nilai_asal !== "" && (
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    Nilai mentah: {String(detailDraft.nilai_asal)}
                  </div>
                )}
                <KbliInfoBox key={`${detailDraft.id}_orig`} info={origKbliInfo} tone="slate" />
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <div className="text-[11px] font-medium text-emerald-700">Nilai Usulan Baru (Kolom N Excel)</div>
                <div className="mt-1 font-mono text-sm font-bold text-emerald-800">
                  {fmtDraftNilai(detailDraft.variabel, detailDraft.nilai_usulan)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-emerald-700">
                  Nilai mentah tertulis: {String(detailDraft.nilai_usulan ?? "")}
                </div>
                <KbliInfoBox key={`${detailDraft.id}_new`} info={newKbliInfo} tone="emerald" />
              </div>
            </div>

            {isKbliVar && (origKbliInfo || newKbliInfo) && (
              <div className="text-[11px] text-slate-400">
                Rincian judul dan cakupan KBLI di atas hanya ditampilkan di web sebagai panduan; isi file Excel tetap hanya menulis kode KBLI pada Kolom N.
              </div>
            )}

            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
              <div>
                <div className="text-[11px] font-medium text-slate-400">Deskripsi Usulan (Kolom M Excel)</div>
                <div className="mt-0.5 font-medium text-slate-900">{detailDraft.deskripsi || "-"}</div>
              </div>
              {detailDraft.keterangan && detailDraft.keterangan !== detailDraft.deskripsi && (
                <div>
                  <div className="text-[11px] font-medium text-slate-400">Keterangan Tambahan</div>
                  <div className="mt-0.5 text-slate-700">{detailDraft.keterangan}</div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <span>Status Tindak Lanjut: <b>{detailDraft.tindak_lanjut || "Belum"}</b></span>
                <span>
                  Dicatat oleh <b>{detailDraft.updated_by_name || "Tim 3206"}</b>
                  {detailDraft.updated_at ? ` (${fmtWib(detailDraft.updated_at)})` : ""}
                </span>
              </div>
            </div>

            {(detailDraft.validation?.errors?.length > 0 || detailDraft.validation?.warnings?.length > 0) && (
              <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-amber-900">
                <div className="font-semibold">Catatan Validator Template Konfirmasi Data:</div>
                {detailDraft.validation.errors?.map((e, i) => (
                  <div key={`e_${i}`} className="text-rose-700">• Error: {e}</div>
                ))}
                {detailDraft.validation.warnings?.map((w, i) => (
                  <div key={`w_${i}`}>• Peringatan: {w}</div>
                ))}
              </div>
            )}

            <div className="flex justify-between pt-2">
              {isOwnedByOtherActor(detailDraft.updated_by_name, summary?.actor_name) ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-600">
                  <Lock className="h-3.5 w-3.5" /> Milik {detailDraft.updated_by_name}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleDelete(detailDraft.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 font-medium text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus Draft Ini
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailDraft(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>
          );
        })()}
      </Modal>
    </div>
  );
}
