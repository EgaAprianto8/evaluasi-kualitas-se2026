"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  History,
  X,
} from "lucide-react";
import { useSession } from "@/context/SessionContext";
import { EXPORT_KIND_LABELS } from "@/lib/engines/constants";
import { canActorManageBatch, findNewerPendingBatch } from "@/lib/exportBatchUtils";
import { fmtRelativeAge, fmtWib } from "@/lib/formatters";
import Badge from "@/components/Badge";
import PendingExportBanner from "@/components/PendingExportBanner";

const PAGE_SIZE = 10;

const STATUS_BADGE_MAP = {
  MENUNGGU_DISETOR: { label: "Menunggu", tone: "amber", fullLabel: "Menunggu disetor" },
  DISETOR: { label: "Disetor", tone: "emerald", fullLabel: "Disetor" },
  DIGANTIKAN: { label: "Digantikan", tone: "slate", fullLabel: "Digantikan" },
  DIBATALKAN: { label: "Dibatalkan", tone: "rose", fullLabel: "Dibatalkan" },
};

function fmtWibCompact(isoOrMs) {
  if (!isoOrMs) return "-";
  return fmtWib(isoOrMs).replace(/\s*WIB$/, "");
}

function CopyFilenameButton({ fileName }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!fileName) return;
    try {
      await navigator.clipboard?.writeText(fileName);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable; silently ignore
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? "Nama file disalin" : `Salin nama file: ${fileName}`}
      aria-label={copied ? `Nama file ${fileName} disalin` : `Salin nama file ${fileName}`}
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
    >
      {copied ? (
        <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
      ) : (
        <Copy className="h-3 w-3" aria-hidden="true" />
      )}
    </button>
  );
}

function IsiSummary({ rowCount, counts, compact = false }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${compact ? "text-xs" : ""}`}>
      <span className="whitespace-nowrap text-xs font-bold tabular-nums text-slate-900">
        {rowCount} baris
      </span>
      <span className="inline-flex flex-nowrap items-center gap-1 whitespace-nowrap text-[9.5px] font-medium tabular-nums xl:gap-1.5 xl:text-[10.5px]">
        <span className="inline-flex items-center gap-0.5 text-emerald-700 xl:gap-1">
          <span className="h-1 w-1 shrink-0 rounded-full bg-emerald-500 xl:h-1.5 xl:w-1.5" aria-hidden="true" />
          <span>{counts.BARU ?? 0} Baru</span>
        </span>
        <span className="inline-flex items-center gap-0.5 text-slate-600 xl:gap-1">
          <span className="h-1 w-1 shrink-0 rounded-full bg-slate-400 xl:h-1.5 xl:w-1.5" aria-hidden="true" />
          <span>{counts.LAMA ?? 0} Lama</span>
        </span>
        <span className="inline-flex items-center gap-0.5 text-rose-700 xl:gap-1">
          <span className="h-1 w-1 shrink-0 rounded-full bg-rose-500 xl:h-1.5 xl:w-1.5" aria-hidden="true" />
          <span>{counts.REVISI ?? 0} Revisi</span>
        </span>
      </span>
    </div>
  );
}

function BatchActionsCell({
  batch,
  isOwner,
  newer,
  askOlder,
  busy,
  onConfirm,
  onCancel,
  onClearConfirmOlder,
  mobile = false,
}) {
  if (batch.status === "MENUNGGU_DISETOR") {
    if (!isOwner) {
      return (
        <span className="text-[11px] font-medium text-slate-500">
          Hanya {batch.downloaded_by_name}
        </span>
      );
    }

    if (askOlder && newer) {
      return (
        <div className={`flex flex-col gap-1 ${mobile ? "items-start" : "items-end"}`}>
          <span className="text-[10px] font-semibold leading-tight text-amber-800">
            Batch #{newer.batch_number} lebih baru. Tetap setor #{batch.batch_number}?
          </span>
          <div className={`inline-flex items-center gap-1.5 ${mobile ? "justify-start" : "justify-end"}`}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onConfirm(batch, newer)}
              className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 disabled:opacity-50"
            >
              Tetap Setor
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onClearConfirmOlder}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              Batal
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className={`flex flex-wrap items-center gap-1 xl:gap-1.5 ${mobile ? "justify-start" : "justify-end"}`}>
        <button
          type="button"
          disabled={busy}
          onClick={() => onConfirm(batch, newer)}
          aria-label={`Konfirmasi sudah setor batch #${batch.batch_number}`}
          title={
            newer
              ? `Batch #${newer.batch_number} lebih baru dan lebih lengkap. Tetap setor #${batch.batch_number}?`
              : "Tandai batch ini sudah disetor ke portal Provinsi"
          }
          className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2 text-[10.5px] font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 disabled:opacity-50 xl:px-2.5 xl:text-[11px]"
        >
          <CheckCircle2 className="hidden h-3 w-3 shrink-0 xl:block" aria-hidden="true" />
          <span>Sudah saya setor</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onCancel(batch)}
          aria-label={`Batalkan batch #${batch.batch_number}`}
          title="Batalkan batch"
          className="inline-flex h-7 items-center gap-0.5 whitespace-nowrap rounded-lg px-1.5 text-[10.5px] font-medium text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50 xl:text-[11px]"
        >
          <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className={mobile ? "" : "hidden xl:inline"}>Batalkan</span>
        </button>
      </div>
    );
  }

  if (batch.status === "DIGANTIKAN" && batch.superseded_by_batch_no) {
    return (
      <span className="whitespace-nowrap text-[11px] font-medium text-slate-500">
        Digantikan batch #{batch.superseded_by_batch_no}
      </span>
    );
  }

  return (
    <span className="text-[11px] text-slate-400" aria-label="Tidak ada aksi">
      -
    </span>
  );
}

export default function ExportHistoryTab() {
  const { summary, confirmExportBatchDisetor, cancelExportBatch } = useSession();
  const [kindFilter, setKindFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [confirmOlderId, setConfirmOlderId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [page, setPage] = useState(1);

  const batches = summary?.datasets?.exportBatches || [];
  const currentActor = summary?.actor_name || "";

  const sortedBatches = useMemo(() => {
    return [...batches].sort((a, b) => {
      const ta = new Date(a.downloaded_at || 0).getTime();
      const tb = new Date(b.downloaded_at || 0).getTime();
      if (tb !== ta) return tb - ta;
      return Number(b.batch_number || 0) - Number(a.batch_number || 0);
    });
  }, [batches]);

  const filtered = useMemo(() => {
    return sortedBatches.filter((b) => {
      if (kindFilter && b.file_kind !== kindFilter) return false;
      if (statusFilter && b.status !== statusFilter) return false;
      return true;
    });
  }, [sortedBatches, kindFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [kindFilter, statusFilter]);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const handleConfirm = async (batch, newer) => {
    if (newer && confirmOlderId !== batch.id) {
      setConfirmOlderId(batch.id);
      return;
    }
    setBusyId(batch.id);
    setConfirmOlderId("");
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

  const hasActiveFilter = Boolean(kindFilter || statusFilter);

  return (
    <div className="space-y-4">
      <PendingExportBanner compact />

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {/* Toolbar header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <History className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
                <span>Riwayat Unduh Mode Setor</span>
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                {hasActiveFilter
                  ? `${filtered.length} dari ${batches.length} batch`
                  : `${batches.length} batch`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="filter-export-kind" className="text-[11px] font-medium text-slate-500">
                Jenis:
              </label>
              <select
                id="filter-export-kind"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value)}
                aria-label="Filter Jenis File"
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs leading-normal font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-orange-400 focus-visible:ring-2 focus-visible:ring-orange-500/20"
              >
                <option value="">Semua Jenis File</option>
                <option value="konfirmasi">Konfirmasi Data</option>
                <option value="kbli">KBLI Terverifikasi</option>
                <option value="ipas">Permintaan IPAS</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="filter-export-status" className="text-[11px] font-medium text-slate-500">
                Status:
              </label>
              <select
                id="filter-export-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter Status Batch"
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs leading-normal font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-orange-400 focus-visible:ring-2 focus-visible:ring-orange-500/20"
              >
                <option value="">Semua Status</option>
                <option value="MENUNGGU_DISETOR">Menunggu</option>
                <option value="DISETOR">Disetor</option>
                <option value="DIGANTIKAN">Digantikan</option>
                <option value="DIBATALKAN">Dibatalkan</option>
              </select>
            </div>
          </div>
        </div>

        {/* Empty states */}
        {batches.length === 0 ? (
          <div className="border-t border-slate-100 px-4 py-10 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-medium text-slate-600">
              Belum ada batch setor. Unduh dengan pilihan &lsquo;Setor pengerjaan&rsquo; untuk memulai.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="border-t border-slate-100 px-4 py-10 text-center">
            <p className="text-xs text-slate-500">
              Tidak ada batch setor yang sesuai dengan filter yang dipilih.
            </p>
            <button
              type="button"
              onClick={() => {
                setKindFilter("");
                setStatusFilter("");
              }}
              className="mt-2.5 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              Reset filter
            </button>
          </div>
        ) : (
          <>
            {/* Desktop & tablet fixed table (>= 768px; sidebar is collapsed below 1024px so >=768px has >=728px width) */}
            <div className="hidden border-t border-slate-200 md:block">
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <colgroup>
                  <col className="w-[6%]" />
                  <col className="w-[15%]" />
                  <col className="w-[9%]" />
                  <col className="w-[19%]" />
                  <col className="w-[10%]" />
                  <col className="w-[18%]" />
                  <col className="w-[23%]" />
                </colgroup>
                <thead>
                  <tr className="h-10 border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold tracking-normal text-slate-500">
                    <th scope="col" className="pl-4 pr-2 sm:pl-5">
                      Batch
                    </th>
                    <th scope="col" className="px-2.5">
                      Jenis File
                    </th>
                    <th scope="col" className="px-2.5">
                      Pengunduh
                    </th>
                    <th scope="col" className="px-2.5">
                      Waktu
                    </th>
                    <th scope="col" className="px-2.5">
                      Status
                    </th>
                    <th scope="col" className="px-2.5">
                      Isi
                    </th>
                    <th scope="col" className="pl-2 pr-4 text-right sm:pr-5">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {pageItems.map((b) => {
                    const isOwner = canActorManageBatch(b, currentActor);
                    const isPending = b.status === "MENUNGGU_DISETOR";
                    const newer = isPending ? findNewerPendingBatch({ batches, targetBatch: b }) : null;
                    const askOlder = confirmOlderId === b.id && Boolean(newer);
                    const counts = b.summary_json?.counts || {};
                    const busy = busyId === b.id;
                    const statusMeta = STATUS_BADGE_MAP[b.status] || {
                      label: b.status,
                      tone: "slate",
                      fullLabel: b.status,
                    };

                    return (
                      <tr
                        key={b.id}
                        className="h-14 transition-colors hover:bg-slate-50/75"
                      >
                        <td
                          className={`pl-4 pr-2 py-1.5 align-middle font-bold tabular-nums text-slate-900 sm:pl-5 ${
                            isPending ? "border-l-[3px] border-l-amber-400" : "border-l-[3px] border-l-transparent"
                          }`}
                        >
                          #{b.batch_number}
                        </td>

                        <td className="px-2.5 py-1.5 align-middle">
                          <div className="truncate text-[11px] font-semibold leading-4 text-slate-900 xl:text-xs">
                            {EXPORT_KIND_LABELS[b.file_kind] || b.file_kind}
                          </div>
                          <div className="mt-0.5 flex min-w-0 items-center gap-1">
                            <span
                              className="min-w-0 flex-1 truncate font-mono text-[10px] leading-4 text-slate-400"
                              title={b.file_name}
                            >
                              {b.file_name}
                            </span>
                            <CopyFilenameButton fileName={b.file_name} />
                          </div>
                        </td>

                        <td className="px-2.5 py-1.5 align-middle">
                          <div className="truncate font-medium text-slate-700" title={b.downloaded_by_name}>
                            {b.downloaded_by_name}
                          </div>
                        </td>

                        <td className="px-2.5 py-1.5 align-middle text-[10px] leading-[15px] tabular-nums xl:text-[11px]">
                          <div className="flex flex-wrap items-baseline gap-x-1 text-slate-700">
                            <span className="whitespace-nowrap">
                              Unduh: {fmtWibCompact(b.downloaded_at)}
                            </span>
                            <span className="whitespace-nowrap text-[9.5px] text-slate-400 xl:text-[10px]">
                              · {fmtRelativeAge(b.downloaded_at)}
                            </span>
                          </div>
                          <div className="truncate whitespace-nowrap text-slate-500">
                            Disetor: {b.confirmed_at ? fmtWibCompact(b.confirmed_at) : "-"}
                          </div>
                        </td>

                        <td className="px-2.5 py-1.5 align-middle">
                          <Badge
                            tone={statusMeta.tone}
                            className="whitespace-nowrap !px-1.5 !py-0.5 !text-[10px] xl:!px-2 xl:!text-[10.5px]"
                          >
                            {statusMeta.label}
                          </Badge>
                        </td>

                        <td className="px-2.5 py-1.5 align-middle">
                          <IsiSummary rowCount={b.row_count} counts={counts} />
                        </td>

                        <td className="pl-2 pr-4 py-1.5 text-right align-middle sm:pr-5">
                          <BatchActionsCell
                            batch={b}
                            isOwner={isOwner}
                            newer={newer}
                            askOlder={askOlder}
                            busy={busy}
                            onConfirm={handleConfirm}
                            onCancel={handleCancel}
                            onClearConfirmOlder={() => setConfirmOlderId("")}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Narrow mobile screens card list (< 768px) */}
            <div className="divide-y divide-slate-100 border-t border-slate-200 md:hidden">
              {pageItems.map((b) => {
                const isOwner = canActorManageBatch(b, currentActor);
                const isPending = b.status === "MENUNGGU_DISETOR";
                const newer = isPending ? findNewerPendingBatch({ batches, targetBatch: b }) : null;
                const askOlder = confirmOlderId === b.id && Boolean(newer);
                const counts = b.summary_json?.counts || {};
                const busy = busyId === b.id;
                const statusMeta = STATUS_BADGE_MAP[b.status] || {
                  label: b.status,
                  tone: "slate",
                  fullLabel: b.status,
                };
                const kindLabel = EXPORT_KIND_LABELS[b.file_kind] || b.file_kind;
                const hasMobileFooter =
                  isPending || (b.status === "DIGANTIKAN" && Boolean(b.superseded_by_batch_no));

                return (
                  <article
                    key={b.id}
                    className={`space-y-3 p-4 ${
                      isPending ? "border-l-[3px] border-l-amber-400" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-bold text-slate-900">
                          #{b.batch_number} - {kindLabel}
                        </h3>
                        <div className="mt-0.5 flex max-w-full items-center gap-1">
                          <span
                            className="min-w-0 truncate font-mono text-[11px] text-slate-400"
                            title={b.file_name}
                          >
                            {b.file_name}
                          </span>
                          <CopyFilenameButton fileName={b.file_name} />
                        </div>
                      </div>
                      <Badge tone={statusMeta.tone} className="shrink-0 whitespace-nowrap px-2 py-0.5 text-[11px]">
                        {statusMeta.label}
                      </Badge>
                    </div>

                    <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-xs">
                      <dt className="text-slate-500">Pengunduh</dt>
                      <dd className="truncate font-medium text-slate-800">{b.downloaded_by_name}</dd>

                      <dt className="text-slate-500">Waktu</dt>
                      <dd className="space-y-0.5 text-[11px] tabular-nums text-slate-700">
                        <div>
                          Unduh: {fmtWibCompact(b.downloaded_at)}{" "}
                          <span className="text-slate-400">({fmtRelativeAge(b.downloaded_at)})</span>
                        </div>
                        <div className="text-slate-500">
                          Disetor: {b.confirmed_at ? fmtWibCompact(b.confirmed_at) : "-"}
                        </div>
                      </dd>

                      <dt className="text-slate-500">Isi</dt>
                      <dd>
                        <IsiSummary rowCount={b.row_count} counts={counts} compact />
                      </dd>
                    </dl>

                    {hasMobileFooter && (
                      <div className="flex items-center justify-start border-t border-slate-100 pt-2.5">
                        <BatchActionsCell
                          batch={b}
                          isOwner={isOwner}
                          newer={newer}
                          askOlder={askOlder}
                          busy={busy}
                          onConfirm={handleConfirm}
                          onCancel={handleCancel}
                          onClearConfirmOlder={() => setConfirmOlderId("")}
                          mobile
                        />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Pagination bar (> 10 items) */}
            {filtered.length > PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs sm:px-5">
                <span className="tabular-nums text-slate-500">
                  Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} batch
                </span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sebelumnya</span>
                  </button>
                  <span className="px-2 text-xs font-medium tabular-nums text-slate-600">
                    Hal {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
