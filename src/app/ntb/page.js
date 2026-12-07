"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  Info,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { NTB_RATIO_RANGES } from "@/lib/engines/constants";
import { fmtCompactRp, fmtPct, fmtRp, NTB_FLAG_LABEL } from "@/lib/formatters";
import { getChangedSuggestionVars } from "@/lib/engines/ntbEkstrimEngine";
import Badge from "@/components/Badge";
import Modal from "@/components/Modal";

function RatioPill({ label, valuePct, minPct, maxPct, ok, specialNote = "" }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">{label}</span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
          }`}
        >
          {specialNote || (ok ? "Sesuai" : "Di luar acuan")}
        </span>
      </div>
      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">{valuePct}</div>
      <div className="text-[11px] text-slate-400">
        {specialNote
          ? `Acuan umum: ${minPct} – ${maxPct}`
          : `Acuan: ${minPct === maxPct ? minPct : `${minPct} – ${maxPct}`}`}
      </div>
    </div>
  );
}

function RatioSummaryGrid({ audit, upahVal = 0 }) {
  if (!audit) return null;
  const isMbg = Boolean(audit.is_mbg);
  const isSpecial = Boolean(audit.is_special);
  const ntbOk =
    audit.ratio_ntb >= (audit.ref_min || 0) - 0.05 && audit.ratio_ntb <= (audit.ref_max || 0) + 0.05;
  const asetOk = audit.ratio_aset >= 0.2 && audit.ratio_aset <= 0.4;
  const upahOk = audit.ratio_upah >= 0.4 && audit.ratio_upah <= 0.6;
  const mbgOk = audit.ratio_mbg >= 1.15 && audit.ratio_mbg <= 1.2;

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
            ok={mbgOk}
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
          ok={isSpecial || ntbOk}
          specialNote={isSpecial && !ntbOk ? "Sesuai (Pengecualian Sektor)" : ""}
        />
        {audit.ratio_cogs > 0 && (
          <RatioPill
            label="Pembelian / Omzet (COGS)"
            valuePct={fmtPct(audit.ratio_cogs)}
            minPct="55,0%"
            maxPct="90,0%"
            ok={audit.ratio_cogs >= 0.55 && audit.ratio_cogs <= 0.9}
          />
        )}
        <RatioPill
          label="Output / Total Aset"
          valuePct={fmtPct(audit.ratio_aset)}
          minPct="20,0%"
          maxPct="40,0%"
          ok={isSpecial || asetOk}
          specialNote={isSpecial && !asetOk ? "Sesuai (Pengecualian Sektor)" : ""}
        />
        {upahVal > 0 && (
          <RatioPill
            label="Upah / NTB"
            valuePct={fmtPct(audit.ratio_upah)}
            minPct="40,0%"
            maxPct="60,0%"
            ok={isSpecial || upahOk}
            specialNote={isSpecial && !upahOk ? "Sesuai (Pengecualian Sektor)" : ""}
          />
        )}
      </div>
      {isSpecial && (
        <p className="text-[11px] text-slate-600">
          Catatan Sektor Khusus (<span className="font-mono font-semibold">N, S, L, T, J, H</span> / sub{" "}
          <span className="font-mono font-semibold">C16</span>): nilai aset &amp; upah asli tetap dipertahankan selama usaha tidak mengalami NTB negatif/rugi.
        </p>
      )}
    </div>
  );
}

export default function NtbEkstrimPage() {
  const {
    summary,
    addIpasDraft,
    runEkstrimSimulation,
    upsertKonfirmasiDraftsBatch,
    appendMicrodataFile,
    loadSingleSlotFile,
  } = useSession();
  const [subTab, setSubTab] = useState("ntb");

  // Filter Tab 1: Rekap KBLI NTB
  const [ntbQ, setNtbQ] = useState("");
  const [ntbKatFilter, setNtbKatFilter] = useState("");
  const [ntbFlagFilter, setNtbFlagFilter] = useState("");
  const [onlyMinus, setOnlyMinus] = useState(true);
  const [rekapDetail, setRekapDetail] = useState(null);

  // Filter Tab 2: Per Usaha (Ekstrim & Balasan IPAS)
  const [eksQ, setEksQ] = useState("");
  const [eksKatFilter, setEksKatFilter] = useState("");
  const [eksSourceFilter, setEksSourceFilter] = useState("");

  // Modal edit saran per usaha (Tab 2)
  const [activeRec, setActiveRec] = useState(null);
  const [form, setForm] = useState(null);
  const [sendVars, setSendVars] = useState(["pendapatan_utama", "biaya_pembelian", "total_aset"]);
  const [remarkCode, setRemarkCode] = useState("#DC_04");
  const [alasan, setAlasan] = useState("Penyesuaian kewajaran data usaha");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("tab") === "ekstrim") setSubTab("ekstrim");
    }
  }, []);

  const allNtbItems = summary?.datasets?.ntbItems || [];
  const allEksItems = summary?.datasets?.ekstrimRecords || [];
  const ipasDrafts = summary?.datasets?.ipasDrafts || [];
  const ipasExisting = summary?.datasets?.ipasExisting || [];

  const queuedIpasRules = useMemo(() => {
    const s = new Set();
    for (const d of ipasDrafts) if (d?.rule) s.add(String(d.rule).trim());
    for (const e of ipasExisting) if (e?.satker === "3206" && e?.rule) s.add(String(e.rule).trim());
    return s;
  }, [ipasDrafts, ipasExisting]);

  const ntbCategoryOptions = useMemo(() => {
    const map = new Map();
    for (const it of allNtbItems) {
      const cat = it.kategori || "";
      if (!cat) continue;
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allNtbItems]);

  const ntbItems = useMemo(() => {
    const ql = ntbQ.trim().toLowerCase();
    return allNtbItems.filter((it) => {
      if (onlyMinus && it.ntb >= 0) return false;
      if (ntbKatFilter && it.kategori !== ntbKatFilter) return false;
      if (ntbFlagFilter === "IPAS_QUEUED" && !queuedIpasRules.has(String(it.ipas_rule || "").trim())) return false;
      if (ntbFlagFilter === "IPAS_NOT_QUEUED" && queuedIpasRules.has(String(it.ipas_rule || "").trim())) return false;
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
  }, [allNtbItems, ntbQ, ntbKatFilter, ntbFlagFilter, onlyMinus, queuedIpasRules]);

  const eksItems = useMemo(() => {
    const ql = eksQ.trim().toLowerCase();
    return allEksItems.filter((r) => {
      if (eksKatFilter && r.kategori !== eksKatFilter) return false;
      if (eksSourceFilter === "ipas" && !r.from_ipas) return false;
      if (eksSourceFilter === "ekstrim" && r.from_ipas) return false;
      if (ql && !`${r.nama_usaha} ${r.assignment_id} ${r.kbli_akhir} ${r.kategori}`.toLowerCase().includes(ql)) {
        return false;
      }
      return true;
    });
  }, [allEksItems, eksQ, eksKatFilter, eksSourceFilter]);

  const simResult = useMemo(
    () => (form ? runEkstrimSimulation(form) : null),
    [form, runEkstrimSimulation]
  );

  const handleRequestIpas = async (it) => {
    try {
      await addIpasDraft({
        nama: summary?.actor_name || "Tim 3206",
        satker: "3206",
        deskripsi: `Mencari daftar usaha KBLI ${it.kbli} (${it.judul || "-"}) — ${it.n_usaha} usaha, Total NTB Rp ${fmtRp(it.ntb)}`,
        variabel: "semua variabel",
        rule:
          it.ipas_rule ||
          `Kab. Tasikmalaya (3206), KBLI ${it.kbli} — usaha yang perlu dicek rincian NTB-nya`,
      });
      toast.success(`Permintaan daftar ${it.n_usaha} usaha KBLI ${it.kbli} masuk ke menu Permintaan Data (IPAS).`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openDetailFromBusiness = (rec) => {
    const autoSug = rec.suggestion || runEkstrimSimulation(rec);
    const defaultVars = getChangedSuggestionVars(rec, autoSug);
    setActiveRec(rec);
    setSendVars(defaultVars);
    setRemarkCode("#DC_04");
    setAlasan(autoSug?.notes?.[0] || "Penyesuaian kewajaran data usaha");
    setForm({
      kategori: rec.kategori || "G",
      kbli_akhir: rec.kbli_akhir || "",
      total_tk_jk: Number(rec.total_tk_jk || 1),
      pendapatan_utama_tahun: Number(rec.pendapatan_utama_tahun || 0),
      pendapatan_lain_tahun: Number(rec.pendapatan_lain_tahun || 0),
      biaya_upah_tahun: Number(rec.biaya_upah_tahun || 0),
      biaya_produksi_tahun: Number(rec.biaya_produksi_tahun || 0),
      biaya_pembelian_tahun: Number(rec.biaya_pembelian_tahun || 0),
      biaya_operasional_tahun: Number(rec.biaya_operasional_tahun || 0),
      biaya_non_operasional_tahun: Number(rec.biaya_non_operasional_tahun || 0),
      total_aset_tahun: Number(rec.total_aset_tahun || 0),
    });
  };

  const saveSuggestionToDraft = async (targetRec, sim, varKeys, remark, reasonText) => {
    const ubUmkm = targetRec.ub_umkm || "UMKM";
    const varMap = summary?.constants?.std_vars?.[ubUmkm] || {};
    const valueLookup = {
      pendapatan_utama: sim.pendapatan_utama_tahun,
      total_pendapatan: sim.total_pendapatan_tahun,
      biaya_produksi: sim.biaya_produksi_tahun,
      biaya_pembelian: sim.biaya_pembelian_tahun,
      biaya_operasional: sim.biaya_operasional_tahun,
      upah: sim.biaya_upah_tahun,
      total_pengeluaran: sim.total_pengeluaran_tahun,
      total_aset: sim.total_aset_tahun,
    };
    const origValueLookup = {
      pendapatan_utama: Number(targetRec.pendapatan_utama_tahun || 0),
      total_pendapatan: Number(targetRec.total_pendapatan_tahun || 0),
      biaya_produksi: Number(targetRec.biaya_produksi_tahun || 0),
      biaya_pembelian: Number(targetRec.biaya_pembelian_tahun || 0),
      biaya_operasional: Number(targetRec.biaya_operasional_tahun || 0),
      upah: Number(targetRec.biaya_upah_tahun || 0),
      total_pengeluaran: Number(targetRec.total_pengeluaran_tahun || 0),
      total_aset: Number(targetRec.total_aset_tahun || 0),
    };

    try {
      const batch = [];
      for (const vk of varKeys) {
        const stdName = varMap[vk];
        if (!stdName) continue;
        batch.push({
          id: `eks_${targetRec.row_key}_${vk}`,
          source: targetRec.from_ipas ? "ipas" : "ekstrim",
          source_key: targetRec.row_key,
          id_assignment: targetRec.assignment_id || "",
          index_1: targetRec.index1 || "",
          code_identity: targetRec.code_identity || "",
          nama_usaha: targetRec.nama_usaha,
          ub_umkm: ubUmkm,
          variabel: stdName,
          deskripsi: `${remark}: ${reasonText}`.trim(),
          nilai_asal: origValueLookup[vk] ?? null,
          nilai_usulan: valueLookup[vk] ?? 0,
          tindak_lanjut: "Belum",
          keterangan: reasonText,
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
    if (!activeRec || !simResult) return;
    const ok = await saveSuggestionToDraft(activeRec, simResult, sendVars, remarkCode, alasan);
    if (ok) setActiveRec(null);
  };

  const handleDirectAccept = async (rec) => {
    const sug = rec.suggestion || runEkstrimSimulation(rec);
    const changed = getChangedSuggestionVars(rec, sug);
    const reasonText = sug?.notes?.[0] || "Penyesuaian kewajaran data usaha";
    await saveSuggestionToDraft(rec, sug, changed, "#DC_04", reasonText);
  };

  const toggleVar = (vk) => {
    setSendVars((prev) => (prev.includes(vk) ? prev.filter((x) => x !== vk) : [...prev, vk]));
  };

  const audit = simResult?.audit;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Nilai Minus &amp; Data Ekstrim</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Tahap 1: Cari KBLI NTB minus untuk dimintakan daftar usahanya (IPAS) → Tahap 2: Beri saran perbaikan per usaha.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs">
          <button
            type="button"
            onClick={() => setSubTab("ntb")}
            className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
              subTab === "ntb" ? "bg-orange-600 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            1. Rekap KBLI NTB Minus ({summary?.ntb?.ntb_minus_count || 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("ekstrim")}
            className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
              subTab === "ekstrim" ? "bg-orange-600 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            2. Per Usaha: Ekstrim &amp; IPAS ({allEksItems.length})
          </button>
        </div>
      </div>

      {/* Penjelasan Jelas Tujuan & Output Halaman */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-orange-200/80 bg-orange-50/50 p-4 text-xs md:grid-cols-2">
        <div className="flex gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
          <div>
            <div className="font-semibold text-slate-900">
              Tujuan Tab 1 (Rekap KBLI NTB Minus): Cari Sumber Masalah Gabungan
            </div>
            <p className="mt-0.5 text-slate-600">
              Angka pada tab ini adalah <b>total gabungan</b> dari sekian banyak usaha dalam 1 kode KBLI (kolom{" "}
              <em>Banyaknya Usaha</em> menunjukkan jumlah usahanya). Karena belum ada nama &amp; ID masing-masing usaha,{" "}
              <b>output Tab 1 adalah klik &quot;Minta Daftar (IPAS)&quot;</b> agar Tim IT Provinsi menarik daftar individu usaha di balik KBLI tersebut.
            </p>
          </div>
        </div>
        <div className="flex gap-2.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold text-slate-900">
              Tujuan Tab 2 (Per Usaha: Ekstrim &amp; IPAS): Beri Saran &amp; Kirim ke Konfirmasi
            </div>
            <p className="mt-0.5 text-slate-600">
              Setelah menerima file Excel balasan dari folder <b>Cek IPAS</b> (atau dari{" "}
              <span className="font-mono">Data_Ekstrim.xlsx</span>), unggah di Tab 2. Baru di sini sistem memberi{" "}
              <b>Saran Angka Wajar per masing-masing usaha</b> untuk dikirim ke Draft Konfirmasi Data.
            </p>
          </div>
        </div>
      </div>

      {subTab === "ntb" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={ntbQ}
                onChange={(e) => setNtbQ(e.target.value)}
                placeholder="Cari kode KBLI (mis. 46323) atau kegiatan usaha..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-500 focus:bg-white"
              />
            </div>

            <select
              value={ntbKatFilter}
              onChange={(e) => setNtbKatFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-3"
            >
              <option value="">Semua Kategori ({allNtbItems.length} KBLI)</option>
              {ntbCategoryOptions.map(([cat, cnt]) => (
                <option key={cat} value={cat}>
                  Kategori {cat} — {NTB_RATIO_RANGES[cat]?.label?.slice(0, 28) || ""} ({cnt})
                </option>
              ))}
            </select>

            <select
              value={ntbFlagFilter}
              onChange={(e) => setNtbFlagFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-2"
            >
              <option value="">Semua Penyebab</option>
              <option value="KEMBAR_PROD_BELI">Biaya Produksi &amp; Beli Kembar</option>
              <option value="NON_G_ADA_PEMBELIAN">Non-G Ada Biaya Beli</option>
              <option value="RASIO_NTB_LUAR_RENTANG">Margin Tidak Biasa</option>
              <option value="TK_NOL">Pekerja 0</option>
              <option value="IPAS_NOT_QUEUED">Belum Diminta IPAS</option>
              <option value="IPAS_QUEUED">Sudah Diminta IPAS</option>
            </select>

            <label className="flex cursor-pointer items-center justify-end gap-2 text-xs font-medium text-slate-700 md:col-span-2">
              <input
                type="checkbox"
                checked={onlyMinus}
                onChange={(e) => setOnlyMinus(e.target.checked)}
              />
              <span>NTB Minus saja</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Menampilkan <b>{ntbItems.length}</b> kode KBLI ({ntbItems.reduce((acc, x) => acc + (x.n_usaha || 0), 0)} total usaha).
            </span>
            <button
              type="button"
              onClick={() => setSubTab("ekstrim")}
              className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:underline"
            >
              Sudah terima file Excel balasan IPAS? Buka Tab Per Usaha <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Kategori, KBLI &amp; Kegiatan</th>
                    <th className="px-4 py-3 font-semibold">Jumlah Usaha (Isi Rekap)</th>
                    <th className="px-4 py-3 font-semibold">Total Angka Gabungan</th>
                    <th className="px-4 py-3 font-semibold">Diagnosa Masalah</th>
                    <th className="px-4 py-3 text-right font-semibold">Output: Minta Daftar Usaha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allNtbItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                        <div>Belum ada file Tabulasi NTB per KBLI yang dimuat.</div>
                        <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700">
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
                      </td>
                    </tr>
                  ) : ntbItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                        Tidak ada KBLI yang cocok dengan filter tersebut.
                      </td>
                    </tr>
                  ) : (
                    ntbItems.slice(0, 120).map((it) => {
                      const alreadyIpas = queuedIpasRules.has(String(it.ipas_rule || "").trim());
                      return (
                        <tr key={it.kbli} className="hover:bg-slate-50/70">
                          <td className="max-w-xs px-4 py-3 align-top">
                            <div className="flex items-center gap-1.5">
                              <Badge tone="slate">Kat. {it.kategori || "-"}</Badge>
                              <span className="font-mono font-bold text-slate-900">{it.kbli}</span>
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
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <span className="text-slate-600">
              Daftar di bawah adalah <b>per masing-masing usaha</b> yang siap diberi saran angka perbaikan. Unggah file Excel balasan dari folder <b>Cek IPAS</b> di sini:
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
              <Upload className="h-3.5 w-3.5" /> Tambah File Hasil IPAS (.xlsx)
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

          <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={eksQ}
                onChange={(e) => setEksQ(e.target.value)}
                placeholder="Cari nama usaha, ID Assignment, atau kode KBLI..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-500 focus:bg-white"
              />
            </div>

            <select
              value={eksKatFilter}
              onChange={(e) => setEksKatFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-3"
            >
              <option value="">Semua Kategori</option>
              {"ABCDEFGHIJKLMNOPQRSTUV".split("").map((c) => (
                <option key={c} value={c}>
                  Kategori {c}
                </option>
              ))}
            </select>

            <select
              value={eksSourceFilter}
              onChange={(e) => setEksSourceFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none md:col-span-3"
            >
              <option value="">Semua Sumber ({allEksItems.length})</option>
              <option value="ekstrim">Dari Data Ekstrim</option>
              <option value="ipas">Dari File Balasan IPAS</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {allEksItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
                <div>Belum ada Data Ekstrim atau hasil tarikan IPAS yang dimuat.</div>
                <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700">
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
              </div>
            ) : eksItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-8 text-center text-xs text-slate-400">
                Tidak ada usaha yang cocok dengan filter di atas.
              </div>
            ) : (
              eksItems.map((rec) => {
                const sug = rec.suggestion || runEkstrimSimulation(rec);
                const sugAudit = sug?.audit;
                return (
                  <div key={rec.row_key} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-bold text-slate-900">{rec.nama_usaha}</h2>
                          <Badge tone="slate">
                            {rec.kategori} {rec.kbli_akhir} · {rec.ub_umkm}
                          </Badge>
                          {rec.from_ipas && <Badge tone="indigo">Dari File IPAS</Badge>}
                          {rec.already_in_konfirmasi_excel && (
                            <Badge tone="emerald">
                              <CheckCircle2 className="h-3 w-3" /> Sudah di File Konfirmasi
                            </Badge>
                          )}
                          {rec.in_konfirmasi_drafts && <Badge tone="blue">Sudah Masuk Draft Konfirmasi</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          ID: <span className="font-mono">{rec.assignment_id || "-"}</span> · Sheet Tujuan:{" "}
                          {rec.suggested_pjk_sheet} · Pekerja: {fmtRp(rec.total_tk_jk)} orang
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleDirectAccept(rec)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                        >
                          <Check className="h-3.5 w-3.5" /> Terima Saran (#DC_04)
                        </button>
                        <button
                          type="button"
                          onClick={() => openDetailFromBusiness(rec)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Detail / Ubah Angka
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs sm:grid-cols-4">
                      <div>
                        <div className="text-slate-400">Pendapatan Awal</div>
                        <div className="mt-0.5 font-mono font-semibold text-slate-800">
                          Rp {fmtRp(rec.total_pendapatan_tahun)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Pengeluaran Awal</div>
                        <div className="mt-0.5 font-mono font-semibold text-slate-800">
                          Rp {fmtRp(rec.total_pengeluaran_tahun)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Total Aset Awal</div>
                        <div className="mt-0.5 font-mono font-semibold text-slate-800">
                          Rp {fmtRp(rec.total_aset_tahun)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">NTB Awal</div>
                        <div className="mt-0.5 font-mono font-semibold text-slate-800">
                          Rp {fmtRp(rec.audit?.ntb_fasih)}
                        </div>
                      </div>
                    </div>

                    {rec.audit?.issues?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {rec.audit.issues.map((iss, idx) => (
                          <Badge key={idx} tone="amber">
                            {iss}
                          </Badge>
                        ))}
                      </div>
                    )}

                    <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-emerald-800">Saran Perbaikan Angka Usaha (#DC_04)</span>
                        <div className="flex flex-wrap gap-1.5">
                          {sugAudit?.is_mbg ? (
                            <Badge tone="emerald">Pendapatan/Biaya {fmtPct(sugAudit.ratio_mbg)} · Sesuai</Badge>
                          ) : (
                            <>
                              <Badge tone="emerald">NTB/Output {fmtPct(sugAudit?.ratio_ntb)} · Sesuai</Badge>
                              {rec.kategori === "G" && (
                                <Badge tone="emerald">COGS {fmtPct(sugAudit?.ratio_cogs)} · Sesuai</Badge>
                              )}
                              <Badge tone="emerald">Output/Aset {fmtPct(sugAudit?.ratio_aset)} · Sesuai</Badge>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div>
                          <div className="text-slate-500">Saran Pendapatan</div>
                          <div className="font-mono font-bold text-slate-900">
                            Rp {fmtRp(sug.pendapatan_utama_tahun)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Saran Total Biaya</div>
                          <div className="font-mono font-bold text-slate-900">
                            Rp {fmtRp(sug.total_pengeluaran_tahun)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Perkiraan NTB</div>
                          <div className="font-mono font-bold text-emerald-700">
                            Rp {fmtRp(sugAudit?.ntb_fasih)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Saran Total Aset</div>
                          <div className="font-mono font-bold text-slate-900">
                            Rp {fmtRp(sug.total_aset_tahun)}
                          </div>
                        </div>
                      </div>

                      {sug.notes?.length > 0 && (
                        <ul className="list-disc space-y-0.5 pl-4 text-slate-600">
                          {sug.notes.map((n, idx) => (
                            <li key={idx}>{n}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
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
              </div>
              <div>
                <div className="text-slate-400">Pendapatan Utama + Lain</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.total_pendapatan)}</div>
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
                <div className="text-slate-400">Operasional + Non-Ops</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">
                  Rp {fmtRp((rekapDetail.operasional || 0) + (rekapDetail.non_operasional || 0))}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Total Upah/Gaji</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.gaji)}</div>
              </div>
              <div>
                <div className="text-slate-400">Total Aset Gabungan</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-800">Rp {fmtRp(rekapDetail.total_aset)}</div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-400">
                Syarat Pencarian Daftar Usaha (Dikirim ke Kolom Rule IPAS Provinsi)
              </div>
              <div className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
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
              {!queuedIpasRules.has(String(rekapDetail.ipas_rule || "").trim()) && (
                <button
                  type="button"
                  onClick={async () => {
                    await handleRequestIpas(rekapDetail);
                    setRekapDetail(null);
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

      {/* Modal Ubah Angka & Kirim Draft per Individu Usaha (Tab 2) */}
      <Modal
        open={Boolean(activeRec && form)}
        onClose={() => setActiveRec(null)}
        title={`Detail Saran Perbaikan — ${activeRec?.nama_usaha || ""}`}
        subtitle={`Kategori ${form?.kategori || "-"} · KBLI ${form?.kbli_akhir || "-"} · Nilai awal & rasio kewajaran dihitung otomatis.`}
        maxWidth="max-w-3xl"
      >
        {form && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ["pendapatan_utama_tahun", "Pendapatan Utama / Penjualan (Rp)"],
                ["pendapatan_lain_tahun", "Pendapatan Lainnya (Rp)"],
                ["biaya_pembelian_tahun", "Biaya Pembelian Barang Dagangan (Rp)"],
                ["biaya_produksi_tahun", "Biaya Produksi (Rp)"],
                ["biaya_operasional_tahun", "Biaya Operasional (Rp)"],
                ["biaya_upah_tahun", "Upah & Gaji Pekerja (Rp)"],
                ["total_aset_tahun", "Total Nilai Aset (Rp)"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="mb-1 block font-medium text-slate-700">{label}</label>
                  <input
                    type="number"
                    value={form[key] ?? 0}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, [key]: Number(e.target.value || 0) }))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono outline-none focus:border-orange-500"
                  />
                </div>
              ))}
            </div>

            {simResult && (
              <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-slate-500">Saran Pendapatan</div>
                    <div className="font-mono font-bold text-slate-900">
                      Rp {fmtRp(simResult.pendapatan_utama_tahun)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Saran Total Biaya</div>
                    <div className="font-mono font-bold text-slate-900">
                      Rp {fmtRp(simResult.total_pengeluaran_tahun)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Perkiraan NTB</div>
                    <div className="font-mono font-bold text-emerald-700">
                      Rp {fmtRp(simResult.audit?.ntb_fasih)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Saran Total Aset</div>
                    <div className="font-mono font-bold text-slate-900">
                      Rp {fmtRp(simResult.total_aset_tahun)}
                    </div>
                  </div>
                </div>

                <RatioSummaryGrid audit={audit} upahVal={simResult.biaya_upah_tahun} />

                {simResult.notes?.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-slate-600">
                    {simResult.notes.map((n, idx) => (
                      <li key={idx}>{n}</li>
                    ))}
                  </ul>
                )}

                <div className="space-y-3 border-t border-emerald-200/70 pt-3">
                  <div className="font-semibold text-slate-800">
                    Pilih rincian yang akan dikirim ke Draft Konfirmasi Data:
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {[
                      ["pendapatan_utama", "Pendapatan Utama"],
                      ["biaya_pembelian", "Biaya Pembelian"],
                      ["biaya_produksi", "Biaya Produksi"],
                      ["biaya_operasional", "Biaya Operasional"],
                      ["upah", "Upah/Gaji"],
                      ["total_aset", "Total Aset"],
                    ].map(([vk, label]) => (
                      <label key={vk} className="flex cursor-pointer items-center gap-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          checked={sendVars.includes(vk)}
                          onChange={() => toggleVar(vk)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={remarkCode}
                      onChange={(e) => setRemarkCode(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 outline-none"
                    >
                      {Object.entries(summary?.constants?.remark_codes || {}).map(([code, desc]) => (
                        <option key={code} value={code}>
                          {code} — {desc}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={alasan}
                      onChange={(e) => setAlasan(e.target.value)}
                      placeholder="Catatan singkat..."
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 outline-none sm:col-span-2"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveModal}
                      className="rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700"
                    >
                      Masukkan ke Draft Konfirmasi
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
