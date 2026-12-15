"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Download, Edit3, ExternalLink, Info, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { IPAS_ONEDRIVE_URL } from "@/lib/engines/constants";
import { isOwnedByOtherActor } from "@/lib/syncState";
import Badge from "@/components/Badge";
import IpasRequestModal from "@/components/IpasRequestModal";
import { PanelSkeleton } from "@/components/LoadingSkeleton";
import TablePagination from "@/components/TablePagination";

export default function IpasPage() {
  const {
    summary,
    loading,
    addIpasDraft,
    updateIpasDraft,
    deleteIpasDraft,
    triggerExport,
    loadSingleSlotFile,
  } = useSession();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState(null);
  const [showTips, setShowTips] = useState(false);
  const [existingPage, setExistingPage] = useState(1);
  const [existingPageSize, setExistingPageSize] = useState(25);

  const existing = summary?.datasets?.ipasExisting || [];
  const drafts = summary?.datasets?.ipasDrafts || [];

  const safeExistingPage = Math.min(
    existingPage,
    Math.max(1, Math.ceil(existing.length / Math.max(1, existingPageSize)))
  );
  const pagedExisting = existing.slice(
    (safeExistingPage - 1) * existingPageSize,
    safeExistingPage * existingPageSize
  );

  const openCreateModal = () => {
    setEditingDraft(null);
    setModalOpen(true);
  };

  const openEditModal = (d) => {
    setEditingDraft(d);
    setModalOpen(true);
  };

  const handleModalSubmit = async ({ deskripsi, variabel, rule }) => {
    try {
      if (editingDraft?.id) {
        await updateIpasDraft(editingDraft.id, { deskripsi, variabel, rule });
        toast.success("Permintaan data berhasil diperbarui.");
      } else {
        await addIpasDraft({
          nama: summary?.actor_name || "Tim 3206",
          satker: "3206",
          deskripsi,
          variabel,
          rule,
        });
        toast.success("Permintaan data ditambahkan ke antrean.");
      }
      setModalOpen(false);
      setEditingDraft(null);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDelete = async (id) => {
    await deleteIpasDraft(id);
    toast.success("Permintaan dihapus dari antrean.");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Permintaan Data (IPAS)</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Pengajuan tarik data usaha spesifik ke Tim IT Provinsi (kolom{" "}
            <span className="font-mono">Deskripsi</span>, <span className="font-mono">Variabel</span>, dan{" "}
            <span className="font-mono">Rule/Syarat</span>).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={IPAS_ONEDRIVE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Buka OneDrive IPAS
          </a>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Buat Permintaan
          </button>
          <button
            type="button"
            onClick={() => triggerExport("ipas")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel IPAS
          </button>
        </div>
      </div>

      {/* Panduan Format Ringkas (Dapat dibuka saat perlu) */}
      <div className="rounded-xl border border-orange-200/80 bg-orange-50/50 px-4 py-2.5 text-xs text-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-orange-600" />
            <span>
              Tulis kriteria pencarian dalam bahasa biasa yang jelas (tidak wajib SQL teknis).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowTips((v) => !v)}
            className="font-semibold text-orange-700 hover:underline"
          >
            {showTips ? "Tutup contoh" : "Lihat contoh format"}
          </button>
        </div>
        {showTips && (
          <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-orange-200/60 pt-2.5 md:grid-cols-3">
            <div className="rounded-lg border border-orange-200/70 bg-white px-3 py-2">
              <div className="font-semibold text-slate-800">Usaha Tertentu</div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                nama_usaha = PT Mandiri Jaya dan kab = 3206
              </div>
            </div>
            <div className="rounded-lg border border-orange-200/70 bg-white px-3 py-2">
              <div className="font-semibold text-slate-800">Kondisi Angka</div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                Kab. 3206, jml_tenaga_kerja &gt;= 15000000
              </div>
            </div>
            <div className="rounded-lg border border-orange-200/70 bg-white px-3 py-2">
              <div className="font-semibold text-slate-800">KBLI NTB Minus</div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                Kab. Tasikmalaya (3206), KBLI 46323 — usaha NTB minus
              </div>
            </div>
          </div>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          Antrean Permintaan Baru Tim 3206 ({drafts.length})
        </h2>

        {loading && drafts.length === 0 ? (
          <PanelSkeleton rows={2} />
        ) : drafts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
            Belum ada antrean baru. Anda bisa klik <b>Buat Permintaan</b> di atas atau pilih KBLI di menu{" "}
            <b>Nilai Minus &amp; Data Ekstrim</b>.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Satker &amp; Pengusul</th>
                  <th className="px-4 py-2.5 font-medium">Apa yang Dicari (Deskripsi &amp; Variabel)</th>
                  <th className="px-4 py-2.5 font-medium">Syarat / Kriteria (Kolom Rule)</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drafts.map((d) => {
                  const ownerName = String(d.created_by_name || d.nama || "Tim 3206").trim();
                  const ownerInitial = ownerName ? ownerName.charAt(0).toUpperCase() : "T";
                  const ownedByOther = isOwnedByOtherActor(ownerName, summary?.actor_name);
                  return (
                  <tr key={d.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1.5">
                        <Badge tone="blue">{d.satker}</Badge>
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600">
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-700">
                            {ownerInitial}
                          </span>
                          <span className="font-medium capitalize text-slate-700">Oleh {ownerName}</span>
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-slate-800">{d.deskripsi}</div>
                      <div className="mt-1 text-[11px] text-slate-500">Variabel: {d.variabel}</div>
                    </td>
                    <td className="max-w-md whitespace-pre-line px-4 py-3 align-top leading-relaxed text-slate-700">
                      {d.rule}
                    </td>
                    <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                      {!ownedByOther ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            title="Edit syarat/kriteria permintaan ini"
                          >
                            <Edit3 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(d.id)}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Hapus permintaan saya"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Hanya lihat</span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          Daftar &amp; Contoh yang Sudah Ada di File Provinsi ({existing.length})
        </h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Satker &amp; Pengusul</th>
                <th className="px-4 py-2.5 font-medium">Keperluan &amp; Variabel</th>
                <th className="px-4 py-2.5 font-medium">Syarat / Rule Tertulis</th>
                <th className="px-4 py-2.5 font-medium">Hasil IT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {existing.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                    <div>Belum ada file Permintaan IPAS yang dimuat.</div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700">
                        <Upload className="h-3.5 w-3.5" /> Upload Permintaan IPAS (.xlsx)
                        <input
                          type="file"
                          accept=".xlsx"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) loadSingleSlotFile("ipas", f);
                          }}
                        />
                      </label>
                      <Link
                        href="/data?tab=file"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Kelola di Data &amp; File <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedExisting.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono font-semibold text-slate-700">{row.satker || "-"}</div>
                      <div className="text-[11px] text-slate-500">{row.nama}</div>
                    </td>
                    <td className="max-w-sm px-4 py-3 align-top">
                      <div className="font-medium text-slate-800">{row.deskripsi}</div>
                      {row.variabel && (
                        <div className="mt-0.5 text-[11px] text-slate-500">Variabel: {row.variabel}</div>
                      )}
                    </td>
                    <td className="max-w-md px-4 py-3 align-top text-slate-600">{row.rule || "-"}</td>
                    <td className="px-4 py-3 align-top">
                      {row.has_result || row.link_data || row.link_label ? (
                        <div className="flex flex-col items-start gap-1">
                          <a
                            href={IPAS_ONEDRIVE_URL}
                            target="_blank"
                            rel="noreferrer"
                            title="Buka folder OneDrive (04. Usulan Eksplorasi Ipas)"
                            className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                          >
                            <span>Buka OneDrive</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                          {row.tim_eksplorasi && !/^https?:\/\//i.test(row.tim_eksplorasi) && (
                            <span className="text-[11px] text-slate-500">Tim IT: {row.tim_eksplorasi}</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Belum tersedia</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <TablePagination
            totalItems={existing.length}
            page={safeExistingPage}
            pageSize={existingPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            onPageChange={setExistingPage}
            onPageSizeChange={setExistingPageSize}
            itemLabel="baris"
          />
        </div>
      </section>

      <IpasRequestModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingDraft(null);
        }}
        summary={summary}
        mode={editingDraft ? "edit" : "create"}
        initialDraft={editingDraft}
        onSubmit={handleModalSubmit}
      />
    </div>
  );
}
