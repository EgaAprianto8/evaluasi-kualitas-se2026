"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { isOwnedByOtherActor } from "@/lib/syncState";
import { NTB_RATIO_RANGES } from "@/lib/engines/constants";
import { fmtCompactRp, fmtPct, fmtRelativeAge, fmtRp, fmtWib, NTB_FLAG_LABEL } from "@/lib/formatters";
import { buildEkstrimVariableDeskripsi, getChangedSuggestionVars } from "@/lib/engines/ntbEkstrimEngine";
import Badge from "@/components/Badge";
import FormattedNumberInput from "@/components/FormattedNumberInput";
import IpasRequestModal from "@/components/IpasRequestModal";
import { TableRowsSkeleton } from "@/components/LoadingSkeleton";
import Modal from "@/components/Modal";
import TablePagination from "@/components/TablePagination";

const EKSTRIM_EDIT_ROWS = [
  { group: "Tenaga Kerja", key: "tk_laki", stdKey: "tk_laki", label: "Pekerja Laki-laki", unit: "orang" },
  { group: "Tenaga Kerja", key: "tk_pr", stdKey: "tk_pr", label: "Pekerja Perempuan", unit: "orang" },
  { group: "Tenaga Kerja", key: "total_tk_jk", stdKey: "tk_total", label: "Total Pekerja (L + P)", unit: "orang" },
  { group: "Pendapatan", key: "pendapatan_utama_tahun", stdKey: "pendapatan_utama", label: "Pendapatan Utama / Penjualan", unit: "Rp" },
  { group: "Pendapatan", key: "pendapatan_lain_tahun", stdKey: "pendapatan_lain", label: "Pendapatan Lainnya", unit: "Rp" },
  { group: "Rincian Pengeluaran", key: "biaya_pembelian_tahun", stdKey: "biaya_pembelian", label: "Biaya Pembelian Barang Dagangan", unit: "Rp" },
  { group: "Rincian Pengeluaran", key: "biaya_produksi_tahun", stdKey: "biaya_produksi", label: "Biaya Produksi", unit: "Rp" },
  { group: "Rincian Pengeluaran", key: "biaya_operasional_tahun", stdKey: "operasional", label: "Biaya Operasional", unit: "Rp" },
  { group: "Rincian Pengeluaran", key: "biaya_non_operasional_tahun", stdKey: "non_operasional", label: "Biaya Non-Operasional", unit: "Rp" },
  { group: "Rincian Pengeluaran", key: "biaya_upah_tahun", stdKey: "upah", label: "Upah & Gaji Pekerja", unit: "Rp" },
  { group: "Aset", key: "total_aset_tahun", stdKey: "total_aset", label: "Total Nilai Aset", unit: "Rp" },
];

const SHORT_ISSUE_RULES = [
  { key: "NTB_NEG", pattern: /nilai tambah \(ntb\) negatif/i, label: "NTB Negatif", tone: "rose" },
  { key: "PENG_GT_PEND", pattern: /pengeluaran melebihi total pendapatan/i, label: "Pengeluaran >= Pendapatan", tone: "rose" },
  { key: "TK_EKSTRIM", pattern: /jumlah pekerja tidak wajar/i, label: "Pekerja Ekstrem", tone: "rose" },
  { key: "PROD_GT_BELI", pattern: /biaya produksi lebih besar/i, label: "Prod > Beli (G)", tone: "amber" },
  { key: "RASIO_COGS", pattern: /porsi pembelian barang/i, label: "Rasio COGS", tone: "amber" },
  { key: "RASIO_NTB", pattern: /proporsi nilai tambah/i, label: "Rasio NTB", tone: "amber" },
  { key: "RASIO_ASET", pattern: /proporsi nilai aset/i, label: "Rasio Aset", tone: "amber" },
  { key: "UPAH_TK0", pattern: /pekerja bernilai 0/i, label: "Upah > 0, TK = 0", tone: "rose" },
  { key: "RASIO_UPAH", pattern: /proporsi biaya upah/i, label: "Rasio Upah", tone: "amber" },
  { key: "MBG_RATIO", pattern: /katering perlu dicek/i, label: "Margin Katering", tone: "indigo" },
  { key: "SPAM_9", pattern: /angka 9 berulang/i, label: "Angka 999...", tone: "rose" },
];

function summarizeIssueBadge(issueText) {
  const txt = String(issueText || "");
  for (const rule of SHORT_ISSUE_RULES) {
    if (rule.pattern.test(txt)) return rule;
  }
  return { key: "OTHER", label: txt, tone: "amber" };
}

const SHORT_VAR_LABELS = {
  tk_laki: "Tenaga Kerja",
  tk_pr: "Tenaga Kerja",
  tk_total: "Tenaga Kerja",
  pendapatan_utama: "Pend. Utama",
  pendapatan_lain: "Pend. Lain",
  biaya_pembelian: "Biaya Beli",
  biaya_produksi: "Biaya Prod",
  operasional: "Biaya Ops",
  non_operasional: "Non-Ops",
  upah: "Upah",
  total_aset: "Total Aset",
};

function summarizeChangedVarLabels(varKeys = []) {
  return Array.from(new Set(varKeys.map((k) => SHORT_VAR_LABELS[k] || k)));
}

const ISSUE_PILL_CLS = {
  rose: "border-rose-200 bg-rose-50 text-rose-700",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  indigo: "border-indigo-200 bg-indigo-50 text-indigo-700",
  slate: "border-slate-200 bg-slate-100 text-slate-700",
};

function formatSkalaLabel(skalaRaw) {
  const s = String(skalaRaw || "").trim();
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

const EKS_STATUS_TABS = [
  { key: "", label: "Semua", activeCls: "bg-slate-800 text-white shadow-sm" },
  { key: "PENDING", label: "Belum Dicek", activeCls: "bg-orange-600 text-white shadow-sm" },
  { key: "MY_DRAFT", label: "Sudah Saya Cek", activeCls: "bg-emerald-600 text-white shadow-sm" },
  { key: "TEAM_DONE", label: "Sudah Dicek Tim", activeCls: "bg-slate-900 text-white shadow-sm" },
  { key: "MANUAL_UB", label: "Khusus UB (Manual)", activeCls: "bg-indigo-600 text-white shadow-sm" },
];

function computeNtbDisplayMetrics(it) {
  if (!it) return null;
  const outVal =
    it.kategori === "G"
      ? Math.max(0, (it.pendapatan_utama || 0) - (it.biaya_pembelian || 0))
      : Math.max(0, it.pendapatan_utama || 0);
  const origNtbRatio = outVal > 0 ? it.ntb / outVal : it.ntb < 0 ? -1 : 0;
  const refRange = NTB_RATIO_RANGES[it.kategori] || null;
  const ratioInRef = Boolean(
    refRange &&
      outVal > 0 &&
      origNtbRatio >= refRange.min - 0.05 &&
      origNtbRatio <= refRange.max + 0.05
  );
  const hasSqlAggregateGap = it.ntb < 0 && Number(it.suggestion?.audit?.ntb_fasih ?? -1) >= 0;
  return { outVal, origNtbRatio, refRange, ratioInRef, hasSqlAggregateGap };
}

function buildFormFromRecord(rec = {}, sourceObj = null) {
  const src = sourceObj || rec;
  return {
    kategori: rec.kategori || src.kategori || "G",
    kbli_akhir: rec.kbli_akhir || src.kbli_akhir || "",
    skala_usaha: rec.skala_usaha || src.skala_usaha || "",
    ub_umkm: rec.ub_umkm || src.ub_umkm || "",
    badan_usaha_value: rec.badan_usaha_value || src.badan_usaha_value || "",
    nama_usaha: rec.nama_usaha || src.nama_usaha || "",
    tk_laki: Math.max(0, Math.trunc(Number(src.tk_laki ?? rec.tk_laki ?? 0))),
    tk_pr: Math.max(0, Math.trunc(Number(src.tk_pr ?? rec.tk_pr ?? 0))),
    total_tk_jk: Math.max(0, Math.trunc(Number(src.total_tk_jk ?? rec.total_tk_jk ?? 0))),
    pendapatan_utama_tahun: Math.round(Number(src.pendapatan_utama_tahun ?? rec.pendapatan_utama_tahun ?? 0)),
    pendapatan_lain_tahun: Math.round(Number(src.pendapatan_lain_tahun ?? rec.pendapatan_lain_tahun ?? 0)),
    biaya_upah_tahun: Math.round(Number(src.biaya_upah_tahun ?? rec.biaya_upah_tahun ?? 0)),
    biaya_produksi_tahun: Math.round(Number(src.biaya_produksi_tahun ?? rec.biaya_produksi_tahun ?? 0)),
    biaya_pembelian_tahun: Math.round(Number(src.biaya_pembelian_tahun ?? rec.biaya_pembelian_tahun ?? 0)),
    biaya_operasional_tahun: Math.round(Number(src.biaya_operasional_tahun ?? rec.biaya_operasional_tahun ?? 0)),
    biaya_non_operasional_tahun: Math.round(Number(src.biaya_non_operasional_tahun ?? rec.biaya_non_operasional_tahun ?? 0)),
    total_aset_tahun: Math.round(Number(src.total_aset_tahun ?? rec.total_aset_tahun ?? 0)),
  };
}

function RatioPill({ label, valuePct, minPct, maxPct, tone = "emerald", statusText = "Sesuai" }) {
  const pillClass =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "amber"
        ? "bg-amber-50 text-amber-800"
        : "bg-rose-50 text-rose-700";
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">{label}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${pillClass}`}>{statusText}</span>
      </div>
      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">{valuePct}</div>
      <div className="text-[11px] text-slate-400">
        Acuan: {minPct === maxPct ? minPct : `${minPct} – ${maxPct}`}
      </div>
    </div>
  );
}

function evaluateRatioStatuses(audit, upahVal = 0) {
  if (!audit) return null;
  const hasOut = Number(audit.output_fasih || 0) > 0;
  const ntbInRange =
    hasOut && audit.ratio_ntb >= (audit.ref_min || 0) - 0.05 && audit.ratio_ntb <= (audit.ref_max || 0) + 0.05;
  const cogsInRange = audit.ratio_cogs >= 0.55 && audit.ratio_cogs <= 0.9;
  const asetInRange = hasOut && audit.ratio_aset >= 0.2 && audit.ratio_aset <= 0.4;
  const upahInRange = audit.ratio_upah >= 0.4 && audit.ratio_upah <= 0.6;
  const mbgInRange = audit.ratio_mbg >= 1.15 && audit.ratio_mbg <= 1.2;

  const exemptionTag = audit.is_special
    ? "Sektor Khusus (Dipertahankan)"
    : audit.is_large_corporate
      ? "UB/Besar (Dipertahankan)"
      : "Perputaran Tinggi (Dipertahankan)";

  const ntbBadge = ntbInRange
    ? { label: "Sesuai", cardShort: "Sesuai", tone: "emerald", strictOk: true }
    : audit.is_special
      ? { label: "Di luar acuan · Sektor Khusus (Dipertahankan)", cardShort: "Sektor Khusus (Dipertahankan)", tone: "amber", strictOk: false }
      : { label: "Di luar acuan", cardShort: "Di luar acuan", tone: "rose", strictOk: false };

  const asetBadge = asetInRange
    ? { label: "Sesuai", cardShort: "Sesuai", tone: "emerald", strictOk: true }
    : audit.skip_asset_ratio
      ? { label: `Di luar acuan · ${exemptionTag}`, cardShort: "Dipertahankan", tone: "amber", strictOk: false }
      : { label: "Di luar 20%–40%", cardShort: "Di luar 20%–40%", tone: "rose", strictOk: false };

  const upahBadge = upahInRange
    ? { label: "Sesuai", cardShort: "Sesuai", tone: "emerald", strictOk: true }
    : audit.skip_mikro_ratio
      ? { label: `Di luar acuan · ${exemptionTag}`, cardShort: "Dipertahankan", tone: "amber", strictOk: false }
      : { label: "Di luar 40%–60%", cardShort: "Di luar 40%–60%", tone: "rose", strictOk: false };

  const cogsBadge = cogsInRange
    ? { label: "Sesuai", cardShort: "Sesuai", tone: "emerald", strictOk: true }
    : { label: "Di luar 55%–90%", cardShort: "Di luar 55%–90%", tone: "rose", strictOk: false };

  const mbgBadge = mbgInRange
    ? { label: "Sesuai", cardShort: "Sesuai", tone: "emerald", strictOk: true }
    : { label: "Di luar 115%–120%", cardShort: "Di luar 115%–120%", tone: "rose", strictOk: false };

  const allStrictOk = audit.is_mbg
    ? mbgBadge.strictOk
    : ntbBadge.strictOk &&
      asetBadge.strictOk &&
      (audit.ratio_cogs > 0 ? cogsBadge.strictOk : true) &&
      (Number(upahVal || 0) > 0 ? upahBadge.strictOk : true);

  return { ntbBadge, asetBadge, upahBadge, cogsBadge, mbgBadge, allStrictOk };
}

function RatioSummaryGrid({ audit, upahVal = 0 }) {
  const st = evaluateRatioStatuses(audit, upahVal);
  if (!audit || !st) return null;
  const isMbg = Boolean(audit.is_mbg);
  const isSpecial = Boolean(audit.is_special);
  const isLargeCorporate = Boolean(audit.is_large_corporate);

  if (isMbg) {
    return (
      <div className="space-y-2 border-t border-emerald-200/70 pt-3">
        <div className="font-semibold text-slate-800">
          Persentase Rasio Hasil vs Aturan Khusus MBG / SPPG (KBLI 56290)
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <RatioPill
            label="Pendapatan / Total Biaya (Syarat Resmi 56290)"
            valuePct={fmtPct(audit.ratio_mbg)}
            minPct="115,0%"
            maxPct="120,0%"
            tone={st.mbgBadge.tone}
            statusText={st.mbgBadge.label}
          />
        </div>
        <p className="text-[11px] text-slate-600">
          Khusus KBLI <span className="font-mono font-semibold">56290</span>, evaluasi resmi hanya mensyaratkan perbandingan{" "}
          <b>Pendapatan / Total Biaya (115%–120%)</b> dengan rincian biaya dan aset tetap dipertahankan asli.{" "}
          <span className="text-slate-500">
            (Info angka saat ini: NTB/Output {fmtPct(audit.ratio_ntb)} · Output/Aset {fmtPct(audit.ratio_aset)}).
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t border-emerald-200/70 pt-3">
      <div className="font-semibold text-slate-800">
        Persentase Rasio Hasil vs Syarat Sektor ({audit.ref_label || "-"})
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <RatioPill
          label="NTB / Output"
          valuePct={fmtPct(audit.ratio_ntb)}
          minPct={fmtPct(Math.max(0, (audit.ref_min || 0) - 0.05))}
          maxPct={fmtPct((audit.ref_max || 0) + 0.05)}
          tone={st.ntbBadge.tone}
          statusText={st.ntbBadge.label}
        />
        {audit.ratio_cogs > 0 && (
          <RatioPill
            label="Pembelian / Omzet (COGS)"
            valuePct={fmtPct(audit.ratio_cogs)}
            minPct="55,0%"
            maxPct="90,0%"
            tone={st.cogsBadge.tone}
            statusText={st.cogsBadge.label}
          />
        )}
        <RatioPill
          label="Output / Total Aset"
          valuePct={fmtPct(audit.ratio_aset)}
          minPct="20,0%"
          maxPct="40,0%"
          tone={st.asetBadge.tone}
          statusText={st.asetBadge.label}
        />
        {upahVal > 0 && (
          <RatioPill
            label="Upah / NTB"
            valuePct={fmtPct(audit.ratio_upah)}
            minPct="40,0%"
            maxPct="60,0%"
            tone={st.upahBadge.tone}
            statusText={st.upahBadge.label}
          />
        )}
      </div>
      {(isSpecial || isLargeCorporate) && (
        <p className="text-[11px] text-slate-600">
          {isLargeCorporate
            ? "Usaha Skala Besar / Badan Usaha (UB / Instansi): rasio di luar acuan mikro (20%–40% / 40%–60%) ditandai apa adanya dan tetap dipertahankan agar pembukuan tidak berubah ekstrim."
            : (
              <>
                Catatan Sektor Khusus (<span className="font-mono font-semibold">N, S, L, T, J, H</span> / sub{" "}
                <span className="font-mono font-semibold">C16</span>): nilai aset &amp; upah asli tetap dipertahankan selama usaha tidak mengalami NTB negatif/rugi.
              </>
            )}
        </p>
      )}
    </div>
  );
}

export default function NtbEkstrimPage() {
  const {
    summary,
    loading,
    addIpasDraft,
    addIpasDraftsBatch,
    runEkstrimSimulation,
    auditEkstrimMetrics,
    upsertKonfirmasiDraftsBatch,
    appendMicrodataFile,
    deleteIpasResultFile,
    loadSingleSlotFile,
  } = useSession();
  const [subTab, setSubTab] = useState("ntb");

  // Filter & pagination Tab 1: Rekap KBLI NTB
  const [ntbQ, setNtbQ] = useState("");
  const [ntbKatFilter, setNtbKatFilter] = useState("");
  const [ntbKbliFilter, setNtbKbliFilter] = useState("");
  const [ntbFlagFilter, setNtbFlagFilter] = useState("");
  const [onlyMinus, setOnlyMinus] = useState(true);
  const [ntbPage, setNtbPage] = useState(1);
  const [ntbPageSize, setNtbPageSize] = useState(50);
  const [rekapDetail, setRekapDetail] = useState(null);
  const [ipasModalTarget, setIpasModalTarget] = useState(null);
  const [selectedNtbKeys, setSelectedNtbKeys] = useState(() => new Set());
  const [ntbBatchBusy, setNtbBatchBusy] = useState(false);

  // Filter & pagination Tab 2: Per Usaha (Ekstrim & Balasan IPAS)
  const [eksStatusTab, setEksStatusTab] = useState("");
  const [eksQ, setEksQ] = useState("");
  const [eksKatFilter, setEksKatFilter] = useState("");
  const [eksKbliFilter, setEksKbliFilter] = useState("");
  const [eksUbFilter, setEksUbFilter] = useState("");
  const [eksAnomalyFilter, setEksAnomalyFilter] = useState("");
  const [eksSourceFilter, setEksSourceFilter] = useState("");
  const [eksPage, setEksPage] = useState(1);
  const [eksPageSize, setEksPageSize] = useState(50);

  // Modal edit saran per usaha (Tab 2)
  const [activeRec, setActiveRec] = useState(null);
  const [form, setForm] = useState(null);
  const [remarkCode, setRemarkCode] = useState("#DC_04");
  const [alasan, setAlasan] = useState("");
  const [modalNoteByVar, setModalNoteByVar] = useState({});
  const [forceFullAudit, setForceFullAudit] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("tab") === "ekstrim") setSubTab("ekstrim");
    }
  }, []);

  const allNtbItems = summary?.datasets?.ntbItems || [];
  const allEksItems = summary?.datasets?.ekstrimRecords || [];
  const ipasResultFiles = summary?.datasets?.ipasResultFiles || [];
  const ipasDrafts = summary?.datasets?.ipasDrafts || [];
  const ipasExisting = summary?.datasets?.ipasExisting || [];

  const queuedIpasLookup = useMemo(() => {
    const rules = new Set();
    const kblis = new Set();
    const recordEntry = (row) => {
      if (!row) return;
      if (row.rule) rules.add(String(row.rule).trim());
      const combined = `${row.rule || ""} ${row.deskripsi || ""}`;
      for (const m of combined.matchAll(/\bKBLI\s+(\d{5})\b/gi)) {
        kblis.add(m[1]);
      }
    };
    for (const d of ipasDrafts) recordEntry(d);
    for (const e of ipasExisting) if (e?.satker === "3206") recordEntry(e);
    return { rules, kblis };
  }, [ipasDrafts, ipasExisting]);

  const isNtbQueued = useMemo(
    () => (it) =>
      queuedIpasLookup.rules.has(String(it?.ipas_rule || "").trim()) ||
      (Boolean(it?.kbli) && queuedIpasLookup.kblis.has(String(it.kbli).trim())),
    [queuedIpasLookup]
  );

  const ntbCategoryOptions = useMemo(() => {
    const map = new Map();
    for (const it of allNtbItems) {
      const cat = it.kategori || "";
      if (!cat) continue;
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allNtbItems]);

  const ntbKbliOptions = useMemo(() => {
    const list = [];
    for (const it of allNtbItems) {
      if (onlyMinus && it.ntb >= 0) continue;
      if (ntbKatFilter && it.kategori !== ntbKatFilter) continue;
      if (it.kbli) list.push({ kode: it.kbli, judul: it.judul || "", n: it.n_usaha || 0 });
    }
    return list.sort((a, b) => a.kode.localeCompare(b.kode));
  }, [allNtbItems, onlyMinus, ntbKatFilter]);

  const ntbItems = useMemo(() => {
    const ql = ntbQ.trim().toLowerCase();
    return allNtbItems.filter((it) => {
      if (onlyMinus && it.ntb >= 0) return false;
      if (ntbKatFilter && it.kategori !== ntbKatFilter) return false;
      if (ntbKbliFilter && it.kbli !== ntbKbliFilter) return false;
      if (ntbFlagFilter === "IPAS_QUEUED" && !isNtbQueued(it)) return false;
      if (ntbFlagFilter === "IPAS_NOT_QUEUED" && isNtbQueued(it)) return false;
      if (
        ntbFlagFilter &&
        ntbFlagFilter !== "IPAS_QUEUED" &&
        ntbFlagFilter !== "IPAS_NOT_QUEUED" &&
        !(it.flags || []).includes(ntbFlagFilter)
      ) {
        return false;
      }
      if (ql && !`${it.kbli} ${it.kategori} ${it.judul}`.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [allNtbItems, ntbQ, ntbKatFilter, ntbKbliFilter, ntbFlagFilter, onlyMinus, isNtbQueued]);

  const ntbTotalPages = Math.max(1, Math.ceil(ntbItems.length / Math.max(1, ntbPageSize)));
  const safeNtbPage = Math.min(ntbPage, ntbTotalPages);
  const pagedNtbItems = ntbItems.slice((safeNtbPage - 1) * ntbPageSize, safeNtbPage * ntbPageSize);

  const ntbPageSelectableKeys = useMemo(
    () =>
      pagedNtbItems
        .filter((it) => !isNtbQueued(it))
        .map((it) => it.row_key || it.kbli),
    [pagedNtbItems, isNtbQueued]
  );
  const allNtbOnPageSelected =
    ntbPageSelectableKeys.length > 0 && ntbPageSelectableKeys.every((k) => selectedNtbKeys.has(k));

  const toggleNtbSelection = (key) => {
    setSelectedNtbKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectNtbPage = () => {
    setSelectedNtbKeys((prev) => {
      const next = new Set(prev);
      if (allNtbOnPageSelected) {
        for (const k of ntbPageSelectableKeys) next.delete(k);
      } else {
        for (const k of ntbPageSelectableKeys) next.add(k);
      }
      return next;
    });
  };

  const currentActor = String(summary?.actor_name || "").trim().toLowerCase();

  const eksTabCounts = useMemo(() => {
    const counts = { "": allEksItems.length, PENDING: 0, MY_DRAFT: 0, TEAM_DONE: 0, MANUAL_UB: 0 };
    for (const r of allEksItems) {
      const isUb = String(r.ub_umkm || "UMKM").toUpperCase() === "UB";
      const isDone = Boolean(r.in_konfirmasi_drafts || r.already_in_konfirmasi_excel);
      const owners = (r.draft_owners || []).map((o) => String(o || "").trim().toLowerCase());
      const isMine = Boolean(r.in_konfirmasi_drafts && currentActor && owners.includes(currentActor));
      if (isDone) counts.TEAM_DONE += 1;
      else counts.PENDING += 1;
      if (isMine) counts.MY_DRAFT += 1;
      if (isUb) counts.MANUAL_UB += 1;
    }
    return counts;
  }, [allEksItems, currentActor]);

  const eksKbliOptions = useMemo(() => {
    const counts = new Map();
    for (const r of allEksItems) {
      if (eksKatFilter && r.kategori !== eksKatFilter) continue;
      if (r.kbli_akhir) counts.set(r.kbli_akhir, (counts.get(r.kbli_akhir) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([kode, count]) => ({ kode, count }));
  }, [allEksItems, eksKatFilter]);

  const eksItems = useMemo(() => {
    const ql = eksQ.trim().toLowerCase();
    return allEksItems.filter((r) => {
      const isUb = String(r.ub_umkm || "UMKM").toUpperCase() === "UB";
      const changed = isUb ? [] : getChangedSuggestionVars(r, r.suggestion);
      const isDone = Boolean(r.in_konfirmasi_drafts || r.already_in_konfirmasi_excel);
      const owners = (r.draft_owners || []).map((o) => String(o || "").trim().toLowerCase());
      const isMine = Boolean(r.in_konfirmasi_drafts && currentActor && owners.includes(currentActor));

      if (eksStatusTab === "PENDING" && isDone) return false;
      if (eksStatusTab === "MY_DRAFT" && !isMine) return false;
      if (eksStatusTab === "TEAM_DONE" && !isDone) return false;
      if (eksStatusTab === "MANUAL_UB" && !isUb) return false;

      if (eksKatFilter && r.kategori !== eksKatFilter) return false;
      if (eksKbliFilter && r.kbli_akhir !== eksKbliFilter) return false;
      if (eksUbFilter && String(r.ub_umkm || "UMKM").toUpperCase() !== eksUbFilter) return false;
      if (eksSourceFilter === "ipas" && !r.from_ipas) return false;
      if (eksSourceFilter === "ekstrim" && r.from_ipas) return false;
      if (eksAnomalyFilter === "HAS_CHANGES" && changed.length === 0) return false;
      if (eksAnomalyFilter === "NO_ISSUES" && (isUb || (r.audit?.issues || []).length > 0)) return false;
      if (
        eksAnomalyFilter &&
        eksAnomalyFilter !== "HAS_CHANGES" &&
        eksAnomalyFilter !== "NO_ISSUES"
      ) {
        const issueKeys = (r.audit?.issues || []).map((iss) => summarizeIssueBadge(iss).key);
        if (!issueKeys.includes(eksAnomalyFilter)) return false;
      }
      if (ql && !`${r.nama_usaha} ${r.assignment_id} ${r.kbli_akhir} ${r.kategori} ${r.ub_umkm}`.toLowerCase().includes(ql)) {
        return false;
      }
      return true;
    });
  }, [
    allEksItems,
    currentActor,
    eksStatusTab,
    eksQ,
    eksKatFilter,
    eksKbliFilter,
    eksUbFilter,
    eksAnomalyFilter,
    eksSourceFilter,
  ]);

  const eksTotalPages = Math.max(1, Math.ceil(eksItems.length / Math.max(1, eksPageSize)));
  const safeEksPage = Math.min(eksPage, eksTotalPages);
  const pagedEksItems = eksItems.slice((safeEksPage - 1) * eksPageSize, safeEksPage * eksPageSize);

  const liveResult = useMemo(() => {
    if (!form) return null;
    const totPend =
      Number(form.pendapatan_utama_tahun || 0) + Number(form.pendapatan_lain_tahun || 0);
    const totPeng =
      Number(form.biaya_upah_tahun || 0) +
      Number(form.biaya_produksi_tahun || 0) +
      Number(form.biaya_pembelian_tahun || 0) +
      Number(form.biaya_operasional_tahun || 0) +
      Number(form.biaya_non_operasional_tahun || 0);
    const enriched = {
      ...form,
      total_pendapatan_tahun: totPend,
      total_pengeluaran_tahun: totPeng,
    };
    return {
      ...enriched,
      audit: auditEkstrimMetrics ? auditEkstrimMetrics(enriched, forceFullAudit ? { forceFull: true } : undefined) : null,
    };
  }, [form, auditEkstrimMetrics, forceFullAudit]);

  const autoModifiedRows = useMemo(() => {
    if (!activeRec || !form) return [];
    return EKSTRIM_EDIT_ROWS.filter(
      (row) => Math.round(Number(activeRec[row.key] || 0)) !== Math.round(Number(form[row.key] || 0))
    );
  }, [activeRec, form]);

  const autoSendVars = useMemo(() => autoModifiedRows.map((r) => r.stdKey), [autoModifiedRows]);

  const buildIpasPayloadFromNtb = (it) => {
    const kbliLabel = it.kbli || "Kosong";
    return {
      nama: summary?.actor_name || "Tim 3206",
      satker: "3206",
      deskripsi: `Mencari daftar usaha KBLI ${kbliLabel} (${it.judul || "-"}) — ${it.n_usaha} usaha, Total NTB Rp ${fmtRp(it.ntb)}`,
      variabel: "semua variabel",
      rule:
        it.ipas_rule ||
        `Kab. Tasikmalaya (3206), KBLI ${kbliLabel} — usaha yang perlu dicek rincian NTB-nya`,
    };
  };

  const handleRequestIpas = (it) => {
    setIpasModalTarget(it);
  };

  const handleSubmitSingleIpasModal = async ({ deskripsi, variabel, rule }) => {
    const it = ipasModalTarget;
    if (!it) return;
    try {
      await addIpasDraft({
        nama: summary?.actor_name || "Tim 3206",
        satker: "3206",
        deskripsi,
        variabel,
        rule,
      });
      const key = it.row_key || it.kbli;
      setSelectedNtbKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setIpasModalTarget(null);
      toast.success(
        `Permintaan daftar ${it.n_usaha} usaha KBLI ${it.kbli || "Kosong"} masuk ke menu Permintaan Data (IPAS).`
      );
    } catch (err) {
      toast.error(err.message);
      throw err;
    }
  };

  const handleRequestSelectedIpas = async () => {
    const targets = allNtbItems.filter(
      (it) => selectedNtbKeys.has(it.row_key || it.kbli) && !isNtbQueued(it)
    );
    if (targets.length === 0) return;
    if (targets.length === 1) {
      setIpasModalTarget(targets[0]);
      return;
    }
    setNtbBatchBusy(true);
    try {
      const res = await addIpasDraftsBatch(targets.map(buildIpasPayloadFromNtb));
      setSelectedNtbKeys(new Set());
      toast.success(`${res.added || 0} KBLI masuk ke antrean Permintaan Data (IPAS).`);
    } catch (err) {
      toast.error(err.message || "Gagal menambahkan antrean IPAS.");
    } finally {
      setNtbBatchBusy(false);
    }
  };

  const openDetailFromBusiness = (rec) => {
    const isUb = String(rec.ub_umkm || "UMKM").toUpperCase() === "UB";
    const autoSug = isUb ? null : rec.suggestion || runEkstrimSimulation(rec);
    setActiveRec(rec);
    setForceFullAudit(false);
    setRemarkCode("#DC_04");
    setAlasan("");
    setModalNoteByVar(autoSug?.note_by_var || {});
    setForm(buildFormFromRecord(rec, autoSug || rec));
  };

  const applyFormSnapshot = (nextForm) => {
    setForm(nextForm);
  };

  const updateFormField = (fieldKey, nextVal) => {
    if (!form) return;
    const cleanVal = Math.max(0, Math.round(Number(nextVal || 0)));
    const nextForm = { ...form, [fieldKey]: cleanVal };

    if (fieldKey === "tk_laki" || fieldKey === "tk_pr") {
      nextForm.total_tk_jk = Number(nextForm.tk_laki || 0) + Number(nextForm.tk_pr || 0);
    } else if (fieldKey === "total_tk_jk") {
      const prevPr = Number(nextForm.tk_pr || 0);
      if (cleanVal >= prevPr) {
        nextForm.tk_laki = cleanVal - prevPr;
      } else {
        nextForm.tk_laki = cleanVal;
        nextForm.tk_pr = 0;
      }
    }

    setForm(nextForm);
  };

  const saveSuggestionToDraft = async (targetRec, sim, varKeys, remark, customNote) => {
    const ubUmkm = targetRec.ub_umkm || "UMKM";
    const varMap = summary?.constants?.std_vars?.[ubUmkm] || {};
    const valueLookup = {
      tk_laki: Math.trunc(Number(sim.tk_laki ?? targetRec.tk_laki ?? 0)),
      tk_pr: Math.trunc(Number(sim.tk_pr ?? targetRec.tk_pr ?? 0)),
      tk_total: Math.trunc(Number(sim.total_tk_jk ?? targetRec.total_tk_jk ?? 0)),
      pendapatan_utama: sim.pendapatan_utama_tahun,
      pendapatan_lain: sim.pendapatan_lain_tahun ?? targetRec.pendapatan_lain_tahun ?? 0,
      total_pendapatan: sim.total_pendapatan_tahun,
      biaya_produksi: sim.biaya_produksi_tahun,
      biaya_pembelian: sim.biaya_pembelian_tahun,
      operasional: sim.biaya_operasional_tahun,
      non_operasional: sim.biaya_non_operasional_tahun ?? targetRec.biaya_non_operasional_tahun ?? 0,
      upah: sim.biaya_upah_tahun,
      total_pengeluaran: sim.total_pengeluaran_tahun,
      total_aset: sim.total_aset_tahun,
    };
    const origValueLookup = {
      tk_laki: Math.trunc(Number(targetRec.tk_laki || 0)),
      tk_pr: Math.trunc(Number(targetRec.tk_pr || 0)),
      tk_total: Math.trunc(Number(targetRec.total_tk_jk || 0)),
      pendapatan_utama: Number(targetRec.pendapatan_utama_tahun || 0),
      pendapatan_lain: Number(targetRec.pendapatan_lain_tahun || 0),
      total_pendapatan: Number(targetRec.total_pendapatan_tahun || 0),
      biaya_produksi: Number(targetRec.biaya_produksi_tahun || 0),
      biaya_pembelian: Number(targetRec.biaya_pembelian_tahun || 0),
      operasional: Number(targetRec.biaya_operasional_tahun || 0),
      non_operasional: Number(targetRec.biaya_non_operasional_tahun || 0),
      upah: Number(targetRec.biaya_upah_tahun || 0),
      total_pengeluaran: Number(targetRec.total_pengeluaran_tahun || 0),
      total_aset: Number(targetRec.total_aset_tahun || 0),
    };

    try {
      const batch = [];
      for (const vk of varKeys) {
        const stdName = varMap[vk];
        if (!stdName) continue;
        const perVarDesc = buildEkstrimVariableDeskripsi({
          varKey: vk,
          variabel: stdName,
          origRec: targetRec,
          sim,
          origVal: origValueLookup[vk] ?? null,
          nextVal: valueLookup[vk] ?? 0,
          customNote,
        });
        batch.push({
          id: `eks_${targetRec.row_key}_${vk}`,
          source: targetRec.from_ipas ? "ipas" : "ekstrim",
          source_key: targetRec.row_key,
          kecamatan: targetRec.kecamatan || "",
          desa: targetRec.desa || "",
          sls: targetRec.sls || "",
          sub_sls: targetRec.sub_sls || "",
          id_assignment: targetRec.assignment_id || "",
          index_1: targetRec.index1 || "",
          code_identity: targetRec.code_identity || "",
          nama_usaha: targetRec.nama_usaha,
          ub_umkm: ubUmkm,
          variabel: stdName,
          deskripsi: perVarDesc,
          nilai_asal: origValueLookup[vk] ?? null,
          nilai_usulan: valueLookup[vk] ?? 0,
          tindak_lanjut: "Belum",
          keterangan: perVarDesc,
          kategori: targetRec.kategori,
          kbli: targetRec.kbli_akhir,
          target_sheet: targetRec.suggested_pjk_sheet || "",
        });
      }
      if (batch.length > 0) await upsertKonfirmasiDraftsBatch(batch);
      toast.success(`${batch.length} rincian usulan dimasukkan ke Draft Konfirmasi Data.`);
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    }
  };

  const handleSaveModal = async () => {
    if (!activeRec || !liveResult || autoSendVars.length === 0) return;
    const simWithNotes = { ...liveResult, note_by_var: modalNoteByVar };
    const ok = await saveSuggestionToDraft(activeRec, simWithNotes, autoSendVars, remarkCode, alasan);
    if (ok) setActiveRec(null);
  };

  const handleDirectAccept = async (rec) => {
    const sug = rec.suggestion || runEkstrimSimulation(rec);
    const changed = getChangedSuggestionVars(rec, sug);
    if (changed.length === 0) {
      toast.info("Angka usaha ini sudah berada dalam batas kewajaran (0 rincian perlu diubah).");
      return;
    }
    await saveSuggestionToDraft(rec, sug, changed, "#DC_04", "");
  };

  const audit = liveResult?.audit;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Nilai Minus &amp; Data Ekstrim</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Alur pemeriksaan dua tahap: cari KBLI bermasalah di Tahap 1, lalu periksa rincian per usaha di Tahap 2.
        </p>
      </div>

      {/* Switcher Tab 1 & Tab 2 yang Jelas Fungsi & Perannya */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => setSubTab("ntb")}
          className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
            subTab === "ntb"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/25"
              : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  subTab === "ntb" ? "bg-orange-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                Tahap 1
              </span>
              <span className="text-sm font-bold text-slate-900">Rekap KBLI NTB Minus</span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                subTab === "ntb" ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600"
              }`}
            >
              {fmtRp(summary?.ntb?.ntb_minus_count || 0)} KBLI minus
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Menampilkan penjumlahan per KBLI untuk mencari sektor dengan NTB minus/janggal, lalu klik{" "}
            <b className="text-slate-800">Minta Daftar (IPAS)</b> ke Tim IT Provinsi.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSubTab("ekstrim")}
          className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
            subTab === "ekstrim"
              ? "border-orange-500 bg-orange-50/75 shadow-sm ring-1 ring-orange-500/25"
              : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  subTab === "ekstrim" ? "bg-orange-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                Tahap 2
              </span>
              <span className="text-sm font-bold text-slate-900">Cek Per Usaha (Ekstrim &amp; IPAS)</span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                subTab === "ekstrim" ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600"
              }`}
            >
              {fmtRp(allEksItems.length)} usaha
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Menampilkan rincian per usaha dari Data Ekstrim dan file balasan IPAS untuk diperiksa angka &amp; rasionya lalu dikirim ke{" "}
            <b className="text-slate-800">Draft Konfirmasi Data</b>.
          </p>
        </button>
      </div>

      {subTab === "ntb" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 md:grid-cols-12">
            <div className="relative md:col-span-3">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={ntbQ}
                onChange={(e) => {
                  setNtbQ(e.target.value);
                  setNtbPage(1);
                }}
                placeholder="Cari kode atau kegiatan KBLI..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-500 focus:bg-white"
              />
            </div>

            <select
              value={ntbKatFilter}
              onChange={(e) => {
                setNtbKatFilter(e.target.value);
                setNtbKbliFilter("");
                setNtbPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-3"
            >
              <option value="">Semua Kategori ({allNtbItems.length} KBLI)</option>
              {ntbCategoryOptions.map(([cat, cnt]) => (
                <option key={cat} value={cat}>
                  Kat. {cat} — {NTB_RATIO_RANGES[cat]?.label?.slice(0, 24) || ""} ({cnt})
                </option>
              ))}
            </select>

            <select
              value={ntbKbliFilter}
              onChange={(e) => {
                setNtbKbliFilter(e.target.value);
                setNtbPage(1);
              }}
              aria-label="Filter Kode KBLI NTB"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Semua Kode KBLI ({ntbKbliOptions.length})</option>
              {ntbKbliOptions.map((opt) => (
                <option key={opt.kode} value={opt.kode}>
                  {opt.kode} ({opt.n} usaha)
                </option>
              ))}
            </select>

            <select
              value={ntbFlagFilter}
              onChange={(e) => {
                setNtbFlagFilter(e.target.value);
                setNtbPage(1);
              }}
              aria-label="Filter Penyebab Anomali NTB"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Semua Penyebab</option>
              <option value="NTB_MINUS">NTB Minus</option>
              <option value="BIAYA_ANTARA_GT_TOTAL_PENG">Rincian &gt; Total Biaya</option>
              <option value="KEMBAR_PROD_BELI">Biaya Produksi &amp; Beli Sama</option>
              <option value="NON_G_ADA_PEMBELIAN">Non-G Ada Biaya Beli</option>
              <option value="ASET_NOL">Aset 0 (Ada Pendapatan)</option>
              <option value="RASIO_NTB_LUAR_RENTANG">Margin Tidak Biasa</option>
              <option value="TK_NOL">Pekerja 0</option>
              <option value="MBG_RASIO_LUAR_1.15_1.20">Perlu Cek Margin (MBG 56290)</option>
              <option value="KBLI_KOSONG">KBLI Kosong</option>
              <option value="IPAS_NOT_QUEUED">Belum Diminta IPAS</option>
              <option value="IPAS_QUEUED">Sudah Diminta IPAS</option>
            </select>

            <label className="flex cursor-pointer items-center justify-end gap-2 text-xs font-medium text-slate-700 md:col-span-2">
              <input
                type="checkbox"
                checked={onlyMinus}
                onChange={(e) => {
                  setOnlyMinus(e.target.checked);
                  setNtbPage(1);
                }}
              />
              <span>NTB Minus saja</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Total: <b>{ntbItems.length}</b> kode KBLI ({fmtRp(ntbItems.reduce((acc, x) => acc + (x.n_usaha || 0), 0))} usaha).
              {onlyMinus ? " Hapus centang \"NTB Minus saja\" untuk melihat semua anomali KBLI lainnya." : ""}
            </span>
          </div>

          {selectedNtbKeys.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50/80 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-orange-900">
                <span className="rounded-full bg-orange-600 px-2.5 py-0.5 text-white">
                  {selectedNtbKeys.size} KBLI terpilih
                </span>
                <span>Masukkan semua yang dipilih ke antrean Permintaan Data (IPAS):</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={ntbBatchBusy}
                  onClick={handleRequestSelectedIpas}
                  className="inline-flex items-center gap-1 rounded-xl bg-orange-600 px-3 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" /> Minta Daftar IPAS ({selectedNtbKeys.size})
                </button>
                <button
                  type="button"
                  disabled={ntbBatchBusy}
                  onClick={() => setSelectedNtbKeys(new Set())}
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
                        checked={allNtbOnPageSelected}
                        onChange={toggleSelectNtbPage}
                        aria-label="Pilih semua KBLI di halaman ini"
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-orange-600"
                      />
                    </th>
                    <th className="px-4 py-3 font-semibold">Kategori, KBLI &amp; Kegiatan</th>
                    <th className="px-4 py-3 font-semibold">Banyaknya Usaha</th>
                    <th className="px-4 py-3 font-semibold">Total Gabungan</th>
                    <th className="px-4 py-3 font-semibold">Diagnosa</th>
                    <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allNtbItems.length === 0 ? (
                    loading ? (
                      <TableRowsSkeleton cols={6} rows={6} />
                    ) : (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        <div>Belum ada file Tabulasi NTB per KBLI yang dimuat.</div>
                        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700">
                            <Upload className="h-3.5 w-3.5" /> Upload Tabulasi NTB (.xlsx)
                            <input
                              type="file"
                              accept=".xlsx"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f) loadSingleSlotFile("ntb", f);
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
                  ) : ntbItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        <div>Tidak ada KBLI yang cocok dengan filter tersebut.</div>
                        {onlyMinus && (
                          <div className="mt-2">
                            <button
                              type="button"
                              onClick={() => {
                                setOnlyMinus(false);
                                setNtbPage(1);
                              }}
                              className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                            >
                              Tampilkan Semua KBLI (termasuk Non-Minus)
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : (
                    pagedNtbItems.map((it) => {
                      const alreadyIpas = isNtbQueued(it);
                      const rowKey = it.row_key || it.kbli || it.judul;
                      const checked = !alreadyIpas && selectedNtbKeys.has(rowKey);
                      const { origNtbRatio, refRange, ratioInRef, hasSqlAggregateGap } =
                        computeNtbDisplayMetrics(it);
                      return (
                        <tr key={rowKey} className={`transition ${checked ? "bg-orange-50/50" : "hover:bg-slate-50/70"}`}>
                          <td className="px-3 py-3 text-center align-top">
                            <input
                              type="checkbox"
                              disabled={alreadyIpas}
                              checked={checked}
                              onChange={() => !alreadyIpas && toggleNtbSelection(rowKey)}
                              aria-label={`Pilih KBLI ${it.kbli || "Kosong"}`}
                              className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-orange-600 disabled:cursor-not-allowed disabled:opacity-40"
                            />
                          </td>
                          <td className="max-w-xs px-4 py-3 align-top">
                            <div className="flex items-center gap-1.5">
                              <Badge tone="slate">Kat. {it.kategori || "-"}</Badge>
                              <span className="font-mono font-bold text-slate-900">{it.kbli || "Kosong"}</span>
                            </div>
                            <div className="mt-1 line-clamp-2 text-slate-600">{it.judul || "-"}</div>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <div className="font-mono text-sm font-bold text-slate-900">{fmtRp(it.n_usaha)} usaha</div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              Total TK: {fmtRp(it.total_tk)} orang
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <div className={`font-mono font-bold ${it.ntb < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                              Total NTB: {fmtCompactRp(it.ntb)}
                            </div>
                            <div className="mt-0.5 text-[11px]">
                              <span className={ratioInRef ? "font-medium text-emerald-700" : "font-medium text-rose-700"}>
                                NTB/Output: {fmtPct(origNtbRatio)}
                              </span>
                              {refRange && (
                                <span
                                  className="ml-1 text-slate-400"
                                  title={`Acuan kewajaran NTB/Output per usaha pada sektor kategori ${it.kategori}`}
                                >
                                  (Acuan sektor {it.kategori}:{" "}
                                  {refRange.min === refRange.max
                                    ? fmtPct(refRange.min)
                                    : `${fmtPct(refRange.min)}–${fmtPct(refRange.max)}`}
                                  )
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              Pendapatan: {fmtCompactRp(it.total_pendapatan)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Biaya Prod: {fmtCompactRp(it.biaya_produksi)} · Beli: {fmtCompactRp(it.biaya_pembelian)}
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <div className="flex flex-wrap gap-1">
                              {(it.flags || []).map((f) => {
                                const info = NTB_FLAG_LABEL[f] || { text: f, tone: "slate" };
                                return (
                                  <Badge key={f} tone={info.tone}>
                                    {info.text}
                                  </Badge>
                                );
                              })}
                            </div>
                            {hasSqlAggregateGap && (
                              <div className="mt-1 text-[11px] text-slate-500">
                                Rincian komponen: {fmtCompactRp(it.suggestion.audit.ntb_fasih)} (selisih agregat SQL / pencatatan ganda).
                              </div>
                            )}
                            {it.n_usaha > 0 && (
                              <div className="mt-1 text-[11px] text-slate-400">
                                Rata-rata NTB/usaha: {fmtCompactRp(it.ntb / it.n_usaha)}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 align-top text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {alreadyIpas ? (
                                <Link
                                  href="/ipas"
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Sudah Diminta IPAS
                                </Link>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRequestIpas(it)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 font-medium text-white hover:bg-orange-700"
                                >
                                  <Plus className="h-3 w-3" /> Minta Daftar (IPAS)
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setRekapDetail(it)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" /> Rincian Rekap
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
              totalItems={ntbItems.length}
              page={safeNtbPage}
              pageSize={ntbPageSize}
              pageSizeOptions={[25, 50, 100, 200]}
              onPageChange={setNtbPage}
              onPageSizeChange={setNtbPageSize}
              itemLabel="KBLI"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {(() => {
            const sortedIpasFiles = [...ipasResultFiles].sort(
              (a, b) => new Date(b.uploaded_at || 0).getTime() - new Date(a.uploaded_at || 0).getTime()
            );
            const latestIpasFile = sortedIpasFiles[0] || null;
            return (
              <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-slate-700">
                      Unggah file Excel balasan dari folder <b>Cek IPAS</b> — langsung tersimpan di database tim.
                    </div>
                    {latestIpasFile ? (
                      <div className="mt-1 text-[11px] text-slate-500">
                        Upload terakhir:{" "}
                        <b className="text-slate-700">{fmtWib(latestIpasFile.uploaded_at)}</b>{" "}
                        <span>({fmtRelativeAge(latestIpasFile.uploaded_at)})</span> · File:{" "}
                        <span className="font-mono font-medium text-slate-700">{latestIpasFile.file_name}</span> · Oleh{" "}
                        <b className="capitalize text-slate-700">{latestIpasFile.uploaded_by_name}</b>
                      </div>
                    ) : (
                      <div className="mt-1 text-[11px] text-slate-400">
                        Belum pernah ada file hasil IPAS yang diunggah.
                      </div>
                    )}
                  </div>
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
                    <Upload className="h-3.5 w-3.5" /> Upload File Hasil IPAS (.xlsx)
                    <input
                      type="file"
                      accept=".xlsx"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) appendMicrodataFile(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                {sortedIpasFiles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                    <span className="font-semibold text-slate-700">
                      Tersimpan di Database ({sortedIpasFiles.length} file):
                    </span>
                    {sortedIpasFiles.map((f) => {
                      const lockedFile = isOwnedByOtherActor(f.uploaded_by_name, summary?.actor_name);
                      return (
                        <span
                          key={f.id}
                          className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] text-indigo-900"
                          title={`Diunggah ${fmtWib(f.uploaded_at)} oleh ${f.uploaded_by_name}`}
                        >
                          <span className="font-medium">{f.file_name}</span>
                          <span className="text-indigo-700">
                            ({f.row_count} usaha · {fmtWib(f.uploaded_at)} · Oleh{" "}
                            <span className="capitalize">{f.uploaded_by_name}</span>)
                          </span>
                          {lockedFile ? (
                            <Lock className="h-3 w-3 text-indigo-400" title="File milik akun lain" />
                          ) : (
                            <button
                              type="button"
                              onClick={() => deleteIpasResultFile(f.id)}
                              title={`Hapus ${f.file_name} dari database`}
                              className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-rose-600"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Status Tabs Tab 2 */}
          <div className="flex flex-wrap items-center gap-2">
            {EKS_STATUS_TABS.map((t) => {
              const active = eksStatusTab === t.key;
              return (
                <button
                  key={t.key || "ALL"}
                  type="button"
                  onClick={() => {
                    setEksStatusTab(t.key);
                    setEksPage(1);
                  }}
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? t.activeCls
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {fmtRp(eksTabCounts[t.key] || 0)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filter Card Tab 2 */}
          <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 md:grid-cols-12">
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={eksQ}
                onChange={(e) => {
                  setEksQ(e.target.value);
                  setEksPage(1);
                }}
                placeholder="Cari nama usaha, ID Assignment, atau KBLI..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-500 focus:bg-white"
              />
            </div>

            <select
              value={eksUbFilter}
              onChange={(e) => {
                setEksUbFilter(e.target.value);
                setEksPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Skala (UMKM/UB)</option>
              <option value="UMKM">UMKM</option>
              <option value="UB">UB</option>
            </select>

            <select
              value={eksAnomalyFilter}
              onChange={(e) => {
                setEksAnomalyFilter(e.target.value);
                setEksPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Semua Anomali</option>
              <option value="HAS_CHANGES">Ada Saran Perubahan</option>
              <option value="NO_ISSUES">Sesuai Acuan</option>
              {SHORT_ISSUE_RULES.map((rule) => (
                <option key={rule.key} value={rule.key}>
                  {rule.label}
                </option>
              ))}
            </select>

            <select
              value={eksKatFilter}
              onChange={(e) => {
                setEksKatFilter(e.target.value);
                setEksKbliFilter("");
                setEksPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Kategori (A–V)</option>
              {"ABCDEFGHIJKLMNOPQRSTUV".split("").map((c) => (
                <option key={c} value={c}>
                  Kategori {c}
                </option>
              ))}
            </select>

            <select
              value={eksSourceFilter}
              onChange={(e) => {
                setEksSourceFilter(e.target.value);
                setEksPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Semua Sumber ({allEksItems.length})</option>
              <option value="ekstrim">Data Ekstrim</option>
              <option value="ipas">File Balasan IPAS</option>
            </select>

            {(eksKbliOptions.length > 0 || eksKbliFilter) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 md:col-span-12">
                <div className="flex items-center gap-2">
                  <select
                    value={eksKbliFilter}
                    onChange={(e) => {
                      setEksKbliFilter(e.target.value);
                      setEksPage(1);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 outline-none"
                  >
                    <option value="">Filter Kode KBLI (Semua)</option>
                    {eksKbliOptions.map((opt) => (
                      <option key={opt.kode} value={opt.kode}>
                        KBLI {opt.kode} ({opt.count})
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-slate-400">
                    Menampilkan <b className="text-slate-700">{fmtRp(eksItems.length)}</b> usaha
                  </span>
                </div>
                {(eksQ || eksKatFilter || eksKbliFilter || eksUbFilter || eksAnomalyFilter || eksSourceFilter || eksStatusTab) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEksStatusTab("");
                      setEksQ("");
                      setEksKatFilter("");
                      setEksKbliFilter("");
                      setEksUbFilter("");
                      setEksAnomalyFilter("");
                      setEksSourceFilter("");
                      setEksPage(1);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <X className="h-3 w-3" /> Reset Filter
                  </button>
                )}
              </div>
            )}
          </div>

          {allEksItems.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
              <div>Belum ada Data Ekstrim atau hasil tarikan IPAS yang dimuat.</div>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
                  <Upload className="h-3.5 w-3.5" /> Upload Data Ekstrim (.xlsx)
                  <input
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) loadSingleSlotFile("ekstrim", f);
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
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Usaha &amp; KBLI</th>
                      <th className="px-3 py-3 font-semibold">Skala</th>
                      <th className="px-3 py-3 font-semibold">Anomali</th>
                      <th className="px-3 py-3 font-semibold">Ringkasan (Awal → Saran)</th>
                      <th className="px-3 py-3 font-semibold">Status Tim</th>
                      <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedEksItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                          Tidak ada usaha yang cocok dengan filter di atas.
                        </td>
                      </tr>
                    ) : (
                      pagedEksItems.map((rec) => {
                        const ubUmkm = String(rec.ub_umkm || "UMKM").toUpperCase();
                        const isUb = ubUmkm === "UB";
                        const sug = isUb ? null : rec.suggestion || runEkstrimSimulation(rec);
                        const sugAudit = sug?.audit;
                        const sugChangedVars = sug ? getChangedSuggestionVars(rec, sug) : [];
                        const changedLabels = summarizeChangedVarLabels(sugChangedVars);
                        const issueBadges = (rec.audit?.issues || []).map((iss) => ({
                          ...summarizeIssueBadge(iss),
                          full: iss,
                        }));
                        const isTkExtreme =
                          Number(rec.total_tk_jk || 0) >= 10000 ||
                          (String(rec.skala_usaha || "").toLowerCase() === "mikro" && Number(rec.total_tk_jk || 0) >= 100);
                        const origNtb = Number(rec.audit?.ntb_fasih || 0);
                        const sugNtb = Number(sugAudit?.ntb_fasih || 0);
                        const skalaText = formatSkalaLabel(rec.skala_usaha);

                        return (
                          <tr key={rec.row_key} className="hover:bg-slate-50/70">
                            <td className="max-w-[290px] px-4 py-3.5 align-top">
                              <div className="font-semibold leading-snug text-slate-900">{rec.nama_usaha}</div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                                <span className="font-mono font-semibold text-slate-700">
                                  {rec.kategori} {rec.kbli_akhir}
                                </span>
                                <span>·</span>
                                <span className={rec.from_ipas ? "font-medium text-indigo-600" : ""}>
                                  {rec.from_ipas ? "IPAS" : "Ekstrim"}
                                </span>
                                <span>·</span>
                                <span className={isTkExtreme ? "font-semibold text-rose-600" : ""}>
                                  TK {fmtRp(rec.total_tk_jk)} org
                                </span>
                              </div>
                            </td>

                            <td className="px-3 py-3.5 align-top whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                  isUb
                                    ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                    : "border-slate-200 bg-slate-100 text-slate-700"
                                }`}
                              >
                                <span>{ubUmkm}</span>
                                {skalaText && (
                                  <span className={isUb ? "font-normal text-indigo-500" : "font-normal text-slate-500"}>
                                    · {skalaText}
                                  </span>
                                )}
                              </span>
                            </td>

                            <td className="max-w-[230px] px-3 py-3.5 align-top">
                              {issueBadges.length === 0 ? (
                                isUb ? (
                                  <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                                    Cek Manual
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                    Sesuai Acuan
                                  </span>
                                )
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {issueBadges.map((b, idx) => (
                                    <span
                                      key={`${b.key}_${idx}`}
                                      title={b.full}
                                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                        ISSUE_PILL_CLS[b.tone] || ISSUE_PILL_CLS.amber
                                      }`}
                                    >
                                      {b.label}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="max-w-[240px] px-3 py-3.5 align-top">
                              {isUb ? (
                                <div>
                                  <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-800">
                                    <span>{fmtCompactRp(origNtb)}</span>
                                    <span className="font-sans text-[10px] font-normal text-slate-400">
                                      (NTB/Out {fmtPct(rec.audit?.ratio_ntb)})
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[11px] text-slate-500">
                                    Manual (klik Detail untuk saran)
                                  </div>
                                </div>
                              ) : sugChangedVars.length > 0 ? (
                                <div>
                                  <div className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
                                    <span className={origNtb < 0 ? "font-semibold text-rose-600" : "text-slate-600"}>
                                      {fmtCompactRp(origNtb)}
                                    </span>
                                    <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                                    <span className={sugNtb < 0 ? "font-bold text-rose-600" : "font-bold text-emerald-700"}>
                                      {fmtCompactRp(sugNtb)}
                                    </span>
                                    <span className="font-sans text-[10px] text-slate-400">
                                      ({fmtPct(sugAudit?.ratio_ntb)})
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[11px] font-medium text-orange-700">
                                    {changedLabels.length} pos: {changedLabels.slice(0, 3).join(", ")}
                                    {changedLabels.length > 3 ? ` +${changedLabels.length - 3}` : ""}
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-700">
                                    <span>{fmtCompactRp(origNtb)}</span>
                                    <span className="font-sans text-[10px] text-slate-400">
                                      ({fmtPct(rec.audit?.ratio_ntb)})
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[11px] text-slate-400">0 perubahan</div>
                                </div>
                              )}
                            </td>

                            <td className="px-3 py-3.5 align-top whitespace-nowrap">
                              {rec.in_konfirmasi_drafts ? (() => {
                                const ownerText = rec.locked_by_name || rec.draft_owners?.join(", ") || "";
                                const ownerInitial = ownerText ? ownerText.trim().charAt(0).toUpperCase() : "T";
                                return (
                                  <div className="flex flex-col items-start gap-1.5">
                                    <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                                      Masuk Draft
                                    </span>
                                    {ownerText && (
                                      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600">
                                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-700">
                                          {ownerInitial}
                                        </span>
                                        <span className="font-medium capitalize text-slate-700">
                                          Oleh {ownerText}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                );
                              })() : rec.already_in_konfirmasi_excel ? (
                                <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  File Konfirmasi
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                  Belum Dicek
                                </span>
                              )}
                            </td>

                            <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {!isUb && !rec.locked_by_name && sugChangedVars.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleDirectAccept(rec)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 font-semibold text-white hover:bg-orange-700"
                                  >
                                    <Check className="h-3 w-3" /> Terima
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openDetailFromBusiness(rec)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  {rec.locked_by_name ? (
                                    <>
                                      <Eye className="h-3 w-3" /> Lihat
                                    </>
                                  ) : (
                                    <>
                                      <Edit3 className="h-3 w-3" /> Detail
                                    </>
                                  )}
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
                totalItems={eksItems.length}
                page={safeEksPage}
                pageSize={eksPageSize}
                pageSizeOptions={[25, 50, 100, 200]}
                onPageChange={setEksPage}
                onPageSizeChange={setEksPageSize}
                itemLabel="usaha"
              />
            </div>
          )}
        </div>
      )}

      {/* Modal Detail Rekap Gabungan KBLI (Read-only + tombol Minta IPAS) */}
      <Modal
        open={Boolean(rekapDetail)}
        onClose={() => setRekapDetail(null)}
        title={`Rincian Rekap Gabungan — KBLI ${rekapDetail?.kbli || ""} (Kategori ${rekapDetail?.kategori || "-"})`}
        subtitle={rekapDetail?.judul || ""}
        maxWidth="max-w-2xl"
      >
        {rekapDetail && (
          <div className="space-y-4 text-xs text-slate-700">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-amber-900">
              Angka berikut adalah <b>penjumlahan total dari {fmtRp(rekapDetail.n_usaha)} usaha</b> pada KBLI{" "}
              <span className="font-mono font-semibold">{rekapDetail.kbli}</span> di Satker 3206. Untuk memperbaiki data di
              File Konfirmasi, ajukan terlebih dahulu permintaan daftar individunya via <b>IPAS</b>.
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
              <div>
                <div className="text-slate-400">Banyaknya Usaha</div>
                <div className="mt-0.5 font-mono font-bold text-slate-900">{fmtRp(rekapDetail.n_usaha)} usaha</div>
              </div>
              <div>
                <div className="text-slate-400">Total Tenaga Kerja</div>
                <div className="mt-0.5 font-mono font-bold text-slate-900">{fmtRp(rekapDetail.total_tk)} orang</div>
              </div>
              <div>
                <div className="text-slate-400">Total NTB Gabungan</div>
                <div className={`mt-0.5 font-mono font-bold ${rekapDetail.ntb < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                  Rp {fmtRp(rekapDetail.ntb)}
                </div>
                {(() => {
                  const m = computeNtbDisplayMetrics(rekapDetail);
                  if (!m) return null;
                  return (
                    <div className="mt-0.5 text-[11px]">
                      <span className={m.ratioInRef ? "font-medium text-emerald-700" : "font-medium text-rose-700"}>
                        NTB/Output: {fmtPct(m.origNtbRatio)}
                      </span>
                      {m.refRange && (
                        <span className="ml-1 text-slate-400">
                          (Acuan:{" "}
                          {m.refRange.min === m.refRange.max
                            ? fmtPct(m.refRange.min)
                            : `${fmtPct(m.refRange.min)}–${fmtPct(m.refRange.max)}`}
                          )
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div>
                <div className="text-slate-400">Total Pendapatan</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.total_pendapatan)}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  Utama: {fmtCompactRp(rekapDetail.pendapatan_utama)} · Lainnya: {fmtCompactRp(rekapDetail.pendapatan_lain)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Total Pengeluaran</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.total_pengeluaran)}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">Pembanding flag Rincian &gt; Total</div>
              </div>
              <div>
                <div className="text-slate-400">Biaya Produksi (Total)</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.biaya_produksi)}</div>
              </div>
              <div>
                <div className="text-slate-400">Biaya Pembelian (Total)</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.biaya_pembelian)}</div>
              </div>
              <div>
                <div className="text-slate-400">Operasional &amp; Non-Ops</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">
                  Rp {fmtRp((rekapDetail.operasional || 0) + (rekapDetail.non_operasional || 0))}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  Ops: {fmtCompactRp(rekapDetail.operasional)} · Non: {fmtCompactRp(rekapDetail.non_operasional)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Total Upah/Gaji</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.gaji)}</div>
              </div>
              <div>
                <div className="text-slate-400">Total Aset Gabungan</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.total_aset)}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  Tanah: {fmtCompactRp(rekapDetail.aset_tanah)} · Lainnya: {fmtCompactRp(rekapDetail.aset_lain)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-400">
                Rekomendasi Awal Kolom Rule IPAS (Bisa Diedit saat Mengajukan)
              </div>
              <div className="mt-1 whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                {rekapDetail.ipas_rule}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRekapDetail(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
              {!isNtbQueued(rekapDetail) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = rekapDetail;
                    setRekapDetail(null);
                    handleRequestIpas(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Minta Daftar Usaha (IPAS)
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Ubah Angka Before vs After & Kirim Draft per Individu Usaha (Tab 2) */}
      <Modal
        open={Boolean(activeRec && form)}
        onClose={() => setActiveRec(null)}
        title={`Perbaikan Data Usaha — ${activeRec?.nama_usaha || ""}`}
        subtitle={`${activeRec?.ub_umkm || "UMKM"}${activeRec?.skala_usaha ? ` (${activeRec.skala_usaha})` : ""} · Kategori ${form?.kategori || "-"} · KBLI ${form?.kbli_akhir || "-"} · Sheet ${activeRec?.suggested_pjk_sheet || "-"}`}
        maxWidth="max-w-4xl"
        footer={
          activeRec && form ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-[11px] text-slate-400">
                ID: {activeRec.assignment_id || "-"}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveRec(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {activeRec.locked_by_name ? "Tutup" : "Batal"}
                </button>
                {!activeRec.locked_by_name && (
                  <button
                    type="button"
                    onClick={handleSaveModal}
                    disabled={autoSendVars.length === 0}
                    className="rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-50"
                  >
                    Masukkan ke Draft Konfirmasi ({autoSendVars.length})
                  </button>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {form && activeRec && (
          <div className="space-y-4 text-xs">
            {activeRec.locked_by_name && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                <Lock className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Usaha ini sudah dikerjakan ke Draft Konfirmasi oleh <b>{activeRec.locked_by_name}</b>. Mode baca saja — akun lain tidak dapat mengubah draft ini.
                </span>
              </div>
            )}

            {(activeRec.audit?.issues?.length > 0 || activeRec.suggestion?.notes?.length > 0) && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                {activeRec.audit?.issues?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] font-semibold text-amber-900">Anomali Terdeteksi:</span>
                    {activeRec.audit.issues.map((iss, idx) => (
                      <Badge key={idx} tone={summarizeIssueBadge(iss).tone}>
                        {iss}
                      </Badge>
                    ))}
                  </div>
                )}
                {activeRec.suggestion?.notes?.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-900/90">
                    {activeRec.suggestion.notes.map((n, idx) => (
                      <li key={idx}>{n}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <span className="text-[11px] text-slate-600">
                Titik ribuan (<span className="font-mono">150.000.000</span>) hanya ditampilkan di web agar mudah dibaca; saat diekspor ke Excel tetap berupa angka murni tanpa titik.
              </span>
              {!activeRec.locked_by_name && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const isUb = String(activeRec.ub_umkm || "UMKM").toUpperCase() === "UB";
                      const freshSug = runEkstrimSimulation(activeRec, isUb ? { forceFull: true } : undefined);
                      const nextForm = buildFormFromRecord(activeRec, freshSug);
                      const changedCount = EKSTRIM_EDIT_ROWS.filter(
                        (row) => Math.round(Number(activeRec[row.key] || 0)) !== Math.round(Number(nextForm[row.key] || 0))
                      ).length;
                      setForceFullAudit(isUb);
                      applyFormSnapshot(nextForm);
                      setModalNoteByVar(freshSug?.note_by_var || {});
                      if (changedCount > 0) {
                        toast.success(`Saran sistem mengisi ${changedCount} pos perubahan.`);
                      } else {
                        toast.info("Seluruh rasio usaha ini sudah berada di rentang acuan.");
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Isi Sesuai Saran Sistem
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForceFullAudit(false);
                      setModalNoteByVar({});
                      applyFormSnapshot(buildFormFromRecord(activeRec, activeRec));
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset ke Data Awal
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Rincian Kuesioner</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Data Awal (Fasih / IPAS)</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Usulan Perbaikan (Edit)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {EKSTRIM_EDIT_ROWS.map((row, idx) => {
                    const prevGroup = idx > 0 ? EKSTRIM_EDIT_ROWS[idx - 1].group : "";
                    const origVal = Math.round(Number(activeRec[row.key] || 0));
                    const curVal = Math.round(Number(form[row.key] || 0));
                    const isChanged = origVal !== curVal;
                    const isExtremeField =
                      (row.group === "Tenaga Kerja" &&
                        (Number(activeRec.total_tk_jk || 0) >= 10000 ||
                          (String(activeRec.skala_usaha || "").toLowerCase() === "mikro" &&
                            Number(activeRec.total_tk_jk || 0) >= 100))) ||
                      origVal >= 999999999999;

                    return (
                      <Fragment key={row.key}>
                        {prevGroup !== row.group && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={3} className="px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                              {row.group}
                            </td>
                          </tr>
                        )}
                        <tr className={isChanged ? "bg-orange-50/25" : ""}>
                          <td className="px-3.5 py-2.5 align-middle">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-800">{row.label}</span>
                              {isChanged && <Badge tone="amber">Diubah</Badge>}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right align-middle">
                            <div
                              className={`inline-block rounded-lg border px-2.5 py-1.5 font-mono font-semibold ${
                                isChanged || isExtremeField
                                  ? "border-rose-200 bg-rose-50/80 text-rose-700"
                                  : "border-slate-200 bg-slate-50 text-slate-600"
                              }`}
                            >
                              {row.unit === "Rp" ? `Rp ${fmtRp(origVal)}` : `${fmtRp(origVal)} orang`}
                            </div>
                            {row.unit === "Rp" && origVal >= 1000000 && (
                              <div className="mt-0.5 text-[10px] text-slate-400">≈ {fmtCompactRp(origVal)}</div>
                            )}
                          </td>
                          <td className="min-w-[230px] px-3.5 py-2.5 align-middle">
                            <div className="flex items-center justify-end gap-1.5">
                              <div className="flex-1">
                                <FormattedNumberInput
                                  ariaLabel={row.label}
                                  disabled={Boolean(activeRec.locked_by_name)}
                                  prefix={row.unit === "Rp" ? "Rp" : ""}
                                  suffix={row.unit === "orang" ? "orang" : ""}
                                  value={curVal}
                                  onValueChange={(v) => updateFormField(row.key, v)}
                                  className={
                                    isChanged
                                      ? "border-emerald-400 bg-emerald-50/40 font-bold text-slate-900 focus:border-emerald-600"
                                      : "border-slate-200 bg-white text-slate-800 focus:border-orange-500 disabled:bg-slate-50 disabled:text-slate-500"
                                  }
                                />
                              </div>
                              {isChanged && !activeRec.locked_by_name && (
                                <button
                                  type="button"
                                  onClick={() => updateFormField(row.key, origVal)}
                                  title={`Kembalikan ${row.label} ke nilai awal`}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            {row.unit === "Rp" && curVal >= 1000000 && (
                              <div className="mt-0.5 text-right text-[10px] font-medium text-slate-500">
                                ≈ {fmtCompactRp(curVal)}
                              </div>
                            )}
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {liveResult && (
              <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="text-[11px] text-slate-500">Total Pendapatan (Utama + Lain)</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      Rp {fmtRp(liveResult.total_pendapatan_tahun)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      Awal: Rp {fmtRp(activeRec.total_pendapatan_tahun)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="text-[11px] text-slate-500">Total Biaya (Produksi + Ops + Pembelian + Upah)</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      Rp {fmtRp(liveResult.total_pengeluaran_tahun)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      Awal: Rp {fmtRp(activeRec.total_pengeluaran_tahun)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-white p-3">
                    <div className="text-[11px] text-slate-500">Perkiraan NTB Hasil Edit</div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-bold ${
                        (liveResult.audit?.ntb_fasih || 0) < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      Rp {fmtRp(liveResult.audit?.ntb_fasih)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      Awal: Rp {fmtRp(activeRec.audit?.ntb_fasih)}
                    </div>
                  </div>
                </div>

                <RatioSummaryGrid audit={audit} upahVal={liveResult.biaya_upah_tahun} />

                <div className="space-y-3 border-t border-emerald-200/70 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-800">
                      Otomatis dikirim ke Draft Konfirmasi Data ({autoModifiedRows.length} rincian dimodifikasi):
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Terdeteksi otomatis dari angka yang berubah
                    </span>
                  </div>
                  {autoModifiedRows.length > 0 ? (
                    <div className="space-y-1.5">
                      {autoModifiedRows.map((row) => {
                        const rowDesc = buildEkstrimVariableDeskripsi({
                          varKey: row.stdKey,
                          variabel: row.label,
                          origRec: activeRec,
                          sim: { note_by_var: modalNoteByVar },
                          origVal: activeRec[row.key],
                          nextVal: form[row.key],
                          customNote: alasan,
                        });
                        return (
                          <div
                            key={row.stdKey}
                            className="flex flex-col gap-0.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px]"
                          >
                            <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                              <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                              <span>{row.label}</span>
                            </div>
                            <div className="pl-4 text-slate-600">{rowDesc}</div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-white/70 px-3 py-2 text-[11px] text-slate-500">
                      Belum ada angka yang dimodifikasi dari Data Awal. Ubah salah satu angka di atas jika ingin mengusulkan perbaikan.
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Catatan Tambahan Opsional (dilampirkan ke tiap deskripsi usulan di atas)
                    </label>
                    <input
                      type="text"
                      disabled={Boolean(activeRec.locked_by_name)}
                      value={alasan}
                      onChange={(e) => setAlasan(e.target.value)}
                      placeholder="Opsional, misal: Hasil konfirmasi lapangan ke pemilik usaha..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 outline-none disabled:bg-slate-50"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <IpasRequestModal
        open={Boolean(ipasModalTarget)}
        onClose={() => setIpasModalTarget(null)}
        summary={summary}
        mode="create"
        ntbItem={ipasModalTarget}
        showNtbSelector={false}
        onSubmit={handleSubmitSingleIpasModal}
      />
    </div>
  );
}
