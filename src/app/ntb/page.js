"use client";

import { useEffect, useMemo, useState } from "react";
import { Calculator, Plus, Search, Sparkles, CheckCircle2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { fmtCompactRp, fmtPct, fmtRp, NTB_FLAG_LABEL } from "@/lib/formatters";
import Badge from "@/components/Badge";
import Modal from "@/components/Modal";

function RatioPill({ label, valuePct, minPct, maxPct, ok, neutralLabel = "" }) {
  const pillClass = neutralLabel
    ? "bg-slate-100 text-slate-600"
    : ok
      ? "bg-emerald-50 text-emerald-700"
      : "bg-amber-50 text-amber-800";
  const pillText = neutralLabel || (ok ? "Sesuai" : "Di luar acuan");
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">{label}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${pillClass}`}>{pillText}</span>
      </div>
      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">{valuePct}</div>
      <div className="text-[11px] text-slate-400">
        {neutralLabel ? `Acuan umum: ${minPct} – ${maxPct}` : `Acuan: ${minPct === maxPct ? minPct : `${minPct} – ${maxPct}`}`}
      </div>
    </div>
  );
}

export default function NtbEkstrimPage() {
  const { summary, addIpasDraft, runEkstrimSimulation, upsertKonfirmasiDraft, appendMicrodataFile } =
    useSession();
  const [subTab, setSubTab] = useState("ntb");

  const [ntbQ, setNtbQ] = useState("");
  const [onlyMinus, setOnlyMinus] = useState(true);

  const [activeRec, setActiveRec] = useState(null);
  const [form, setForm] = useState(null);
  const [simResult, setSimResult] = useState(null);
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
  const eksItems = summary?.datasets?.ekstrimRecords || [];

  const ntbItems = useMemo(() => {
    const ql = ntbQ.trim().toLowerCase();
    return allNtbItems.filter((it) => {
      if (onlyMinus && it.ntb >= 0) return false;
      if (ql && !`${it.kbli} ${it.kategori} ${it.judul}`.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [allNtbItems, ntbQ, onlyMinus]);

  const handleRequestIpas = async (it) => {
    try {
      await addIpasDraft({
        nama: "Tim 3206",
        satker: "3206",
        deskripsi: `Mencari daftar usaha KBLI ${it.kbli} (${it.judul || "-"}) — ${it.n_usaha} usaha, NTB Rp ${fmtRp(it.ntb)}`,
        variabel: "semua variabel",
        rule: it.ipas_rule || `level_2_full_code = '3206' and kbli_akhir = '${it.kbli}'`,
      });
      toast.success(`Permintaan data KBLI ${it.kbli} masuk ke menu Permintaan Data.`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openCalculatorFromBusiness = (rec) => {
    setActiveRec({ ...rec, _is_aggregate: false });
    setSimResult(null);
    setRemarkCode("#DC_04");
    setAlasan("Penyesuaian kewajaran data usaha");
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

  const openCalculatorFromNtb = (it) => {
    setActiveRec({
      _is_aggregate: true,
      row_key: `ntb_${it.kbli}`,
      assignment_id: "",
      index1: "",
      code_identity: "",
      nama_usaha: `Rekap KBLI ${it.kbli} — ${it.judul || "-"}`,
      ub_umkm: "UMKM",
      kategori: it.kategori || "G",
      kbli_akhir: it.kbli || "",
      suggested_pjk_sheet: it.suggested_pjk_sheet || "",
    });
    setSimResult(null);
    setRemarkCode("#DC_04");
    setAlasan(`Usulan kewajaran agregat KBLI ${it.kbli}`);
    setForm({
      kategori: it.kategori || "G",
      kbli_akhir: it.kbli || "",
      total_tk_jk: Number(it.total_tk || 1),
      pendapatan_utama_tahun: Number(it.pendapatan_utama || 0),
      pendapatan_lain_tahun: Number(it.pendapatan_lain || 0),
      biaya_upah_tahun: Number(it.gaji || 0),
      biaya_produksi_tahun: Number(it.biaya_produksi || 0),
      biaya_pembelian_tahun: Number(it.biaya_pembelian || 0),
      biaya_operasional_tahun: Number(it.operasional || 0),
      biaya_non_operasional_tahun: Number(it.non_operasional || 0),
      total_aset_tahun: Number(it.total_aset || 0),
    });
  };

  const handleSimulate = () => {
    if (!form) return;
    const res = runEkstrimSimulation(form);
    setSimResult(res);
    toast.success("Perhitungan angka & persentase rasio selesai.");
  };

  const handleSaveToKonfirmasi = async () => {
    if (!activeRec || !simResult) return;
    const ubUmkm = activeRec.ub_umkm || "UMKM";
    const varMap = summary?.constants?.std_vars?.[ubUmkm] || {};
    const valueLookup = {
      pendapatan_utama: simResult.pendapatan_utama_tahun,
      total_pendapatan: simResult.total_pendapatan_tahun,
      biaya_produksi: simResult.biaya_produksi_tahun,
      biaya_pembelian: simResult.biaya_pembelian_tahun,
      biaya_operasional: simResult.biaya_operasional_tahun,
      upah: simResult.biaya_upah_tahun,
      total_pengeluaran: simResult.total_pengeluaran_tahun,
      total_aset: simResult.total_aset_tahun,
    };

    try {
      let saved = 0;
      for (const vk of sendVars) {
        const stdName = varMap[vk];
        if (!stdName) continue;
        await upsertKonfirmasiDraft({
          id: `eks_${activeRec.row_key}_${vk}`,
          source: activeRec._is_aggregate ? "ntb" : "ekstrim",
          source_key: activeRec.row_key,
          id_assignment: activeRec.assignment_id || "",
          index_1: activeRec.index1 || "",
          code_identity: activeRec.code_identity || "",
          nama_usaha: activeRec.nama_usaha,
          ub_umkm: ubUmkm,
          variabel: stdName,
          deskripsi: `${remarkCode}: ${alasan}`.trim(),
          nilai_usulan: valueLookup[vk] ?? 0,
          tindak_lanjut: "Belum",
          keterangan: alasan,
          kategori: activeRec.kategori,
          kbli: activeRec.kbli_akhir,
          target_sheet: activeRec.suggested_pjk_sheet || "",
        });
        saved += 1;
      }
      toast.success(`${saved} rincian usulan dimasukkan ke draft Hasil & Export.`);
      setActiveRec(null);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const toggleVar = (vk) => {
    setSendVars((prev) => (prev.includes(vk) ? prev.filter((x) => x !== vk) : [...prev, vk]));
  };

  const audit = simResult?.audit;
  const kat = simResult?.kategori || form?.kategori || "G";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Nilai Minus &amp; Data Ekstrim</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Cek kode KBLI bernilai tambah minus serta {eksItems.length} usaha berangka janggal.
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
            KBLI NTB Minus ({summary?.ntb?.ntb_minus_count || 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("ekstrim")}
            className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
              subTab === "ekstrim" ? "bg-orange-600 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Data Ekstrim &amp; IPAS ({eksItems.length})
          </button>
        </div>
      </div>

      {subTab === "ntb" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={ntbQ}
                onChange={(e) => setNtbQ(e.target.value)}
                placeholder="Cari kode KBLI atau nama kegiatan..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-500 focus:bg-white"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyMinus}
                onChange={(e) => setOnlyMinus(e.target.checked)}
              />
              <span>Tampilkan yang NTB Minus saja</span>
            </label>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">KBLI &amp; Kegiatan</th>
                    <th className="px-4 py-3 font-semibold">Usaha</th>
                    <th className="px-4 py-3 font-semibold">Pendapatan</th>
                    <th className="px-4 py-3 font-semibold">Nilai Tambah (NTB)</th>
                    <th className="px-4 py-3 font-semibold">Catatan</th>
                    <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allNtbItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        Belum ada data Tabulasi NTB. Muat file di menu Beranda terlebih dahulu.
                      </td>
                    </tr>
                  ) : (
                    ntbItems.slice(0, 120).map((it) => (
                      <tr key={it.kbli} className="hover:bg-slate-50/70">
                        <td className="max-w-xs px-4 py-3 align-top">
                          <div className="font-mono font-semibold text-slate-900">
                            {it.kategori || "-"} {it.kbli}
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-slate-500">{it.judul || "-"}</div>
                        </td>
                        <td className="px-4 py-3 align-top font-mono text-slate-700">{it.n_usaha}</td>
                        <td className="px-4 py-3 align-top font-mono text-slate-700">
                          {fmtCompactRp(it.total_pendapatan)}
                        </td>
                        <td className="px-4 py-3 align-top font-mono font-semibold text-rose-600">
                          {fmtCompactRp(it.ntb)}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap gap-1">
                            {(it.flags || []).slice(0, 2).map((f) => {
                              const info = NTB_FLAG_LABEL[f] || { text: "Perlu Dicek", tone: "slate" };
                              return (
                                <Badge key={f} tone={info.tone}>
                                  {info.text}
                                </Badge>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCalculatorFromNtb(it)}
                              className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 font-medium text-white hover:bg-orange-700"
                            >
                              <Calculator className="h-3 w-3" /> Simulasi
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRequestIpas(it)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Plus className="h-3 w-3" /> Minta Daftar (IPAS)
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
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
              Data Ekstrim sudah berisi rincian individu usaha. Anda juga bisa menambah file Excel hasil tarikan IPAS dari Provinsi:
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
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

          <div className="grid grid-cols-1 gap-4">
            {eksItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
                Belum ada data Ekstrim atau hasil tarikan IPAS. Muat file di menu Beranda atau tombol di atas.
              </div>
            ) : (
              eksItems.map((rec) => (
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
                        {rec.in_konfirmasi_drafts && <Badge tone="blue">Ada di Draft</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Sheet Tujuan: {rec.suggested_pjk_sheet} · Pekerja: {fmtRp(rec.total_tk_jk)} orang
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => openCalculatorFromBusiness(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                    >
                      <Calculator className="h-3.5 w-3.5" /> Hitung Angka Usulan
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs sm:grid-cols-4">
                    <div>
                      <div className="text-slate-400">Total Pendapatan</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-800">
                        Rp {fmtRp(rec.total_pendapatan_tahun)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Total Pengeluaran</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-800">
                        Rp {fmtRp(rec.total_pengeluaran_tahun)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Total Aset</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-800">
                        Rp {fmtRp(rec.total_aset_tahun)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Jumlah Pekerja</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-800">
                        {fmtRp(rec.total_tk_jk)} orang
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
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(activeRec && form)}
        onClose={() => setActiveRec(null)}
        title={`Kalkulator Usulan — ${activeRec?.nama_usaha || ""}`}
        subtitle={`Kategori ${form?.kategori || "-"} · Simulasi perhitungan & pengecekan persentase rasio kewajaran.`}
        maxWidth="max-w-3xl"
      >
        {form && (
          <div className="space-y-5 text-xs">
            {activeRec?._is_aggregate && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-amber-900">
                <strong>Catatan Data Rekap KBLI:</strong> Data ini merupakan total gabungan semua usaha di KBLI{" "}
                <span className="font-mono font-semibold">{activeRec.kbli_akhir}</span> (belum memiliki ID usaha
                individu). Untuk perbaikan individu usaha, ajukan dulu lewat <em>Minta Daftar (IPAS)</em> lalu muat
                file hasilnya di tab Data Ekstrim &amp; IPAS.
              </div>
            )}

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

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSimulate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700"
              >
                <Sparkles className="h-3.5 w-3.5" /> Hitung Angka Wajar
              </button>
            </div>

            {simResult && (
              <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-slate-500">Pendapatan Utama</div>
                    <div className="font-mono font-bold text-slate-900">
                      Rp {fmtRp(simResult.pendapatan_utama_tahun)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Total Biaya</div>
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
                    <div className="text-slate-500">Total Aset</div>
                    <div className="font-mono font-bold text-slate-900">
                      Rp {fmtRp(simResult.total_aset_tahun)}
                    </div>
                  </div>
                </div>

                {/* Indikator Persentase (%) vs Syarat Kategori */}
                {audit && (
                  <div className="space-y-2 border-t border-emerald-200/70 pt-3">
                    <div className="font-semibold text-slate-800">
                      Persentase Rasio Hasil vs Syarat Kategori {kat} ({audit.ref_label || "-"})
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {audit.is_mbg && (
                        <RatioPill
                          label="Pendapatan / Total Biaya (MBG 56290)"
                          valuePct={fmtPct(audit.ratio_mbg)}
                          minPct="115,0%"
                          maxPct="120,0%"
                          ok={audit.ratio_mbg >= 1.15 && audit.ratio_mbg <= 1.2}
                        />
                      )}
                      <RatioPill
                        label={`NTB / Output (Kat. ${kat})`}
                        valuePct={fmtPct(audit.ratio_ntb)}
                        minPct={fmtPct(Math.max(0, (audit.ref_min || 0) - 0.05))}
                        maxPct={fmtPct((audit.ref_max || 0) + 0.05)}
                        ok={
                          audit.ratio_ntb >= (audit.ref_min || 0) - 0.05 &&
                          audit.ratio_ntb <= (audit.ref_max || 0) + 0.05
                        }
                        neutralLabel={
                          audit.is_mbg
                            ? "Non-Acuan MBG"
                            : audit.is_special &&
                                (audit.ratio_ntb < (audit.ref_min || 0) - 0.05 ||
                                  audit.ratio_ntb > (audit.ref_max || 0) + 0.05)
                              ? "Khusus (Dipertahankan)"
                              : ""
                        }
                      />
                      {kat === "G" && (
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
                        ok={audit.ratio_aset >= 0.2 && audit.ratio_aset <= 0.4}
                        neutralLabel={
                          audit.is_mbg
                            ? "Non-Acuan MBG"
                            : audit.is_special && (audit.ratio_aset < 0.2 || audit.ratio_aset > 0.4)
                              ? "Khusus (Dipertahankan)"
                              : ""
                        }
                      />
                      {simResult.biaya_upah_tahun > 0 && (
                        <RatioPill
                          label="Upah / NTB"
                          valuePct={fmtPct(audit.ratio_upah)}
                          minPct="40,0%"
                          maxPct="60,0%"
                          ok={audit.ratio_upah >= 0.4 && audit.ratio_upah <= 0.6}
                          neutralLabel={
                            audit.is_mbg
                              ? "Non-Acuan MBG"
                              : audit.is_special && (audit.ratio_upah < 0.4 || audit.ratio_upah > 0.6)
                                ? "Khusus (Dipertahankan)"
                                : ""
                          }
                        />
                      )}
                    </div>
                  </div>
                )}

                {simResult.notes?.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-slate-600">
                    {simResult.notes.map((n, idx) => (
                      <li key={idx}>{n}</li>
                    ))}
                  </ul>
                )}

                <div className="space-y-3 border-t border-emerald-200/70 pt-3">
                  <div className="font-semibold text-slate-800">
                    Pilih rincian yang akan dikirim ke Draft Konfirmasi:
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
                      onClick={handleSaveToKonfirmasi}
                      className="rounded-xl bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800"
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
