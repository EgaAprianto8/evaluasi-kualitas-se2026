"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Download, ExternalLink, FileCheck2, Send } from "lucide-react";
import Modal from "@/components/Modal";
import { useSession } from "@/context/SessionContext";
import { EXPORT_KIND_LABELS } from "@/lib/engines/constants";
import { findNewerPendingBatch } from "@/lib/exportBatchUtils";
import { fmtRelativeAge, fmtWib } from "@/lib/formatters";

export default function ExportWorkflowModal() {
  const {
    summary,
    exportWorkflow,
    runExportCheckMode,
    runExportSetorMode,
    confirmExportBatchDisetor,
    deferExportBatchPanel,
    returnExportToChooseMode,
  } = useSession();

  const [confirmOlderPrompt, setConfirmOlderPrompt] = useState(false);

  if (!exportWorkflow?.stage) return null;

  const { stage, fileKind, busy, duplicatePendingBatch, createdBatch, portalUrl } = exportWorkflow;
  const kindLabel = EXPORT_KIND_LABELS[fileKind] || fileKind;
  const batches = summary?.datasets?.exportBatches || [];

  const title =
    stage === "CHOOSE_MODE"
      ? `Pilih Mode Unduh — ${kindLabel}`
      : stage === "DUPLICATE_WARN"
        ? `Peringatan Batch Ganda — ${kindLabel}`
        : `Konfirmasi Setor — ${kindLabel} Batch #${createdBatch?.batch_number || ""}`;

  const subtitle =
    stage === "CHOOSE_MODE"
      ? "Pilih tujuan unduhan sebelum file dibuat, atau tutup untuk kembali."
      : stage === "DUPLICATE_WARN"
        ? "Masih ada batch yang menunggu konfirmasi setor pada jenis file yang sama."
        : "Portal Provinsi sudah dibuka di tab baru. Setelah selesai mengunggah, konfirmasi status batch di sini.";

  const canDismiss = stage !== "CONFIRM_PANEL" && !busy;

  const newerPending =
    stage === "CONFIRM_PANEL" && createdBatch
      ? findNewerPendingBatch({ batches, targetBatch: createdBatch })
      : null;

  const handleConfirmDisetorClick = async () => {
    if (!createdBatch) return;
    if (newerPending && !confirmOlderPrompt) {
      setConfirmOlderPrompt(true);
      return;
    }
    setConfirmOlderPrompt(false);
    await confirmExportBatchDisetor(createdBatch.id);
  };

  return (
    <Modal
      open={true}
      dismissible={canDismiss}
      onClose={() => {
        if (canDismiss) deferExportBatchPanel();
      }}
      title={title}
      subtitle={subtitle}
      maxWidth="max-w-lg"
    >
      {stage === "CHOOSE_MODE" && (
        <div className="space-y-4 text-xs text-slate-700">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => runExportCheckMode()}
              className="flex flex-col items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left transition hover:border-slate-400 hover:bg-white disabled:opacity-50"
            >
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <FileCheck2 className="h-4 w-4 text-slate-600" />
                Lakukan pengecekan
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                File berakhiran <span className="font-mono font-semibold">_CEK</span> dengan sheet depan{" "}
                <b>BACA DULU</b> (<span className="text-rose-700">DRAFT - BUKAN UNTUK DISETOR</span>). Tanpa nomor batch &amp; tidak tercatat di riwayat.
              </p>
              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white">
                <Download className="h-3 w-3" /> Unduh Mode Cek
              </span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => runExportSetorMode(false)}
              className="flex flex-col items-start justify-between gap-2 rounded-xl border border-orange-300 bg-orange-50/70 p-4 text-left transition hover:border-orange-500 hover:bg-orange-50 disabled:opacity-50"
            >
              <div className="flex items-center gap-2 font-bold text-orange-900">
                <Send className="h-4 w-4 text-orange-600" />
                Setor pengerjaan
              </div>
              <p className="text-[11px] leading-relaxed text-slate-700">
                Membuat nomor batch resmi, menyimpan snapshot + penanda <b>BARU/LAMA/REVISI</b>, mengunduh file setor, dan membuka portal Provinsi di tab baru.
              </p>
              <span className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-semibold text-white">
                <Download className="h-3 w-3" /> Buat Batch &amp; Setor
              </span>
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={deferExportBatchPanel}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Batal / Kembali
            </button>
          </div>
        </div>
      )}

      {stage === "DUPLICATE_WARN" && duplicatePendingBatch && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="space-y-1">
                <div className="font-semibold">
                  Ada batch #{duplicatePendingBatch.batch_number} oleh {duplicatePendingBatch.downloaded_by_name} yang belum dikonfirmasi. Lanjutkan?
                </div>
                <p className="text-[11px] text-amber-800">
                  Diunduh {fmtRelativeAge(duplicatePendingBatch.downloaded_at)} ({fmtWib(duplicatePendingBatch.downloaded_at)}). Membuat batch baru akan menerbitkan batch dengan nomor berikutnya.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={returnExportToChooseMode}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal / Kembali
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => runExportSetorMode(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Ya, Lanjutkan Setor
            </button>
          </div>
        </div>
      )}

      {stage === "CONFIRM_PANEL" && createdBatch && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-slate-800">
            <div className="font-semibold text-emerald-900">
              File Setor Batch #{createdBatch.batch_number} sudah diunduh
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-700">{createdBatch.file_name}</div>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              <span className="rounded bg-white px-2 py-0.5 font-semibold text-emerald-700 border border-emerald-200">
                BARU: {createdBatch.summary_json?.counts?.BARU ?? 0}
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-semibold text-slate-600 border border-slate-200">
                LAMA: {createdBatch.summary_json?.counts?.LAMA ?? 0}
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-semibold text-rose-700 border border-rose-200">
                REVISI: {createdBatch.summary_json?.counts?.REVISI ?? 0}
              </span>
            </div>
            <div className="mt-2.5">
              <a
                href={portalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-orange-700 underline-offset-2 hover:underline"
              >
                Buka kembali halaman Portal Provinsi (Tab Baru)
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {confirmOlderPrompt && newerPending && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
              <div className="font-semibold">
                Batch #{newerPending.batch_number} lebih baru dan lebih lengkap. Tetap setor #{createdBatch.batch_number}?
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmDisetorClick}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                >
                  Ya, Tetap Setor #{createdBatch.batch_number}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmOlderPrompt(false)}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  Batal
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmOlderPrompt(false);
                deferExportBatchPanel();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5" />
              Tunda setor
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDisetorClick}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Sudah setor
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
