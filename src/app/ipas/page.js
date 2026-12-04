"use client";

import { useState } from "react";
import { Download, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/context/SessionContext";
import Badge from "@/components/Badge";
import Modal from "@/components/Modal";

export default function IpasPage() {
  const { summary, addIpasDraft, deleteIpasDraft, triggerExport, loadSingleSlotFile } = useSession();
  const [modalOpen, setModalOpen] = useState(false);
  const [deskripsi, setDeskripsi] = useState("");
  const [variabel, setVariabel] = useState("semua variabel");
  const [rule, setRule] = useState("level_2_full_code = '3206' and ");

  const existing = summary?.datasets?.ipasExisting || [];
  const drafts = summary?.datasets?.ipasDrafts || [];

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await addIpasDraft({
        nama: "Tim 3206",
        satker: "3206",
        deskripsi,
        variabel,
        rule,
      });
      toast.success("Permintaan data ditambahkan ke antrean.");
      setModalOpen(false);
      setDeskripsi("");
      setRule("level_2_full_code = '3206' and ");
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
            Pengajuan tarik data usaha spesifik ke Tim IT Provinsi.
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

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          Antrean Permintaan Baru ({drafts.length})
        </h2>

        {drafts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
            Belum ada antrean baru. Anda bisa menambah dari sini atau dari halaman Minus &amp; Ekstrim.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Satker</th>
                  <th className="px-4 py-2.5 font-medium">Keperluan</th>
                  <th className="px-4 py-2.5 font-medium">Syarat Data</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drafts.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3">
                      <Badge tone="blue">{d.satker}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{d.deskripsi}</div>
                      <div className="text-slate-400">Variabel: {d.variabel}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">{d.rule}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(d.id)}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                        title="Hapus"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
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
          Daftar yang Sudah Ada di File Provinsi ({existing.length})
        </h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Satker</th>
                <th className="px-4 py-2.5 font-medium">Pengusul</th>
                <th className="px-4 py-2.5 font-medium">Keperluan</th>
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
                existing.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3 font-mono text-slate-700">{row.satker || "-"}</td>
                    <td className="px-4 py-3 text-slate-800">{row.nama}</td>
                    <td className="max-w-md px-4 py-3 text-slate-600">{row.deskripsi}</td>
                    <td className="px-4 py-3">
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
        </div>
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Buat Permintaan Data (IPAS)"
        subtitle="Siapkan rincian data usaha yang perlu ditarik oleh Tim IT Provinsi."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">Keperluan / Deskripsi</label>
            <input
              required
              type="text"
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              placeholder="Contoh: Daftar usaha KBLI 46323 dengan NTB minus"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-slate-400"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">Variabel Diminta</label>
            <input
              type="text"
              value={variabel}
              onChange={(e) => setVariabel(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-slate-400"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">Syarat Filter (Rule)</label>
            <textarea
              required
              rows={3}
              value={rule}
              onChange={(e) => setRule(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono outline-none focus:border-slate-400"
            />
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
