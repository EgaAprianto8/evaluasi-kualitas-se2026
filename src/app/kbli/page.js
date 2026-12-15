"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronUp, Edit3, Eye, Search, Lock, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { NTB_RATIO_RANGES } from "@/lib/engines/constants";
import { formatKbliKonfirmasiDeskripsi, getMasterKbliItem, inferPreferredCategory, searchMasterKbli } from "@/lib/engines/kbliMaster";
import { fmtRelativeAge, fmtWib, KBLI_ERROR_LABEL, KBLI_TIER_LABEL } from "@/lib/formatters";
import {
  countKbliDecisionBreakdown,
  countKbliReviewTabs,
  filterAndSortKbliRows,
  isKbliExcelVerified,
  isOwnedByOtherActor,
} from "@/lib/syncState";
import Badge from "@/components/Badge";
import { TableRowsSkeleton } from "@/components/LoadingSkeleton";
import Modal from "@/components/Modal";
import TablePagination from "@/components/TablePagination";

const CATEGORY_LIST = "ABCDEFGHIJKLMNOPQRSTUV".split("");

const REVIEW_TABS = [
  { key: "PENDING", label: "Belum Diverifikasi", activeCls: "bg-orange-600 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "MY_REVIEWED", label: "Verifikasi Saya", activeCls: "bg-emerald-600 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "REVIEWED", label: "Verifikasi Tim", activeCls: "bg-slate-900 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "", label: "Semua", activeCls: "bg-slate-800 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
];

const DECISION_FILTERS = [
  { key: "", label: "Semua Hasil", activeCls: "bg-slate-900 text-white" },
  { key: "CHANGED", label: "Diubah", activeCls: "bg-blue-600 text-white" },
  { key: "KEPT", label: "Tetap", activeCls: "bg-teal-600 text-white" },
];

export default function KbliPage() {
  const {
    summary,
    loading,
    saveKbliDecision,
    deleteKbliDecision,
    deleteKbliDecisionsBatch,
    applySelectedKbliDecisions,
    loadSingleSlotFile,
  } = useSession();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [q, setQ] = useState("");
  const [reviewStatus, setReviewStatus] = useState("PENDING");
  const [decisionFilter, setDecisionFilter] = useState("");
  const [sortMode, setSortMode] = useState("AUTO");
  const [recTier, setRecTier] = useState("");
  const [jenisError, setJenisError] = useState("");
  const [kategoriAsal, setKategoriAsal] = useState("");
  const [kodeKbliFilter, setKodeKbliFilter] = useState("");
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [selectionBusy, setSelectionBusy] = useState(false);

  const [activeRow, setActiveRow] = useState(null);
  const [finalKbli, setFinalKbli] = useState("");
  const [finalKat, setFinalKat] = useState("");
  const [remarkCode, setRemarkCode] = useState("#DC_01");
  const [alasan, setAlasan] = useState("");
  const [syncKonf, setSyncKonf] = useState(true);
  const [masterQuery, setMasterQuery] = useState("");
  const [masterKat, setMasterKat] = useState("");
  const [showMasterSearch, setShowMasterSearch] = useState(false);
  const [showFullScope, setShowFullScope] = useState(false);

  const allRecords = summary?.datasets?.kbliRecords || [];
  const currentActor = summary?.actor_name || "";
  const combinedReviewedCount = useMemo(
    () => allRecords.reduce((acc, r) => acc + (r?.decision || isKbliExcelVerified(r) ? 1 : 0), 0),
    [allRecords]
  );

  const kbliCodeOptions = useMemo(() => {
    const counts = new Map();
    for (const r of allRecords) {
      if (kategoriAsal && r.kategori_asal !== kategoriAsal && r.rec_kategori !== kategoriAsal) {
        continue;
      }
      const code = r.kbli_asal || r.rec_kbli || "";
      if (!code) continue;
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([kode, count]) => ({ kode, count }));
  }, [allRecords, kategoriAsal]);

  const baseFiltered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return allRecords.filter((r) => {
      if (jenisError && r.jenis_error !== jenisError) return false;
      if (recTier && r.rec_tier !== recTier) return false;
      if (kategoriAsal && r.kategori_asal !== kategoriAsal && r.rec_kategori !== kategoriAsal) return false;
      if (kodeKbliFilter && r.kbli_asal !== kodeKbliFilter && r.rec_kbli !== kodeKbliFilter) return false;
      if (ql) {
        const blob = `${r.assignment_id} ${r.nama_usaha} ${r.kegiatan} ${r.produk} ${r.kbli_asal} ${r.rec_kbli}`.toLowerCase();
        if (!blob.includes(ql)) return false;
      }
      return true;
    });
  }, [allRecords, q, recTier, jenisError, kategoriAsal, kodeKbliFilter]);

  const tabCounts = useMemo(
    () => countKbliReviewTabs(baseFiltered, currentActor),
    [baseFiltered, currentActor]
  );

  const decisionCounts = useMemo(
    () => countKbliDecisionBreakdown(baseFiltered, reviewStatus, currentActor),
    [baseFiltered, reviewStatus, currentActor]
  );

  const filtered = useMemo(
    () =>
      filterAndSortKbliRows({
        records: baseFiltered,
        reviewStatus,
        decisionFilter,
        sortMode,
        currentActor,
      }),
    [baseFiltered, reviewStatus, decisionFilter, sortMode, currentActor]
  );

  const hiddenByReviewStatusCount = (reviewStatus || decisionFilter) && filtered.length === 0 ? baseFiltered.length : 0;

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const safePage = Math.min(page, totalPages);
  const items = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const masterResults = useMemo(
    () => (activeRow ? searchMasterKbli(masterQuery, masterKat, 20) : []),
    [activeRow, masterQuery, masterKat]
  );

  const suggestedKat = useMemo(() => {
    if (!activeRow) return "";
    return inferPreferredCategory(
      `${activeRow.kegiatan} ${activeRow.produk}`,
      activeRow.rec_kategori || activeRow.kategori_asal,
      activeRow.allowed_cats
    );
  }, [activeRow]);

  const handleSaveDecision = async (row, kbli, kat, statusVerif, remark, reasonText, sync = true) => {
    const hadPrevDecision = Boolean(row.decision);
    try {
      await saveKbliDecision({
        row_key: row.row_key,
        status_verifikasi: statusVerif,
        kategori_final: kat,
        kbli_final: kbli,
        remark_code: remark,
        alasan: reasonText,
        sync_konfirmasi: sync,
      });
      toast.success(`Tersimpan: ${row.nama_usaha} → ${kat} ${kbli}`, {
        duration: 6000,
        action: !hadPrevDecision
          ? {
              label: "Urungkan",
              onClick: () => {
                handleUndoDecision(row);
              },
            }
          : undefined,
      });
      setActiveRow(null);
    } catch (err) {
      toast.error(err.message);
      if (err?.status === 409 || err?.status === 403) setActiveRow(null);
    }
  };

  const handleUndoDecision = async (row) => {
    try {
      await deleteKbliDecision(row.row_key);
      toast.success(`Keputusan untuk ${row.nama_usaha} dibatalkan.`);
      if (activeRow?.row_key === row.row_key) setActiveRow(null);
    } catch (err) {
      toast.error(err.message || "Gagal membatalkan keputusan.");
    }
  };

  const pageKeys = useMemo(
    () =>
      items
        .filter((r) => !(r.decision && isOwnedByOtherActor(r.decision.updated_by_name, currentActor)))
        .map((r) => r.row_key),
    [items, currentActor]
  );
  const allOnPageSelected = pageKeys.length > 0 && pageKeys.every((k) => selectedKeys.has(k));

  const toggleRowSelection = (rowKey) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const k of pageKeys) next.delete(k);
      } else {
        for (const k of pageKeys) next.add(k);
      }
      return next;
    });
  };

  const selectedStats = useMemo(() => {
    const canAccept = [];
    const canKeep = [];
    const canUndo = [];
    for (const rec of allRecords) {
      if (!selectedKeys.has(rec.row_key)) continue;
      if (rec.decision && isOwnedByOtherActor(rec.decision.updated_by_name, currentActor)) continue;
      if (rec.rec_kbli) canAccept.push(rec.row_key);
      if (!rec.is_invalid_asal && rec.kbli_asal) canKeep.push(rec.row_key);
      if (rec.decision && !rec.decision.settled_in_excel) canUndo.push(rec.row_key);
    }
    return { canAccept, canKeep, canUndo };
  }, [allRecords, selectedKeys, currentActor]);

  const handleApplySelected = async (actionType) => {
    const targetKeys = actionType === "KEEP_ORIGINAL" ? selectedStats.canKeep : selectedStats.canAccept;
    if (targetKeys.length === 0) return;
    setSelectionBusy(true);
    try {
      const res = await applySelectedKbliDecisions(targetKeys, actionType);
      setSelectedKeys(new Set());
      const undoKeys = res.newlyReviewedKeys || [];
      toast.success(
        actionType === "KEEP_ORIGINAL"
          ? `${res.applied || 0} usaha terpilih ditetapkan Tetap.`
          : `${res.applied || 0} usaha terpilih menerima saran.`,
        {
          duration: 6000,
          action:
            undoKeys.length > 0
              ? {
                  label: "Urungkan",
                  onClick: () => {
                    deleteKbliDecisionsBatch(undoKeys)
                      .then(() => toast.success(`${undoKeys.length} keputusan dibatalkan.`))
                      .catch((e) => toast.error(e.message || "Gagal membatalkan keputusan."));
                  },
                }
              : undefined,
        }
      );
    } catch (err) {
      toast.error(err.message || "Gagal menyimpan pilihan ke database.");
    } finally {
      setSelectionBusy(false);
    }
  };

  const handleUndoSelected = async () => {
    if (selectedStats.canUndo.length === 0) return;
    setSelectionBusy(true);
    try {
      const res = await deleteKbliDecisionsBatch(selectedStats.canUndo);
      setSelectedKeys(new Set());
      toast.success(`${res.deleted || 0} keputusan KBLI terpilih dibatalkan.`);
    } catch (err) {
      toast.error(err.message || "Gagal membatalkan keputusan terpilih.");
    } finally {
      setSelectionBusy(false);
    }
  };

  const openDetailModal = (row) => {
    const dec = row.decision;
    const autoKat = inferPreferredCategory(
      `${row.kegiatan} ${row.produk}`,
      row.rec_kategori || row.kategori_asal,
      row.allowed_cats
    );
    setActiveRow(row);
    const initialCode = dec?.kbli_final || row.rec_kbli || row.kbli_asal || "";
    setFinalKbli(initialCode);
    setFinalKat(dec?.kategori_final || row.rec_kategori || row.kategori_asal || "");
    setRemarkCode(dec?.remark_code || "#DC_01");
    setAlasan(
      dec?.alasan ||
        formatKbliKonfirmasiDeskripsi({ rec: row, kbliFinal: initialCode, alasan: row.rec_reason })
    );
    setSyncKonf(dec ? Boolean(dec.sync_konfirmasi) : true);
    setMasterKat(autoKat);
    setMasterQuery([row.kegiatan, row.produk].filter(Boolean).join(" ") || row.nama_usaha || "");
    setShowMasterSearch(!row.rec_kbli && (!row.saran || row.saran.length === 0));
    setShowFullScope(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Cek &amp; Perbaiki KBLI</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Cocokkan kode KBLI dengan kegiatan usaha. Centang beberapa baris sekaligus atau klik aksi per baris.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600">
          {Number(summary?.kbli?.sudah_verifikasi_excel || 0) > 0 ? (
            <>
              Progres Tim:{" "}
              <b className="text-slate-900">{combinedReviewedCount}</b>{" "}
              / {summary?.kbli?.total || 0} usaha{" "}
              <span className="text-slate-500">
                ({summary.kbli.sudah_verifikasi_excel} Excel + {summary?.kbli?.reviewed_in_session || 0} web)
              </span>
            </>
          ) : (
            <>
              Progres Tim: <b className="text-slate-900">{summary?.kbli?.reviewed_in_session || 0}</b> /{" "}
              {summary?.kbli?.total || 0} usaha
            </>
          )}
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="space-y-2.5 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Status verifikasi KBLI">
              {REVIEW_TABS.map((tab) => {
                const active = reviewStatus === tab.key;
                const count = tab.key ? tabCounts[tab.key] || 0 : tabCounts.ALL || 0;
                return (
                  <button
                    key={tab.key || "ALL"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setReviewStatus(tab.key);
                      if (tab.key === "PENDING") setDecisionFilter("");
                      setSelectedKeys(new Set());
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? tab.activeCls
                        : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active ? tab.badgeCls : "bg-white text-slate-500 border border-slate-200"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {(reviewStatus === "MY_REVIEWED" || reviewStatus === "REVIEWED" || Boolean(decisionFilter)) &&
              sortMode === "AUTO" && (
                <span className="text-[11px] font-medium text-emerald-700">
                  Verifikasi terbaru ditampilkan paling atas
                </span>
              )}
          </div>

          {reviewStatus !== "PENDING" && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1 text-[11px] font-medium text-slate-500">Hasil Verifikasi:</span>
              {DECISION_FILTERS.map((df) => {
                const active = decisionFilter === df.key;
                const count = df.key ? decisionCounts[df.key] || 0 : decisionCounts.ALL || 0;
                return (
                  <button
                    key={df.key || "ALL_DECISION"}
                    type="button"
                    onClick={() => {
                      setDecisionFilter(df.key);
                      setSelectedKeys(new Set());
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? df.activeCls
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <span>{df.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active ? "bg-white/20 text-white" : "bg-white text-slate-500"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama usaha, kegiatan, produk, atau kode..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-orange-400 focus:bg-white"
            />
          </div>

          <select
            value={recTier}
            onChange={(e) => {
              setRecTier(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Status Saran"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400"
          >
            <option value="">Semua Status Saran</option>
            <option value="AUTO_KEEP">Sudah Cocok</option>
            <option value="RULE_KEYWORD">Saran Otomatis</option>
            <option value="HIGH_SUGGEST">Saran Kuat</option>
            <option value="SUGGEST_13B">Sesuai Kategori</option>
            <option value="NEEDS_REVIEW">Perlu Cek</option>
            <option value="INVALID_ASAL">Kode Kosong</option>
          </select>

          <select
            value={sortMode}
            onChange={(e) => {
              setSortMode(e.target.value);
              setPage(1);
            }}
            aria-label="Urutkan Daftar"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400"
          >
            <option value="AUTO">Urutan Otomatis (Terbaru / Excel)</option>
            <option value="RECENT_FIRST">Terbaru Dikerjakan</option>
            <option value="EXCEL">Urutan Excel Asli</option>
            <option value="NAME_ASC">Nama Usaha (A–Z)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={kategoriAsal}
            onChange={(e) => {
              setKategoriAsal(e.target.value);
              setKodeKbliFilter("");
              setPage(1);
            }}
            aria-label="Filter Kategori"
            className="min-w-[190px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400 sm:flex-none"
          >
            <option value="">Semua Kategori (A–V)</option>
            {CATEGORY_LIST.map((c) => (
              <option key={c} value={c}>
                Kategori {c} — {NTB_RATIO_RANGES[c]?.label?.split(";")[0] || c}
              </option>
            ))}
          </select>

          <select
            value={kodeKbliFilter}
            onChange={(e) => {
              setKodeKbliFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Kode KBLI"
            className="min-w-[190px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400 sm:flex-none"
          >
            <option value="">Semua Kode KBLI ({kbliCodeOptions.length})</option>
            {kbliCodeOptions.map((item) => (
              <option key={item.kode} value={item.kode}>
                KBLI {item.kode} ({item.count} usaha)
              </option>
            ))}
          </select>

          <select
            value={jenisError}
            onChange={(e) => {
              setJenisError(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-400"
          >
            <option value="">Semua Sumber Pemeriksaan</option>
            <option value="LAYER_1">Kategori Bentrok (R13b)</option>
            <option value="LAYER_3">Cek Kesesuaian Kegiatan</option>
          </select>

          {(q || reviewStatus !== "PENDING" || sortMode !== "AUTO" || recTier || jenisError || kategoriAsal || kodeKbliFilter) && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setReviewStatus("PENDING");
                setSortMode("AUTO");
                setRecTier("");
                setJenisError("");
                setKategoriAsal("");
                setKodeKbliFilter("");
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {selectedKeys.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50/80 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-orange-900">
            <span className="rounded-full bg-orange-600 px-2.5 py-0.5 text-white">
              {selectedKeys.size} terpilih
            </span>
            <span>Pilih aksi untuk baris yang Anda centang:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectionBusy || selectedStats.canAccept.length === 0}
              onClick={() => handleApplySelected("ACCEPT_SUGGEST")}
              className="inline-flex items-center gap-1 rounded-xl bg-orange-600 px-3 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" /> Terima Saran ({selectedStats.canAccept.length})
            </button>
            <button
              type="button"
              disabled={selectionBusy || selectedStats.canKeep.length === 0}
              onClick={() => handleApplySelected("KEEP_ORIGINAL")}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5" /> Tetapkan Tetap ({selectedStats.canKeep.length})
            </button>
            {selectedStats.canUndo.length > 0 && (
              <button
                type="button"
                disabled={selectionBusy}
                onClick={handleUndoSelected}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" /> Batalkan Cek ({selectedStats.canUndo.length})
              </button>
            )}
            <button
              type="button"
              disabled={selectionBusy}
              onClick={() => setSelectedKeys(new Set())}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" /> Batal Pilih
            </button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleSelectPage}
                    aria-label="Pilih semua baris di halaman ini"
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-orange-600"
                  />
                </th>
                <th className="px-4 py-3 font-semibold">Usaha &amp; Kegiatan</th>
                <th className="px-4 py-3 font-semibold">Kode Awal</th>
                <th className="px-4 py-3 font-semibold">Saran Utama</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allRecords.length === 0 ? (
                loading ? (
                  <TableRowsSkeleton cols={6} rows={6} />
                ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    <div>Belum ada data KBLI yang dimuat di database.</div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700">
                        Upload File KBLI (3206.xlsx)
                        <input
                          type="file"
                          accept=".xlsx"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) loadSingleSlotFile("kbli", f);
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
                )
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    <div>Tidak ada usaha yang cocok dengan filter status saat ini.</div>
                    {hiddenByReviewStatusCount > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-xs">
                        <span className="text-slate-600">
                          Ditemukan <b>{hiddenByReviewStatusCount}</b> usaha cocok pada status atau hasil verifikasi lainnya.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewStatus("");
                            setDecisionFilter("");
                            setPage(1);
                          }}
                          className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          Tampilkan Semua Data
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((r) => {
                  const tier = KBLI_TIER_LABEL[r.rec_tier] || {
                    text: "Perlu Cek",
                    dot: "bg-slate-400",
                    cls: "bg-slate-100 text-slate-600 border-slate-200",
                  };
                  const dec = r.decision;
                  const lockedByOther = Boolean(dec && isOwnedByOtherActor(dec.updated_by_name, currentActor));
                  const errLabel = KBLI_ERROR_LABEL[r.jenis_error] || r.jenis_error;
                  const canKeep = !r.is_invalid_asal && r.kbli_asal;
                  const checked = !lockedByOther && selectedKeys.has(r.row_key);

                  return (
                    <tr
                      key={r.row_key}
                      className={`transition ${checked ? "bg-orange-50/50" : "hover:bg-slate-50/70"}`}
                    >
                      <td className="px-3 py-3 text-center align-top">
                        <input
                          type="checkbox"
                          disabled={lockedByOther}
                          checked={checked}
                          onChange={() => !lockedByOther && toggleRowSelection(r.row_key)}
                          title={lockedByOther ? `Dikerjakan oleh ${dec.updated_by_name} (terkunci)` : `Pilih ${r.nama_usaha}`}
                          aria-label={`Pilih ${r.nama_usaha}`}
                          className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-orange-600 disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </td>
                      <td className="max-w-xs px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900">
                          {r.nama_usaha}
                          {r.nama_komersial && r.nama_komersial !== r.nama_usaha ? (
                            <span className="ml-1 font-normal text-slate-500">({r.nama_komersial})</span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-slate-500">
                          {r.kegiatan || "-"}
                          {r.produk ? ` · ${r.produk}` : ""}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">{errLabel}</div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono font-semibold text-slate-800">
                          {r.kategori_asal || "?"} {r.kbli_asal_raw || "-"}
                        </div>
                        <div className="mt-0.5 max-w-[180px] line-clamp-2 text-slate-500">
                          {r.judul_asal || (r.is_invalid_asal ? "Kode tidak valid" : "")}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        {r.rec_kbli ? (
                          <>
                            <div
                              className={`font-mono font-semibold ${
                                r.rec_kbli === r.kbli_asal ? "text-emerald-700" : "text-orange-700"
                              }`}
                            >
                              {r.rec_kbli === r.kbli_asal ? "Tetap: " : ""}
                              {r.rec_kategori} {r.rec_kbli}
                            </div>
                            <div className="mt-0.5 max-w-[240px] line-clamp-2 text-slate-700">
                              {r.rec_judul || "-"}
                            </div>
                            {r.rec_reason && r.rec_reason !== r.rec_judul && (
                              <div className="mt-0.5 max-w-[240px] line-clamp-1 text-[11px] text-slate-400" title={r.rec_reason}>
                                {r.rec_reason}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="max-w-[240px] space-y-0.5">
                            <span className="font-medium text-amber-700" title={r.rec_reason || "Perlu cek kategori dan uraian"}>
                              Belum ada saran utama
                            </span>
                            {r.alt_kbli ? (
                              <div className="text-[11px] text-slate-600">
                                Alternatif lokal:{" "}
                                <b className="font-mono text-slate-900">
                                  {r.alt_kategori} {r.alt_kbli}
                                </b>{" "}
                                — {r.alt_judul}
                              </div>
                            ) : (
                              r.rec_reason && (
                                <div className="line-clamp-2 text-[11px] text-slate-400" title={r.rec_reason}>
                                  {r.rec_reason}
                                </div>
                              )
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        {dec ? (
                          <div className="flex flex-col items-start gap-1.5">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              {dec.kbli_final === r.kbli_asal
                                ? "Tetap"
                                : `${dec.kategori_final} ${dec.kbli_final}`}
                            </span>
                            {dec.settled_in_excel && (
                              <span
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700"
                                title="Sudah tercatat di file Excel OneDrive terbaru; progres akun Anda tetap dihitung"
                              >
                                Masuk Excel
                              </span>
                            )}
                            {dec.updated_by_name && (() => {
                              const actorLabel = String(dec.updated_by_name).trim();
                              const actorInitial = actorLabel ? actorLabel.charAt(0).toUpperCase() : "T";
                              return (
                                <span
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600"
                                  title={dec.updated_at ? fmtWib(dec.updated_at) : undefined}
                                >
                                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-700">
                                    {actorInitial}
                                  </span>
                                  <span className="font-medium capitalize text-slate-700">
                                    Oleh {actorLabel}
                                  </span>
                                  {dec.updated_at && (
                                    <span className="text-[10px] text-slate-400">
                                      · {fmtRelativeAge(dec.updated_at)}
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </div>
                        ) : isKbliExcelVerified(r) ? (
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800"
                              title="Sudah terisi di file Excel OneDrive terbaru (otomatis melewati daftar Belum Diverifikasi)"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
                              Excel: {r.kategori_final_excel || r.kategori_asal} {r.kbli_final_excel || r.kbli_asal}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-medium ${tier.cls}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${tier.dot}`} />
                              {tier.text}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium ${tier.cls}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${tier.dot}`} />
                            {tier.text}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {!lockedByOther && r.rec_kbli && (
                            <button
                              type="button"
                              onClick={() => {
                                const keepAsal = r.rec_kbli === r.kbli_asal && r.rec_kategori === r.kategori_asal;
                                handleSaveDecision(
                                  r,
                                  r.rec_kbli,
                                  r.rec_kategori,
                                  keepAsal ? "Sudah Verifikasi (Tetap)" : "Sudah Verifikasi (Usulan)",
                                  keepAsal ? "#DC_00" : "#DC_01",
                                  r.rec_reason || (keepAsal ? "Sesuai kondisi lapangan" : "Mengikuti saran"),
                                  !keepAsal
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 font-medium text-white hover:bg-orange-700"
                            >
                              <Check className="h-3 w-3" /> Terima
                            </button>
                          )}
                          {!lockedByOther && canKeep && (
                            <button
                              type="button"
                              onClick={() =>
                                handleSaveDecision(
                                  r,
                                  r.kbli_asal,
                                  r.kategori_asal,
                                  "Sudah Verifikasi (Tetap)",
                                  "#DC_00",
                                  "Sesuai kondisi lapangan",
                                  false
                                )
                              }
                              title="Pertahankan KBLI awal"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Lock className="h-3 w-3" /> Tetap
                            </button>
                          )}
                          {!lockedByOther && dec && !dec.settled_in_excel && (
                            <button
                              type="button"
                              onClick={() => handleUndoDecision(r)}
                              title="Batalkan status cek dan kembalikan ke Belum Dicek"
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-medium text-rose-700 hover:bg-rose-100"
                            >
                              <Undo2 className="h-3 w-3" /> Batalkan
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDetailModal(r)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {lockedByOther ? <Eye className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
                            {lockedByOther ? "Lihat" : "Detail"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          totalItems={total}
          page={safePage}
          pageSize={pageSize}
          pageSizeOptions={[25, 50, 100, 200]}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="usaha"
        />
      </div>

      <Modal
        open={Boolean(activeRow)}
        onClose={() => setActiveRow(null)}
        title={
          activeRow?.nama_komersial && activeRow?.nama_komersial !== activeRow?.nama_usaha
            ? `${activeRow.nama_usaha} (${activeRow.nama_komersial})`
            : activeRow?.nama_usaha || "Detail KBLI"
        }
        subtitle={
          activeRow
            ? `${KBLI_ERROR_LABEL[activeRow.jenis_error] || "Pengecekan KBLI"}${activeRow.excel_row ? ` · Baris ${activeRow.excel_row}` : ""}${activeRow.index1 ? ` · Idx ${activeRow.index1}` : ""}`
            : ""
        }
        maxWidth="max-w-3xl"
        footer={
          activeRow && (() => {
            const footerLocked =
              activeRow.decision && isOwnedByOtherActor(activeRow.decision.updated_by_name, currentActor);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  {activeRow.decision && !activeRow.decision.settled_in_excel && !footerLocked && (
                    <button
                      type="button"
                      onClick={() => handleUndoDecision(activeRow)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-100"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Batalkan Cek
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveRow(null)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {footerLocked ? "Tutup" : "Batal"}
                  </button>
                  {!footerLocked && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSaveDecision(
                          activeRow,
                          finalKbli,
                          finalKat,
                          finalKbli === activeRow.kbli_asal
                            ? "Sudah Verifikasi (Tetap)"
                            : "Sudah Verifikasi (Usulan)",
                          remarkCode,
                          alasan,
                          syncKonf
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-orange-700"
                    >
                      <Check className="h-3.5 w-3.5" /> Simpan Keputusan
                    </button>
                  )}
                </div>
              </div>
            );
          })()
        }
      >
        {activeRow && (() => {
          const modalLockedOwner =
            activeRow.decision && isOwnedByOtherActor(activeRow.decision.updated_by_name, currentActor)
              ? activeRow.decision.updated_by_name
              : "";
          const asalInfo = getMasterKbliItem(activeRow.kbli_asal);
          const finalInfo = getMasterKbliItem(finalKbli);
          const isChanged = Boolean(finalKbli && finalKbli !== activeRow.kbli_asal);

          const genaiFlagBadge = (() => {
            if (activeRow.flag_genai === "SESUAI") {
              return { label: "GenAI: Sesuai", color: "emerald" };
            }
            if (activeRow.flag_genai === "TIDAK_SESUAI") {
              return { label: "GenAI: Tidak Sesuai", color: "rose" };
            }
            if (activeRow.flag_genai === "AMBIGU") {
              return { label: "GenAI: Ambigu", color: "amber" };
            }
            return null;
          })();

          const saranRankByCode = new Map(
            (activeRow.saran || []).map((s) => [String(s.kode || "").trim(), s.rank])
          );

          const quickOptions = [];
          const seenCodes = new Set();
          const pushOption = (kode, kategori, judul, deskripsi, tag) => {
            const cleanKode = String(kode || "").trim();
            if (!cleanKode || seenCodes.has(cleanKode)) return;
            seenCodes.add(cleanKode);
            const master = getMasterKbliItem(cleanKode);
            quickOptions.push({
              kode: cleanKode,
              kategori: kategori || master?.kategori || "",
              judul: judul || master?.judul || "",
              deskripsi: deskripsi || master?.deskripsi || "",
              tag,
            });
          };
          if (activeRow.rec_kbli) {
            const gRank = saranRankByCode.get(String(activeRow.rec_kbli).trim());
            pushOption(
              activeRow.rec_kbli,
              activeRow.rec_kategori,
              activeRow.rec_judul,
              activeRow.rec_deskripsi,
              gRank ? `Rekomendasi Utama · GenAI #${gRank}` : "Rekomendasi Utama"
            );
          }
          if (activeRow.alt_kbli) {
            const gRank = saranRankByCode.get(String(activeRow.alt_kbli).trim());
            pushOption(
              activeRow.alt_kbli,
              activeRow.alt_kategori,
              activeRow.alt_judul,
              "",
              gRank ? `Alternatif · GenAI #${gRank}` : "Alternatif Sistem"
            );
          }
          for (const s of activeRow.saran || []) {
            pushOption(s.kode, s.kategori, s.judul, "", `GenAI #${s.rank}`);
          }

          const buildAutoTemplate = (kode, judul) =>
            formatKbliKonfirmasiDeskripsi({
              rec: activeRow,
              kbliFinal: kode,
              alasan: judul || "",
            });

          const autoTemplateCurrent = buildAutoTemplate(finalKbli, finalInfo?.judul || "");

          const selectCandidate = (kode, kat, judul) => {
            if (modalLockedOwner) return;
            setFinalKbli(kode);
            if (kat) setFinalKat(kat);
            setAlasan(buildAutoTemplate(kode, judul));
          };

          return (
          <div className="space-y-4 text-xs">
            {modalLockedOwner && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                <Lock className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Keputusan baris ini sudah dibuat oleh <b>{modalLockedOwner}</b>. Anda hanya dapat melihat detail tanpa mengubahnya.
                </span>
              </div>
            )}

            {/* 1. Ringkasan Aktivitas & Hasil Analisis GenAI */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Kegiatan Utama</div>
                  <div className="mt-1 text-[13px] font-semibold leading-snug text-slate-900">
                    {activeRow.kegiatan || "-"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Produk / Jasa Utama</div>
                  <div className="mt-1 text-[13px] font-semibold leading-snug text-slate-900">
                    {activeRow.produk || "-"}
                  </div>
                </div>
              </div>

              {(genaiFlagBadge || activeRow.ket_error || activeRow.rec_reason) && (
                <div className="flex flex-wrap items-start gap-2 border-t border-slate-200/80 pt-2.5 text-[11px]">
                  {genaiFlagBadge && (
                    <Badge color={genaiFlagBadge.color}>{genaiFlagBadge.label}</Badge>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5 text-slate-600">
                    {activeRow.ket_error && (
                      <div>
                        <span className="font-semibold text-slate-800">Analisis GenAI: </span>
                        {activeRow.ket_error}
                      </div>
                    )}
                    {activeRow.rec_reason && activeRow.rec_reason !== activeRow.ket_error && (
                      <div className="text-slate-500">
                        <span className="font-semibold text-slate-700">Alasan Saran: </span>
                        {activeRow.rec_reason}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Perbandingan Sebelum -> Sesudah */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {/* Kode Awal */}
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Kode Awal (Petugas)
                    </span>
                    {!modalLockedOwner && activeRow.kbli_asal && finalKbli !== activeRow.kbli_asal && (
                      <button
                        type="button"
                        onClick={() =>
                          selectCandidate(
                            activeRow.kbli_asal,
                            activeRow.kategori_asal || asalInfo?.kategori,
                            asalInfo?.judul || activeRow.judul_asal || ""
                          )
                        }
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Pertahankan Kode Awal
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-sm font-bold text-slate-800">
                      {activeRow.kategori_asal || asalInfo?.kategori || "?"} {activeRow.kbli_asal_raw || "-"}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[13px] font-semibold text-slate-800">
                    {asalInfo?.judul || activeRow.judul_asal || "Kode KBLI tidak valid / belum terdaftar di Master 2025"}
                  </div>
                  {asalInfo?.deskripsi && (
                    <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-slate-500">
                      {asalInfo.deskripsi}
                    </p>
                  )}
                </div>
              </div>

              {/* Pilihan KBLI Akhir */}
              <div
                className={`flex flex-col justify-between rounded-xl border p-3.5 ${
                  isChanged
                    ? "border-emerald-200 bg-emerald-50/40"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <ArrowRight className="h-3 w-3 text-emerald-600" /> Pilihan KBLI Akhir
                    </span>
                    <Badge color={isChanged ? "emerald" : "slate"}>
                      {isChanged ? "Diubah · Konfirmasi Data" : "Tetap Sama"}
                    </Badge>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-sm font-bold ${
                        isChanged ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-800"
                      }`}
                    >
                      {(finalKat || finalInfo?.kategori || "?")} {finalKbli || "-"}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[13px] font-semibold text-slate-900">
                    {finalInfo?.judul || "Pilih dari saran atau cari kode KBLI di bawah"}
                  </div>
                  {finalInfo?.deskripsi && (
                    <div className="mt-1">
                      <p
                        className={`text-[11px] leading-relaxed text-slate-600 ${
                          showFullScope ? "" : "line-clamp-3"
                        }`}
                      >
                        {finalInfo.deskripsi}
                      </p>
                      {finalInfo.deskripsi.length > 160 && (
                        <button
                          type="button"
                          onClick={() => setShowFullScope((v) => !v)}
                          className="mt-1 text-[11px] font-medium text-emerald-700 hover:underline"
                        >
                          {showFullScope ? "Tutup rincian cakupan" : "Baca cakupan lengkap"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Pilihan Cepat dari Rekomendasi (tanpa duplikasi) */}
            {quickOptions.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Pilih Cepat dari Rekomendasi</span>
                  <span className="text-[11px] text-slate-400">
                    Klik salah satu untuk memilih kode KBLI akhir
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {quickOptions.map((opt) => {
                    const active = finalKbli === opt.kode;
                    return (
                      <button
                        key={opt.kode}
                        type="button"
                        disabled={Boolean(modalLockedOwner)}
                        onClick={() => selectCandidate(opt.kode, opt.kategori, opt.judul)}
                        className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left transition disabled:opacity-75 ${
                          active
                            ? "border-orange-600 bg-orange-50/90 ring-1 ring-orange-600"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-mono font-bold ${
                                active ? "text-orange-700" : "text-slate-900"
                              }`}
                            >
                              {opt.kategori} {opt.kode}
                            </span>
                            {opt.tag && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  opt.tag?.startsWith("Rekomendasi Utama")
                                    ? "bg-orange-100 text-orange-700"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {opt.tag}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-[11px] font-medium text-slate-700">
                            {opt.judul || "-"}
                          </div>
                        </div>
                        {active && <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 4. Cari Kode Lain (Bisa Dilipat agar Ringkas) */}
            {!modalLockedOwner && (
              <div className="rounded-xl border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setShowMasterSearch((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <Search className="h-3.5 w-3.5 text-slate-400" />
                    Cari Kode Lain di Master KBLI 2025
                  </span>
                  {showMasterSearch ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                {showMasterSearch && (
                  <div className="space-y-2.5 border-t border-slate-100 p-3.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                      <select
                        value={masterKat}
                        onChange={(e) => setMasterKat(e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-orange-500 sm:col-span-2"
                      >
                        <option value="">Semua Kategori (A–V)</option>
                        {CATEGORY_LIST.map((c) => (
                          <option key={c} value={c}>
                            {c} — {NTB_RATIO_RANGES[c]?.label || c}
                          </option>
                        ))}
                      </select>
                      <div className="relative flex items-center sm:col-span-3">
                        <input
                          type="text"
                          value={masterQuery}
                          onChange={(e) => setMasterQuery(e.target.value)}
                          placeholder="Ketik kode (mis. 49231) atau kata usaha..."
                          className="w-full rounded-lg border border-slate-200 py-2 pl-3 pr-8 outline-none focus:border-orange-500"
                        />
                        {masterQuery && (
                          <button
                            type="button"
                            onClick={() => setMasterQuery("")}
                            title="Bersihkan pencarian"
                            className="absolute right-2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-100">
                      {masterResults.length === 0 ? (
                        <div className="px-3 py-4 text-center text-slate-400">
                          Tidak ditemukan. Coba ubah kategori ke Semua atau ketik kata kunci lebih singkat.
                        </div>
                      ) : (
                        masterResults.map((m) => (
                          <button
                            key={m.kode}
                            type="button"
                            onClick={() => selectCandidate(m.kode, m.kategori, m.judul)}
                            className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-orange-50/50 ${
                              finalKbli === m.kode ? "bg-orange-50/70" : ""
                            }`}
                          >
                            <div className="min-w-0">
                              <div>
                                <span className="font-mono font-semibold text-slate-900">
                                  {m.kategori} {m.kode}
                                </span>{" "}
                                <span className="text-slate-700">— {m.judul}</span>
                              </div>
                              {m.deskripsi && (
                                <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                                  {m.deskripsi}
                                </div>
                              )}
                            </div>
                            <span className="shrink-0 text-[11px] font-semibold text-orange-600">
                              {finalKbli === m.kode ? "Terpilih" : "Pilih"}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 5. Ringkasan Keputusan & Konfirmasi Data */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <div className="font-semibold text-slate-700">Ringkasan Pilihan Akhir</div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">Kategori</label>
                  <div className="flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 px-3 font-mono font-bold uppercase text-slate-700 select-none">
                    {finalKat || finalInfo?.kategori || "-"}
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">KBLI Final</label>
                  <div className="flex h-9 items-center rounded-lg border border-slate-200 bg-slate-100 px-3 font-mono font-bold text-slate-800 select-none">
                    {finalKbli || "-"}
                  </div>
                </div>
                <div className="sm:col-span-7">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Deskripsi Usulan (Kolom M Konfirmasi Data)
                  </label>

                  {!isChanged ? (
                    <div className="flex min-h-9 items-center rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] text-slate-500">
                      Kode tetap sama — tidak masuk Draft Konfirmasi Data.
                    </div>
                  ) : (
                    <div className="flex min-h-9 items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
                      <span className="truncate font-medium">{alasan || autoTemplateCurrent}</span>
                    </div>
                  )}
                </div>
              </div>

              {isChanged && (
                <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    disabled={Boolean(modalLockedOwner)}
                    checked={syncKonf}
                    onChange={(e) => setSyncKonf(e.target.checked)}
                  />
                  <span>Otomatis masukkan ke Draft Konfirmasi Data</span>
                </label>
              )}
            </div>
          </div>
          );
        })()}
      </Modal>
    </div>
  );
}
