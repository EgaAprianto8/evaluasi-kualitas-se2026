"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertCircle, ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { EXPORT_KIND_LABELS } from "@/lib/engines/constants";
import { canActorManageBatch, findNewerPendingBatch } from "@/lib/exportBatchUtils";
import { fmtRelativeAge, fmtWib } from "@/lib/formatters";

export default function PendingExportBanner({ showHistoryLink = false, compact = false }) {
  const { summary, confirmExportBatchDisetor, cancelExportBatch } = useSession();
  const [confirmingOlderId, setConfirmingOlderId] = useState("");
  const [busyId, setBusyId] = useState("");

  const batches = summary?.datasets?.exportBatches || [];
  const pending = batches.filter((b) => b.status === "MENUNGGU_DISETOR");
  if (pending.length === 0) return null;

  if (compact) {
    const reminderText =
      pending.length === 1
        ? `Batch #${pending[0].batch_number} menunggu konfirmasi`
        : `${pending.length} batch (${pending.map((b) => `#${b.batch_number}`).join(", ")}) menunggu konfirmasi`;

    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-3.5 py-2 text-xs font-medium text-amber-950"
      >
        <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span className="truncate">{reminderText}</span>
      </div>
    );
  }

  const currentActor = summary?.actor_name || "";

  const handleConfirm = async (batch, newer) => {
    if (newer && confirmingOlderId !== batch.id) {
      setConfirmingOlderId(batch.id);
      return;
    }
    setBusyId(batch.id);
    setConfirmingOlderId("");
    try {
      await confirmExportBatchDisetor(batch.id);
    } finally {
      setBusyId("");
    }
  };

  const handleCancel = async (batch) => {
    setBusyId(batch.id);
    try {
      await cancelExportBatch(batch.id);
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="space-y-2">
      {pending.map((b) => {
        const isOwner = canActorManageBatch(b, currentActor);
        const newer = findNewerPendingBatch({ batches, targetBatch: b });
        const askOlder = confirmingOlderId === b.id && Boolean(newer);
        const kindLabel = EXPORT_KIND_LABELS[b.file_kind] || b.file_kind;
        const busy = busyId === b.id;

        return (
          <div
            key={b.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-semibold">
                  Batch #{b.batch_number} ({kindLabel}) menunggu konfirmasi setor
                </div>
                <div className="mt-0.5 text-[11px] text-amber-800">
                  Diunduh oleh <b>{b.downloaded_by_name}</b> · {fmtRelativeAge(b.downloaded_at)} (
                  {fmtWib(b.downloaded_at)}) · {b.row_count} baris
                </div>
                {askOlder && newer && (
                  <div className="mt-1.5 font-semibold text-rose-800">
                    Batch #{newer.batch_number} lebih baru dan lebih lengkap. Tetap setor #{b.batch_number}?
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isOwner ? (
                askOlder && newer ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleConfirm(b, newer)}
                      className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                    >
                      Tetap setor #{b.batch_number}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmingOlderId("")}
                      className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                    >
                      Batal
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleConfirm(b, newer)}
                      title={
                        newer
                          ? `Batch #${newer.batch_number} lebih baru dan lebih lengkap. Tetap setor #${b.batch_number}?`
                          : "Konfirmasi bahwa file batch ini sudah diunggah ke portal Provinsi"
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Sudah saya setor
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCancel(b)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Batalkan
                    </button>
                  </>
                )
              ) : (
                <span className="rounded-lg border border-amber-200 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                  Menunggu konfirmasi {b.downloaded_by_name}
                </span>
              )}

              {showHistoryLink && (
                <Link
                  href="/export?tab=history"
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  Riwayat
                  <ArrowRight className="h-3 w-3" />
                </Link>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
