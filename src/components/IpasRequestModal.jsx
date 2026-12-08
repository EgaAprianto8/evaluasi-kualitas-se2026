"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { fmtCompactRp, fmtRp } from "@/lib/formatters";
import Modal from "@/components/Modal";

const IPAS_TEMPLATES = [
  {
    key: "kbli_minus",
    label: "Usaha per Kode KBLI (NTB Minus)",
    deskripsi: "Mencari daftar usaha KBLI tertentu dengan total biaya > pendapatan (NTB minus)",
    rule: "Kab. Tasikmalaya (3206), KBLI [isi 5 digit]\n- total biaya > pendapatan (NTB minus)",
  },
  {
    key: "tk_ekstrim",
    label: "Tenaga Kerja Tidak Wajar",
    deskripsi: "Mencari usaha dengan jumlah tenaga kerja >= 100 orang di Kab. Tasikmalaya",
    rule: "Kab. Tasikmalaya (3206), jml_tenaga_kerja >= 100",
  },
  {
    key: "isian_9999",
    label: "Isian Kode Pengisi (9999 / 99999)",
    deskripsi: "Mencari usaha dengan isian angka pengisi 9999 pada komponen keuangan",
    rule: "Kab. Tasikmalaya (3206), komponen keuangan mengandung angka 9999",
  },
  {
    key: "nama_usaha",
    label: "Cari Nama Usaha Tertentu",
    deskripsi: "Mencari usaha spesifik sesuai nama perusahaan",
    rule: "nama_usaha = [isi nama usaha] dan kab = 3206",
  },
];

export const IPAS_RULE_CONDITIONS = [
  {
    key: "ALL_KBLI",
    label: "Tarik semua usaha di KBLI ini",
    clause: "semua usaha pada KBLI ini",
    hint: "Paling aman bila jumlah usahanya sedikit (mis. <= 15 unit)",
  },
  {
    key: "NTB_MINUS",
    label: "Biaya > Pendapatan (NTB Minus)",
    clause: "total biaya > pendapatan (NTB minus)",
    hint: "Mencari usaha individu penyumbang NTB negatif",
  },
  {
    key: "NON_G_BELI",
    label: "Non-G Mengisi Biaya Pembelian",
    clause: "usaha non-perdagangan yang mengisi biaya pembelian barang (R26c > 0)",
    hint: "Untuk sektor selain G yang seharusnya memakai Biaya Produksi",
  },
  {
    key: "PEND_NOL",
    label: "Pendapatan = 0 (Ada Biaya)",
    clause: "pendapatan = 0 padahal terdapat biaya pengeluaran",
    hint: "Mengindikasikan pendapatan lupa terisi atau masih kosong",
  },
  {
    key: "ASET_NOL",
    label: "Aset = 0 (Berpendapatan)",
    clause: "nilai total aset = 0 padahal usaha berpendapatan",
    hint: "Nilai aset belum terisi di kuesioner",
  },
  {
    key: "TK_EKSTRIM",
    label: "Pekerja = 0 atau >= 100",
    clause: "jumlah tenaga kerja = 0 atau >= 100 orang",
    hint: "Mendeteksi pekerja belum terisi atau kelebihan nol",
  },
  {
    key: "BIAYA_GT_TOTAL",
    label: "Rincian > Total Biaya",
    clause: "rincian komponen biaya > total pengeluaran",
    hint: "Mendeteksi selisih komponen vs total pengeluaran",
  },
  {
    key: "MBG_56290",
    onlyKbli: "56290",
    label: "Rasio MBG 56290 (< 115% / > 120%)",
    clause: "pendapatan/total biaya < 115% atau > 120% (khusus MBG 56290)",
    hint: "Perlakuan khusus KBLI 56290 (MBG/SPPG): kewajaran pendapatan 115%–120% dari total biaya",
  },
  {
    key: "RASIO_LUAR",
    label: "Rasio NTB di Luar Kebiasaan Sektor",
    clause: "rasio NTB/output di luar kewajaran sektor",
    hint: "Mendeteksi margin usaha yang tidak wajar di sektornya",
  },
  {
    key: "ISIAN_9999",
    label: "Isian Angka 999 / 9999",
    clause: "komponen keuangan mengandung angka 999 atau 9999",
    hint: "Mendeteksi kode pengisi tidak wajar",
  },
  {
    key: "SORT_DEFISIT",
    label: "Urutkan NTB Terendah",
    clause: "urutkan dari nilai NTB terkecil/paling minus",
    hint: "Memprioritaskan usaha penyumbang defisit terbesar",
  },
];

function extractKbliFromText(text = "") {
  const m = String(text || "").match(/\bKBLI\s+(\d{5})\b/i);
  return m ? m[1] : "";
}

function toggleClauseLineInRule(currentRule, clause) {
  const cleanClause = String(clause || "").trim();
  const lines = String(currentRule || "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "");
  const needle = cleanClause.toLowerCase();
  const existingIdx = lines.findIndex((l) => l.toLowerCase().includes(needle));
  if (existingIdx >= 0) {
    lines.splice(existingIdx, 1);
    return lines.join("\n") || "Kab. Tasikmalaya (3206)";
  }
  if (lines.length === 0) {
    return `Kab. Tasikmalaya (3206)\n- ${cleanClause}`;
  }
  return `${lines.join("\n")}\n- ${cleanClause}`;
}

export default function IpasRequestModal({
  open,
  onClose,
  summary,
  mode = "create",
  initialDraft = null,
  ntbItem = null,
  showNtbSelector = true,
  onSubmit,
}) {
  const [selectedNtbKey, setSelectedNtbKey] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [varMode, setVarMode] = useState("ALL");
  const [selectedVars, setSelectedVars] = useState([]);
  const [varSearch, setVarSearch] = useState("");
  const [customVariabel, setCustomVariabel] = useState("");
  const [rule, setRule] = useState("Kab. Tasikmalaya (3206), ");
  const [busy, setBusy] = useState(false);

  const allNtbItems = summary?.datasets?.ntbItems || [];
  const ntbKbliOptions = useMemo(() => {
    return [...allNtbItems].sort((a, b) => {
      const aNeg = Number(a.ntb || 0) < 0 ? 0 : 1;
      const bNeg = Number(b.ntb || 0) < 0 ? 0 : 1;
      if (aNeg !== bNeg) return aNeg - bNeg;
      return Number(a.ntb || 0) - Number(b.ntb || 0);
    });
  }, [allNtbItems]);

  const ipasVarsCombined = useMemo(() => {
    const list = new Set([
      ...Object.values(summary?.constants?.std_vars?.UMKM || {}),
      ...Object.values(summary?.constants?.std_vars?.UB || {}),
      ...(summary?.constants?.vars_umkm || []),
      ...(summary?.constants?.vars_ub || []),
    ]);
    return Array.from(list).filter(Boolean);
  }, [summary]);

  const filteredVars = useMemo(() => {
    const ql = varSearch.trim().toLowerCase();
    return ipasVarsCombined.filter((v) => !ql || v.toLowerCase().includes(ql));
  }, [ipasVarsCombined, varSearch]);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setVarSearch("");

    if (ntbItem) {
      const key = ntbItem.row_key || ntbItem.kbli || "";
      const kbliLabel = ntbItem.kbli || "Kosong";
      setSelectedNtbKey(key);
      setDeskripsi(
        `Mencari daftar usaha KBLI ${kbliLabel} (${ntbItem.judul || "-"}) — ${ntbItem.n_usaha} usaha, Total NTB Rp ${fmtRp(ntbItem.ntb)}`
      );
      setRule(
        ntbItem.ipas_rule ||
          `Kab. Tasikmalaya (3206), KBLI ${kbliLabel} — usaha yang perlu dicek rincian NTB-nya`
      );
      setVarMode("ALL");
      setSelectedVars([]);
      setCustomVariabel("");
      return;
    }

    if (initialDraft) {
      const matchKbli = extractKbliFromText(initialDraft.rule) || extractKbliFromText(initialDraft.deskripsi);
      const matchItem = matchKbli ? ntbKbliOptions.find((x) => x.kbli === matchKbli) : null;
      setSelectedNtbKey(matchItem ? matchItem.row_key || matchItem.kbli : "");
      setDeskripsi(initialDraft.deskripsi || "");
      setRule(initialDraft.rule || "Kab. Tasikmalaya (3206), ");
      const rawVar = String(initialDraft.variabel || "").trim();
      if (!rawVar || /^semua\s+variabel$/i.test(rawVar)) {
        setVarMode("ALL");
        setSelectedVars([]);
        setCustomVariabel("");
      } else {
        setVarMode("CUSTOM");
        let remaining = rawVar;
        const matched = [];
        for (const known of ipasVarsCombined) {
          if (remaining.includes(known)) {
            matched.push(known);
            remaining = remaining.replace(known, "");
          }
        }
        const leftover = remaining
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .join(", ");
        setSelectedVars(matched);
        setCustomVariabel(leftover);
      }
      return;
    }

    setSelectedNtbKey("");
    setDeskripsi("");
    setRule("Kab. Tasikmalaya (3206), ");
    setVarMode("ALL");
    setSelectedVars([]);
    setCustomVariabel("");
  }, [open, ntbItem, initialDraft, ntbKbliOptions, ipasVarsCombined]);

  const activeContextItem = useMemo(() => {
    if (ntbItem) return ntbItem;
    if (selectedNtbKey) {
      return ntbKbliOptions.find((x) => (x.row_key || x.kbli) === selectedNtbKey) || null;
    }
    return null;
  }, [ntbItem, selectedNtbKey, ntbKbliOptions]);

  const handleSelectNtbKbli = (rowKey) => {
    setSelectedNtbKey(rowKey);
    if (!rowKey) return;
    const it = ntbKbliOptions.find((x) => (x.row_key || x.kbli) === rowKey);
    if (!it) return;
    const kbliLabel = it.kbli || "Kosong";
    setDeskripsi(
      `Mencari daftar usaha KBLI ${kbliLabel} (${it.judul || "-"}) — ${it.n_usaha} usaha, Total NTB Rp ${fmtRp(it.ntb)}`
    );
    setRule(
      it.ipas_rule ||
        `Kab. Tasikmalaya (3206), KBLI ${kbliLabel} — usaha yang perlu dicek rincian NTB-nya`
    );
  };

  const applyTemplate = (tpl) => {
    setSelectedNtbKey("");
    setDeskripsi(tpl.deskripsi);
    setRule(tpl.rule);
  };

  const handleAddConditionChip = (cond) => {
    const kbliCode = activeContextItem?.kbli || extractKbliFromText(rule);
    if (cond.key === "ALL_KBLI" && kbliCode) {
      const unitInfo = activeContextItem?.n_usaha ? ` (${activeContextItem.n_usaha} usaha)` : "";
      setRule(`Kab. Tasikmalaya (3206), KBLI ${kbliCode}\n- semua usaha pada KBLI ini${unitInfo}`);
      return;
    }
    setRule((prev) => toggleClauseLineInRule(prev, cond.clause));
  };

  const toggleSelectedVar = (v) => {
    setSelectedVars((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));
  };

  const isMbg56290Context =
    activeContextItem?.kbli === "56290" || /\b56290\b/.test(rule) || /\b56290\b/.test(deskripsi);

  const visibleConditions = useMemo(
    () =>
      IPAS_RULE_CONDITIONS.filter(
        (cond) =>
          !cond.onlyKbli ||
          (cond.onlyKbli === "56290" && isMbg56290Context) ||
          rule.toLowerCase().includes(cond.clause.toLowerCase())
      ),
    [isMbg56290Context, rule]
  );

  const combinedCustomVariabel = useMemo(
    () => [selectedVars.join(", "), customVariabel.trim()].filter(Boolean).join(", "),
    [selectedVars, customVariabel]
  );

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const resolvedVar =
      varMode === "ALL" ? "semua variabel" : combinedCustomVariabel || "semua variabel";
    setBusy(true);
    try {
      await onSubmit({
        deskripsi: deskripsi.trim(),
        variabel: resolvedVar,
        rule: rule.trim(),
      });
    } finally {
      setBusy(false);
    }
  };

  const modalTitle =
    mode === "edit"
      ? "Edit Permintaan Data (IPAS)"
      : ntbItem
        ? `Ajukan Permintaan IPAS — KBLI ${ntbItem.kbli || "Kosong"}`
        : "Buat Permintaan Data (IPAS)";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={modalTitle}
      subtitle="Atur deskripsi, variabel yang diminta, dan syarat kriteria (Kolom Rule) sebelum masuk ke antrean IPAS."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleFormSubmit} className="space-y-4 text-xs">
        {activeContextItem && (
          <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-3.5 py-2.5 text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                <span className="font-mono text-orange-700">
                  {activeContextItem.kategori || "-"} {activeContextItem.kbli || "Kosong"}
                </span>{" "}
                — {activeContextItem.judul || "Tanpa Judul"}
              </div>
              <div className="font-mono text-[11px] font-semibold text-slate-700">
                {fmtRp(activeContextItem.n_usaha)} usaha · Total NTB{" "}
                <span className={activeContextItem.ntb < 0 ? "text-rose-600" : "text-emerald-700"}>
                  {fmtCompactRp(activeContextItem.ntb)}
                </span>
              </div>
            </div>
          </div>
        )}

        {showNtbSelector && !ntbItem && (
          <div>
            <label className="mb-1 block font-medium text-slate-700">
              Pilih KBLI dari Halaman NTB (Opsional)
            </label>
            <select
              value={selectedNtbKey}
              onChange={(e) => handleSelectNtbKbli(e.target.value)}
              disabled={ntbKbliOptions.length === 0}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-orange-500 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="">
                {ntbKbliOptions.length > 0
                  ? "— Pilih KBLI dari daftar Tabulasi NTB —"
                  : "Belum ada data Tabulasi NTB yang dimuat"}
              </option>
              {ntbKbliOptions.map((it) => {
                const key = it.row_key || it.kbli;
                return (
                  <option key={key} value={key}>
                    {it.kbli || "Kosong"} — {it.judul || "Tanpa Judul"} ({fmtRp(it.n_usaha)} usaha · NTB{" "}
                    {fmtCompactRp(it.ntb)})
                  </option>
                );
              })}
            </select>
          </div>
        )}

        {!ntbItem && (
          <div>
            <div className="mb-1.5 font-medium text-slate-700">Contoh Cepat (Klik untuk Mengisi):</div>
            <div className="flex flex-wrap gap-1.5">
              {IPAS_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block font-medium text-slate-700">
            Apa yang Ingin Dicari? (Kolom Deskripsi)
          </label>
          <input
            required
            type="text"
            value={deskripsi}
            onChange={(e) => setDeskripsi(e.target.value)}
            placeholder="Contoh: Mencari daftar usaha KBLI 46323 dengan NTB minus di Kab. Tasikmalaya"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-orange-500"
          />
        </div>

        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-700">
              Tambahkan Kriteria Pencarian ke Kolom Rule
            </span>
            <span className="text-[11px] text-slate-400">
              Klik chip untuk menambah atau menghapus kriteria sebagai baris baru
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {visibleConditions.map((cond) => {
              const active = rule.toLowerCase().includes(cond.clause.toLowerCase());
              return (
                <button
                  key={cond.key}
                  type="button"
                  title={cond.hint}
                  onClick={() => handleAddConditionChip(cond)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? cond.onlyKbli
                        ? "border-indigo-400 bg-indigo-100 text-indigo-800"
                        : "border-orange-400 bg-orange-100 text-orange-800"
                      : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:bg-orange-50"
                  }`}
                >
                  <Plus className="h-3 w-3" /> {cond.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium text-slate-700">
            Syarat / Kriteria Pencarian (Kolom Rule — Bahasa Jelas / Kriteria Angka)
          </label>
          <textarea
            required
            rows={5}
            value={rule}
            onChange={(e) => setRule(e.target.value)}
            placeholder={"Contoh:\nKab. Tasikmalaya (3206), KBLI 43212\n- total biaya > pendapatan (NTB minus)"}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 leading-relaxed outline-none focus:border-orange-500"
          />
          <p className="mt-1 text-[11px] text-slate-400">
            Sebutkan wilayah (<b>3206</b>), KBLI/kategori, serta 1 atau lebih baris kondisi usaha yang dicari (Enter untuk baris baru).
          </p>
        </div>

        <div className="space-y-2">
          <label className="block font-medium text-slate-700">Variabel / Kolom Data yang Diminta</label>
          <div className="flex flex-wrap gap-4">
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input
                type="radio"
                name="varMode"
                checked={varMode === "ALL"}
                onChange={() => setVarMode("ALL")}
              />
              <span>Semua Variabel (Disarankan oleh Provinsi)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input
                type="radio"
                name="varMode"
                checked={varMode === "CUSTOM"}
                onChange={() => setVarMode("CUSTOM")}
              />
              <span>Pilih Variabel Tertentu</span>
            </label>
          </div>
          <p className="text-[11px] text-slate-400">
            Gunakan <b>Pilih Variabel Tertentu</b> hanya bila ingin meminta rincian kuesioner tertentu saja dari Tim IT (hasil centang otomatis masuk ke daftar variabel yang diminta).
          </p>

          {varMode === "CUSTOM" && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Variabel Terpilih ({selectedVars.length})
                  </span>
                  {selectedVars.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedVars([])}
                      className="text-[11px] font-medium text-rose-600 hover:underline"
                    >
                      Bersihkan centang
                    </button>
                  )}
                </div>
                {selectedVars.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-400">
                    Centang rincian di bawah untuk memasukkannya ke permintaan (atau biarkan kosong bila ingin mengetik manual).
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedVars.map((v) => (
                      <span
                        key={v}
                        className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800"
                      >
                        <span>{v}</span>
                        <button
                          type="button"
                          onClick={() => toggleSelectedVar(v)}
                          className="rounded p-0.5 hover:bg-orange-100"
                          title="Hapus variabel"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={varSearch}
                  onChange={(e) => setVarSearch(e.target.value)}
                  placeholder="Cari rincian kuesioner (mis. KBLI, Pekerja, Pendapatan, Biaya)..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 outline-none"
                />
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                {filteredVars.slice(0, 40).map((v) => (
                  <label key={v} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={selectedVars.includes(v)}
                      onChange={() => toggleSelectedVar(v)}
                    />
                    <span className="text-slate-700">{v}</span>
                  </label>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Tambah Nama Kolom Manual (Opsional)
                </label>
                <input
                  type="text"
                  value={customVariabel}
                  onChange={(e) => setCustomVariabel(e.target.value)}
                  placeholder="Contoh: nama_usaha, alamat, no_hp..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 outline-none focus:border-orange-500"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-700"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {busy
              ? "Menyimpan..."
              : mode === "edit"
                ? "Simpan Perubahan"
                : "Masukkan ke Antrean IPAS"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
