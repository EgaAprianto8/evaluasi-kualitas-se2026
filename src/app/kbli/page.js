"use client";

import { useMemo, useState } from "react";
import { Check, Edit3, ExternalLink, Eye, Search, Lock, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { NTB_RATIO_RANGES } from "@/lib/engines/constants";
import { inferPreferredCategory, searchMasterKbli } from "@/lib/engines/kbliMaster";
import { fmtRelativeAge, fmtWib, KBLI_ERROR_LABEL, KBLI_TIER_LABEL } from "@/lib/formatters";
import { countKbliReviewTabs, filterAndSortKbliRows, isOwnedByOtherActor } from "@/lib/syncState";
import Badge from "@/components/Badge";
import Modal from "@/components/Modal";
import TablePagination from "@/components/TablePagination";

const CATEGORY_LIST = "ABCDEFGHIJKLMNOPQRSTUV".split("");

const REVIEW_TABS = [
  { key: "PENDING", label: "Belum Dicek", activeCls: "bg-orange-600 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "MY_REVIEWED", label: "Sudah Saya Cek", activeCls: "bg-emerald-600 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "REVIEWED", label: "Sudah Dicek Tim", activeCls: "bg-slate-900 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "CHANGED", label: "Hanya yang Diubah", activeCls: "bg-blue-600 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
  { key: "", label: "Semua", activeCls: "bg-slate-800 text-white shadow-sm", badgeCls: "bg-white/20 text-white" },
];

export default function KbliPage() {
  const {
    summary,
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

  const allRecords = summary?.datasets?.kbliRecords || [];
  const currentActor = summary?.actor_name || "";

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

  const filtered = useMemo(
    () =>
      filterAndSortKbliRows({
        records: baseFiltered,
        reviewStatus,
        sortMode,
        currentActor,
      }),
    [baseFiltered, reviewStatus, sortMode, currentActor]
  );

  const hiddenByReviewStatusCount = reviewStatus && filtered.length === 0 ? baseFiltered.length : 0;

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
      if (rec.decision) canUndo.push(rec.row_key);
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
    setFinalKbli(dec?.kbli_final || row.rec_kbli || row.kbli_asal || "");
    setFinalKat(dec?.kategori_final || row.rec_kategori || row.kategori_asal || "");
    setRemarkCode(dec?.remark_code || "#DC_01");
    setAlasan(dec?.alasan || row.rec_judul || row.rec_reason || "");
    setSyncKonf(dec ? Boolean(dec.sync_konfirmasi) : true);
    setMasterKat(autoKat);
    setMasterQuery([row.kegiatan, row.produk].filter(Boolean).join(" ") || row.nama_usaha || "");
  };

  const remarkMap = summary?.constants?.remark_codes || {};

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
          Progres Tim: <b className="text-slate-900">{summary?.kbli?.reviewed_in_session || 0}</b> /{" "}
          {summary?.kbli?.total || 0} usaha
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Status pemeriksaan KBLI">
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

          {(reviewStatus === "MY_REVIEWED" || reviewStatus === "REVIEWED" || reviewStatus === "CHANGED") &&
            sortMode === "AUTO" && (
              <span className="text-[11px] font-medium text-emerald-700">
                Terbaru dikerjakan ditampilkan paling atas
              </span>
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
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    <div>Belum ada data KBLI yang dimuat di database.</div>
                    <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700">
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
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    <div>Tidak ada usaha yang cocok dengan filter status saat ini.</div>
                    {hiddenByReviewStatusCount > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-xs">
                        <span className="text-slate-600">
                          Ditemukan <b>{hiddenByReviewStatusCount}</b> usaha cocok pada status cek lainnya (Sudah Dicek / Milik Saya / Diubah).
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewStatus("");
                            setPage(1);
                          }}
                          className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          Tampilkan Semua Status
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
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              {dec.kbli_final === r.kbli_asal
                                ? "Tetap"
                                : `${dec.kategori_final} ${dec.kbli_final}`}
                            </span>
                            {dec.updated_by_name && (
                              <div
                                className="inline-flex flex-wrap items-center gap-1 text-[10px] text-slate-400"
                                title={dec.updated_at ? fmtWib(dec.updated_at) : undefined}
                              >
                                {lockedByOther && <Lock className="h-2.5 w-2.5 text-amber-600" />}
                                <span>
                                  Oleh: {dec.updated_by_name}
                                  {lockedByOther ? " (Terkunci)" : ""}
                                  {dec.updated_at ? ` · ${fmtRelativeAge(dec.updated_at)}` : ""}
                                </span>
                              </div>
                            )}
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
                          {!lockedByOther && dec && (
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
        subtitle={`Kode Awal: ${activeRow?.kategori_asal || "?"} ${activeRow?.kbli_asal_raw || "-"}`}
        maxWidth="max-w-3xl"
      >
        {activeRow && (() => {
          const modalLockedOwner =
            activeRow.decision && isOwnedByOtherActor(activeRow.decision.updated_by_name, currentActor)
              ? activeRow.decision.updated_by_name
              : "";
          return (
          <div className="space-y-5 text-xs">
            {modalLockedOwner && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                <Lock className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Keputusan baris ini sudah dibuat oleh <b>{modalLockedOwner}</b>. Anda hanya dapat melihat detail tanpa akses mengubah atau membatalkannya.
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-medium text-slate-400">Kegiatan Utama</div>
                <div className="mt-0.5 font-medium text-slate-800">{activeRow.kegiatan || "-"}</div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-400">Produk Utama</div>
                <div className="mt-0.5 font-medium text-slate-800">{activeRow.produk || "-"}</div>
              </div>
              {activeRow.ket_error && (
                <div className="text-amber-800 sm:col-span-2">
                  <span className="font-semibold">Catatan: </span>
                  {activeRow.ket_error}
                </div>
              )}
              {activeRow.rec_kbli && (
                <div className="rounded-lg border border-orange-200 bg-orange-50/70 p-2.5 sm:col-span-2">
                  <div className="font-semibold text-orange-800">
                    Saran Utama Aplikasi:{" "}
                    <span className="font-mono">
                      {activeRow.rec_kategori} {activeRow.rec_kbli}
                    </span>{" "}
                    — {activeRow.rec_judul}
                  </div>
                  {activeRow.rec_reason && (
                    <div className="mt-0.5 text-[11px] text-orange-700">{activeRow.rec_reason}</div>
                  )}
                  {activeRow.rec_deskripsi && (
                    <div className="mt-1 line-clamp-3 text-[11px] text-slate-600">{activeRow.rec_deskripsi}</div>
                  )}
                </div>
              )}
                  {activeRow.alt_kbli && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 sm:col-span-2">
                  <div>
                    <div className="font-semibold text-blue-900">
                      Alternatif Sistem Lokal:{" "}
                      <span className="font-mono">
                        {activeRow.alt_kategori} {activeRow.alt_kbli}
                      </span>{" "}
                      — {activeRow.alt_judul}
                    </div>
                    {activeRow.alt_reason && (
                      <div className="mt-0.5 text-[11px] text-blue-700">{activeRow.alt_reason}</div>
                    )}
                  </div>
                  {!modalLockedOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        setFinalKbli(activeRow.alt_kbli);
                        if (activeRow.alt_kategori) setFinalKat(activeRow.alt_kategori);
                        if (!alasan) setAlasan(activeRow.alt_judul || activeRow.alt_reason);
                      }}
                      className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-700"
                    >
                      Pakai Alternatif Ini
                    </button>
                  )}
                </div>
              )}
            </div>

            {activeRow.saran?.length > 0 && (
              <div>
                <div className="mb-2 font-semibold text-slate-700">Pilihan Saran dari Data</div>
                <div className="flex flex-wrap gap-2">
                  {activeRow.saran.map((s) => (
                    <button
                      key={s.rank}
                      type="button"
                      disabled={Boolean(modalLockedOwner)}
                      onClick={() => {
                        if (modalLockedOwner) return;
                        setFinalKbli(s.kode);
                        if (s.kategori) setFinalKat(s.kategori);
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-left transition disabled:opacity-75 ${
                        finalKbli === s.kode
                          ? "border-orange-600 bg-orange-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span className="font-mono font-semibold">
                        {s.kategori} {s.kode}
                      </span>{" "}
                      — {s.judul}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!modalLockedOwner && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-slate-700">Cari Kode di Master KBLI 2025</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMasterKat("")}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                      masterKat === ""
                        ? "border-orange-600 bg-orange-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    Semua Kategori
                  </button>
                  {suggestedKat && NTB_RATIO_RANGES[suggestedKat] && (
                    <button
                      type="button"
                      onClick={() => setMasterKat(suggestedKat)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        masterKat === suggestedKat
                          ? "border-orange-600 bg-orange-600 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {suggestedKat} · {NTB_RATIO_RANGES[suggestedKat].label.split(";")[0]}
                    </button>
                  )}
                </div>
              </div>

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
                <div className="flex gap-1.5 sm:col-span-3">
                  <input
                    type="text"
                    value={masterQuery}
                    onChange={(e) => setMasterQuery(e.target.value)}
                    placeholder="Ketik kode (mis. 4777) atau kata (mis. oksigen, perdagangan)..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-orange-500"
                  />
                  {masterQuery && (
                    <button
                      type="button"
                      onClick={() => setMasterQuery("")}
                      className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] text-slate-500 hover:bg-slate-50"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-100">
                {masterResults.length === 0 ? (
                  <div className="px-3 py-4 text-center text-slate-400">
                    Tidak ada hasil untuk kata ini. Coba ubah kategori ke Semua atau ketik kode KBLI (mis. 4777).
                  </div>
                ) : (
                  masterResults.map((m) => (
                    <button
                      key={m.kode}
                      type="button"
                      onClick={() => {
                        setFinalKbli(m.kode);
                        setFinalKat(m.kategori);
                      }}
                      className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-orange-50/50"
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
                      <span className="shrink-0 text-[11px] font-semibold text-orange-600">Pilih</span>
                    </button>
                  ))
                )}
              </div>
            </div>
            )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Kategori Final</label>
                <input
                  type="text"
                  maxLength={1}
                  disabled={Boolean(modalLockedOwner)}
                  value={finalKat}
                  onChange={(e) => setFinalKat(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase outline-none focus:border-slate-400 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">KBLI Final (5 digit)</label>
                <input
                  type="text"
                  maxLength={5}
                  disabled={Boolean(modalLockedOwner)}
                  value={finalKbli}
                  onChange={(e) => setFinalKbli(e.target.value.trim())}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono outline-none focus:border-slate-400 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Kode Remark</label>
                <select
                  disabled={Boolean(modalLockedOwner)}
                  value={remarkCode}
                  onChange={(e) => setRemarkCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 outline-none disabled:bg-slate-50 disabled:text-slate-500"
                >
                  {Object.entries(remarkMap).map(([code, desc]) => (
                    <option key={code} value={code}>
                      {code} — {desc}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">Keterangan Singkat</label>
              <input
                type="text"
                disabled={Boolean(modalLockedOwner)}
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                placeholder="Alasan perubahan KBLI..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-slate-400 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-4">
                <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    disabled={Boolean(modalLockedOwner)}
                    checked={syncKonf}
                    onChange={(e) => setSyncKonf(e.target.checked)}
                  />
                  <span>Otomatis masukkan ke Konfirmasi Data</span>
                </label>
                {activeRow.link_fasih && (
                  <a
                    href={activeRow.link_fasih}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                  >
                    Buka FASIH <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="flex gap-2">
                {activeRow.decision && !modalLockedOwner && (
                  <button
                    type="button"
                    onClick={() => handleUndoDecision(activeRow)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <Undo2 className="h-3.5 w-3.5" /> Batalkan Cek Ini
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveRow(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {modalLockedOwner ? "Tutup" : "Batal"}
                </button>
                {!modalLockedOwner && (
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
                    className="rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700"
                  >
                    Simpan Keputusan
                  </button>
                )}
              </div>
            </div>
          </div>
          );
        })()}
      </Modal>
    </div>
  );
}
