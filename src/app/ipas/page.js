"use client";

import { useMemo, useState } from "react";
import { Download, Info, Lock, Plus, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import { isOwnedByOtherActor } from "@/lib/syncState";
import Badge from "@/components/Badge";
import Modal from "@/components/Modal";
import TablePagination from "@/components/TablePagination";

const IPAS_TEMPLATES = [
  {
    key: "kbli_minus",
    label: "Usaha per Kode KBLI (NTB Minus)",
    deskripsi: "Mencari daftar usaha KBLI tertentu yang total biayanya melebihi pendapatan (NTB minus)",
    rule: "Kab. Tasikmalaya (3206), KBLI [isi 5 digit] — usaha dengan total biaya lebih besar dari pendapatan",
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

export default function IpasPage() {
  const { summary, addIpasDraft, deleteIpasDraft, triggerExport, loadSingleSlotFile } = useSession();
  const [modalOpen, setModalOpen] = useState(false);
  const [deskripsi, setDeskripsi] = useState("");
  const [varMode, setVarMode] = useState("ALL");
  const [selectedVars, setSelectedVars] = useState([]);
  const [varSearch, setVarSearch] = useState("");
  const [customVariabel, setCustomVariabel] = useState("");
  const [rule, setRule] = useState("Kab. Tasikmalaya (3206), ");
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

  const applyTemplate = (tpl) => {
    setDeskripsi(tpl.deskripsi);
    setRule(tpl.rule);
  };

  const toggleSelectedVar = (v) => {
    setSelectedVars((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    const resolvedVar =
      varMode === "ALL"
        ? "semua variabel"
        : customVariabel.trim() || selectedVars.join(", ") || "semua variabel";
    try {
      await addIpasDraft({
        nama: summary?.actor_name || "Tim 3206",
        satker: "3206",
        deskripsi,
        variabel: resolvedVar,
        rule,
      });
      toast.success("Permintaan data ditambahkan ke antrean.");
      setModalOpen(false);
      setDeskripsi("");
      setVarMode("ALL");
      setSelectedVars([]);
      setCustomVariabel("");
      setRule("Kab. Tasikmalaya (3206), ");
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

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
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

        {drafts.length === 0 ? (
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
                {drafts.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 align-top">
                      <Badge tone="blue">{d.satker}</Badge>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Oleh: {d.created_by_name || d.nama || "Tim 3206"}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-slate-800">{d.deskripsi}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">Variabel: {d.variabel}</div>
                    </td>
                    <td className="max-w-md px-4 py-3 align-top text-slate-700">{d.rule}</td>
                    <td className="px-4 py-3 text-right align-top">
                      {isOwnedByOtherActor(d.created_by_name || d.nama, summary?.actor_name) ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-500"
                          title={`Dibuat oleh ${d.created_by_name || d.nama} — terkunci untuk akun lain`}
                        >
                          <Lock className="h-3 w-3" /> Terkunci
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDelete(d.id)}
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          title="Hapus permintaan saya"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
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
                    <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700">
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
                      {row.link_data ? (
                        <a
                          href={row.link_data}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-blue-600 hover:underline"
                        >
                          Lihat Hasil
                        </a>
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Buat Permintaan Data (IPAS)"
        subtitle="Pilih pola cepat atau tulis deskripsi & syarat data usaha yang ingin ditarik Tim IT Provinsi."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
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

          <div className="space-y-2">
            <label className="block font-medium text-slate-700">Variabel / Kolom Data yang Diminta</label>
            <div className="flex flex-wrap gap-3">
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

            {varMode === "CUSTOM" && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <input
                  type="text"
                  value={customVariabel}
                  onChange={(e) => setCustomVariabel(e.target.value)}
                  placeholder="Tulis manual atau pilih dari daftar rincian di bawah..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 outline-none focus:border-orange-500"
                />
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
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">
              Syarat / Kriteria Pencarian (Kolom Rule — Bahasa Jelas / Kriteria Angka)
            </label>
            <textarea
              required
              rows={3}
              value={rule}
              onChange={(e) => setRule(e.target.value)}
              placeholder="Contoh: Kab. Tasikmalaya (3206), KBLI 46323, usaha dengan biaya lebih besar daripada pendapatan"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-orange-500"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Sebutkan wilayah (<b>3206</b>), KBLI/kategori, serta kondisi usaha yang dicari.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 font-semibold text-white hover:bg-orange-700"
            >
              Simpan Antrean
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
