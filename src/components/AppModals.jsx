"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  AlertCircle,
  UserCheck,
  UserPlus,
  Trash2,
  Check,
  Edit3,
  Search,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ClipboardCheck,
  DatabaseBackup,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import Modal from "@/components/Modal";
import Badge from "@/components/Badge";
import UploadGuideList from "@/components/UploadGuideList";
import { fmtDraftNilai } from "@/lib/formatters";
import { cleanActorName, isDuplicateActorName, sortAndFilterTeamActors } from "@/lib/syncState";
import { useSession } from "@/context/SessionContext";

export function PreviewModal() {
  const { previewOpen, setPreviewOpen, previewData } = useSession();
  const k = previewData?.kbli || {};
  const c = previewData?.konfirmasi || {};
  const ip = previewData?.ipas || {};
  const sheets = Object.entries(c.by_sheet || {});

  return (
    <Modal
      open={previewOpen}
      onClose={() => setPreviewOpen(false)}
      title="Preview Hasil Export"
      subtitle="Ringkasan perubahan KBLI, draft Konfirmasi Data, dan permintaan IPAS sebelum diunduh ke Excel."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs font-medium text-slate-500">Perubahan KBLI</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{k.total_reviewed || 0}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Diubah: {k.changed_count || 0} · Tetap: {k.kept_count || 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs font-medium text-slate-500">Draft Konfirmasi</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{c.total_drafts || 0}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Siap kirim: {c.valid_count || 0} · Perlu cek: {c.invalid_count || 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs font-medium text-slate-500">Permintaan IPAS</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{ip.total_drafts || 0}</div>
            <div className="mt-0.5 text-xs text-slate-500">Antrean ke IT Provinsi</div>
          </div>
        </div>

        {sheets.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Tujuan Sheet Sektor
            </div>
            <div className="flex flex-wrap gap-2">
              {sheets.map(([sheet, count]) => (
                <Badge key={sheet} tone="blue">
                  {sheet}: {count} baris
                </Badge>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Contoh Perubahan KBLI (Sebelum → Sesudah)
          </div>
          {k.samples?.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Nama Usaha</th>
                    <th className="px-3 py-2 font-medium">Sebelum</th>
                    <th className="px-3 py-2 font-medium">Sesudah</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {k.samples.slice(0, 8).map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-medium text-slate-800">{row.nama_usaha}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{row.before}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-blue-700">{row.after}</td>
                      <td className="px-3 py-2">
                        <Badge tone="emerald">
                          {row.status_verifikasi || (row.changed ? "Diubah" : "Tetap")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 py-4 text-center text-xs text-slate-400">
              Belum ada perubahan KBLI yang dicatat di sesi ini.
            </p>
          )}
        </div>

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Contoh Baris File Konfirmasi
          </div>
          {c.samples?.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Sheet</th>
                    <th className="px-3 py-2 font-medium">Usaha</th>
                    <th className="px-3 py-2 font-medium">Rincian</th>
                    <th className="px-3 py-2 font-medium">Nilai Baru</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {c.samples.slice(0, 8).map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 text-slate-600">{row.sheet}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{row.nama_usaha}</td>
                      <td className="px-3 py-2 text-slate-600">{row.variabel}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                        {fmtDraftNilai(row.variabel, row.nilai_usulan)}
                      </td>
                      <td className="px-3 py-2">
                        {row.valid ? (
                          <Badge tone="emerald">
                            <CheckCircle2 className="h-3 w-3" /> Valid
                          </Badge>
                        ) : (
                          <Badge tone="rose">
                            <AlertCircle className="h-3 w-3" /> Perlu Cek
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 py-4 text-center text-xs text-slate-400">
              Belum ada draft untuk File Konfirmasi.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function ActorSelectModal() {
  const {
    actorModalOpen,
    setActorModalOpen,
    actorName,
    teamActors,
    selectTeamActor,
    addTeamActor,
    renameTeamActor,
    removeTeamActor,
    logout,
  } = useSession();

  const [newName, setNewName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [renamingActor, setRenamingActor] = useState("");
  const [renameInput, setRenameInput] = useState("");
  const [busy, setBusy] = useState(false);
  const canDismiss = Boolean(actorName);

  useEffect(() => {
    if (actorModalOpen) {
      setSearchQuery("");
      setRenamingActor("");
      setRenameInput("");
    }
  }, [actorModalOpen]);

  const showSearch = teamActors.length > 7;
  const displayedActors = useMemo(
    () => sortAndFilterTeamActors(teamActors, actorName, showSearch ? searchQuery : ""),
    [teamActors, actorName, showSearch, searchQuery]
  );

  const handleSelect = async (name) => {
    setBusy(true);
    try {
      const active = await selectTeamActor(name);
      toast.success(`Masuk sebagai: ${active}`);
    } catch (err) {
      toast.error(err.message || "Gagal memilih pemegang akun.");
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    const cleaned = cleanActorName(newName);
    if (cleaned.length < 2) {
      toast.error("Isi nama pemegang akun minimal 2 huruf.");
      return;
    }
    if (isDuplicateActorName(teamActors, cleaned)) {
      toast.error(`Nama "${cleaned}" sudah terdaftar di tim (abaikan huruf besar/kecil & spasi).`);
      return;
    }
    setBusy(true);
    try {
      const saved = await addTeamActor(cleaned);
      setNewName("");
      toast.success(`Masuk sebagai pemegang akun: ${saved}`);
    } catch (err) {
      toast.error(err.message || "Gagal menambahkan pemegang akun.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (name) => {
    setBusy(true);
    try {
      await removeTeamActor(name);
      toast.success(`"${name}" dihapus dari daftar tim.`);
    } catch (err) {
      toast.error(err.message || "Gagal menghapus pemegang akun.");
    } finally {
      setBusy(false);
    }
  };

  const handleStartRename = (name) => {
    setRenamingActor(name);
    setRenameInput(name);
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    const oldN = renamingActor;
    const newN = cleanActorName(renameInput);
    if (newN.length < 2) {
      toast.error("Nama baru minimal 2 huruf.");
      return;
    }
    if (isDuplicateActorName(teamActors, newN, oldN)) {
      toast.error(`Nama "${newN}" sudah digunakan anggota tim lain.`);
      return;
    }
    setBusy(true);
    try {
      const updated = await renameTeamActor(oldN, newN);
      setRenamingActor("");
      setRenameInput("");
      toast.success(`Nama pemegang akun diganti menjadi: ${updated}`);
    } catch (err) {
      toast.error(err.message || "Gagal mengganti nama pemegang akun.");
    } finally {
      setBusy(false);
    }
  };

  const addFooter = (
    <div className="space-y-3">
      <form onSubmit={handleAdd} className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <UserPlus className="h-3.5 w-3.5 text-orange-600" />
          Tambah Pemegang Akun
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Masukan Nama"
            maxLength={60}
            className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-orange-400"
          />
          <button
            type="submit"
            disabled={busy || newName.trim().length < 2}
            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Tambah &amp; Masuk
          </button>
        </div>
      </form>

      {!canDismiss && (
        <div className="flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-[11px] text-slate-500">
          <span>Akses halaman dibuka setelah memilih pemegang akun.</span>
          <button
            type="button"
            onClick={logout}
            className="font-medium text-slate-600 underline hover:text-rose-600"
          >
            Keluar Akun
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Modal
      open={actorModalOpen}
      dismissible={canDismiss}
      onClose={() => {
        if (canDismiss) setActorModalOpen(false);
      }}
      title="Pilih Pemegang Akun"
      subtitle="Pilih nama Anda dari daftar tim atau tambahkan pemegang akun baru untuk melanjutkan."
      maxWidth="max-w-lg"
      maxHeight="max-h-[80vh]"
      footer={addFooter}
    >
      <div className="space-y-3 text-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
          <span>Daftar Pemegang Akun ({teamActors.length})</span>
          {actorName && <Badge tone="emerald">Aktif: {actorName}</Badge>}
        </div>

        {showSearch && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama pemegang akun..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-orange-400 focus:bg-white"
            />
          </div>
        )}

        {teamActors.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-center text-xs text-slate-500">
            Belum ada pemegang akun tersimpan di database. Tambahkan nama Anda di bawah ini.
          </div>
        ) : displayedActors.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-center text-xs text-slate-500">
            Tidak ada nama yang cocok dengan &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="max-h-[16.5rem] space-y-1.5 overflow-y-auto overflow-x-hidden pr-1">
            {displayedActors.map((member) => {
              const active =
                Boolean(actorName && member.name.toLowerCase() === actorName.trim().toLowerCase());
              const isRenamingThis =
                Boolean(renamingActor && renamingActor.toLowerCase() === member.name.toLowerCase());
              const hasWork = Boolean(member.has_work);
              return (
                <div
                  key={member.name}
                  className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 transition ${
                    isRenamingThis ? "py-2 " : "py-2 "
                  }${
                    active
                      ? "sticky top-0 z-10 border-orange-400 bg-orange-50 shadow-xs"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"
                  }`}
                >
                  {isRenamingThis ? (
                    <form onSubmit={handleRenameSubmit} className="flex w-full items-center gap-2">
                      <input
                        type="text"
                        value={renameInput}
                        onChange={(e) => setRenameInput(e.target.value)}
                        placeholder="Nama baru pemegang akun"
                        maxLength={60}
                        className="min-w-0 flex-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-xs text-slate-800 outline-none focus:border-orange-500"
                      />
                      <button
                        type="submit"
                        disabled={busy || renameInput.trim().length < 2}
                        className="shrink-0 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                      >
                        Simpan
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setRenamingActor("");
                          setRenameInput("");
                        }}
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Batal
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSelect(member.name)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <UserCheck
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-orange-600" : "text-slate-400"
                          }`}
                        />
                        <span className="truncate text-xs font-semibold text-slate-800">
                          {member.name}
                        </span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0 text-orange-600" />}
                        {hasWork && (
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                            Ada riwayat
                          </span>
                        )}
                      </button>
                      {active && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleStartRename(member.name)}
                            title={`Ganti nama akun (${member.name})`}
                            className="rounded-md p-1 text-slate-500 hover:bg-orange-100 hover:text-orange-700"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          {!hasWork && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDelete(member.name)}
                              title={`Hapus akun Anda (${member.name}) dari daftar`}
                              className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {teamActors.length > 0 && (
          <p className="text-[11px] text-slate-400">
            Akun yang sudah pernah mengerjakan data tidak dapat dihapus — gunakan ikon pensil pada akun aktif untuk <b>Ganti Nama</b>.
          </p>
        )}
      </div>
    </Modal>
  );
}

const GUIDE_TOPICS = [
  {
    key: "update",
    number: "01",
    title: "Pembaruan Data Sumber",
    summary: "Unduh rilis terbaru dari OneDrive/Portal dan perbarui basis data tim.",
    icon: DatabaseBackup,
  },
  {
    key: "work",
    number: "02",
    title: "Pemeriksaan Data",
    summary: "Kerjakan verifikasi KBLI, penyesuaian data ekstrim, dan usulan IPAS.",
    icon: ClipboardCheck,
  },
  {
    key: "submit",
    number: "03",
    title: "Penyetoran Data",
    summary: "Unduh file setor (.xlsx), kirim ke folder tujuan, dan konfirmasi batch.",
    icon: Send,
  },
];

const REMARK_CODES = [
  { code: "#DC_00", text: "Data sesuai kondisi lapangan, tidak berubah" },
  { code: "#DC_01", text: "Kesalahan konsep atau entri kuesioner" },
  { code: "#DC_02", text: "Hasil konfirmasi atau kunjungan ulang responden" },
  { code: "#DC_03", text: "Bersumber dari survei rutin atau administrasi" },
  { code: "#DC_04", text: "Informasi lain di luar kriteria di atas" },
];

export function GuideModal() {
  const router = useRouter();
  const { guideOpen, setGuideOpen, summary, actorName, setActorModalOpen, loadSingleSlotFile } = useSession();
  const [topic, setTopic] = useState(null);
  const [showFilesInGuide, setShowFilesInGuide] = useState(false);
  const [showRemarks, setShowRemarks] = useState(false);

  useEffect(() => {
    if (guideOpen) {
      setTopic(null);
      setShowFilesInGuide(false);
      setShowRemarks(false);
    }
  }, [guideOpen]);

  const navigateTo = (href) => {
    setGuideOpen(false);
    router.push(href);
  };

  const activeMeta = GUIDE_TOPICS.find((t) => t.key === topic) || null;

  return (
    <Modal
      open={guideOpen}
      onClose={() => setGuideOpen(false)}
      title={activeMeta ? activeMeta.title : "Panduan Penggunaan Aplikasi"}
      subtitle={
        activeMeta
          ? activeMeta.summary
          : "Pilih tahapan kerja di bawah untuk melihat langkah penggunaan aplikasi."
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs text-slate-700">
        {!topic ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5">
              <div>
                <span className="text-slate-500">Pemegang akun aktif: </span>
                <span className="font-semibold text-slate-900">{actorName || "Belum dipilih"}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGuideOpen(false);
                  setActorModalOpen(true);
                }}
                className="font-semibold text-orange-700 hover:underline"
              >
                {actorName ? "Ganti Akun" : "Pilih Akun"}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {GUIDE_TOPICS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTopic(item.key)}
                    className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-orange-400 hover:bg-orange-50/40"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 transition group-hover:bg-orange-600 group-hover:text-white">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-orange-600">{item.number}</span>
                          <span className="text-sm font-bold text-slate-900">{item.title}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{item.summary}</p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-orange-600" />
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <button
                type="button"
                onClick={() => setTopic(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Semua Pilihan
              </button>

              <div className="flex flex-wrap gap-1.5">
                {GUIDE_TOPICS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTopic(item.key)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      topic === item.key
                        ? "bg-orange-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {item.number}. {item.title.replace(" Data", "")}
                  </button>
                ))}
              </div>
            </div>

            {topic === "update" && (
              <div className="space-y-3">
                <ol className="space-y-2">
                  <li className="rounded-xl border border-slate-200 p-3">
                    <div className="font-semibold text-slate-900">1. Unduh Rilis File Terbaru</div>
                    <p className="mt-0.5 text-slate-600">
                      Pada halaman <b>Beranda</b>, klik tombol <b>Unduh</b> pada kartu file yang ingin diperbarui untuk membuka folder OneDrive / Portal SE2026.
                    </p>
                  </li>
                  <li className="rounded-xl border border-slate-200 p-3">
                    <div className="font-semibold text-slate-900">2. Unggah File ke Basis Data Tim</div>
                    <p className="mt-0.5 text-slate-600">
                      Klik <b>Perbarui File</b> dan pilih file <code>.xlsx</code> terbaru. Data tim akan tersinkronisasi otomatis tanpa menghapus hasil pemeriksaan sebelumnya.
                    </p>
                  </li>
                </ol>

                <div className="rounded-xl border border-orange-200/70 bg-orange-50/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-orange-900">Daftar File Sumber SE2026</span>
                    <button
                      type="button"
                      onClick={() => setShowFilesInGuide((v) => !v)}
                      className="font-semibold text-orange-700 hover:underline"
                    >
                      {showFilesInGuide ? "Sembunyikan Daftar" : "Buka & Unggah File di Sini"}
                    </button>
                  </div>
                  {showFilesInGuide && (
                    <div className="mt-2.5">
                      <UploadGuideList inputsStatus={summary?.inputs} compact onUploadSlot={loadSingleSlotFile} />
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => navigateTo("/")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700"
                  >
                    Buka Halaman Beranda
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {topic === "work" && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">1. Cek KBLI</div>
                      <p className="mt-0.5 text-slate-600">
                        Periksa kesesuaian kode KBLI, pilih <b>Tetap</b> atau <b>Ubah</b>. Perubahan otomatis masuk antrean Konfirmasi Data.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo("/kbli")}
                      className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
                    >
                      Buka Menu →
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">2. Minus &amp; Ekstrim</div>
                      <p className="mt-0.5 text-slate-600">
                        Pantau KBLI dengan NTB minus dan validasi usulan perbaikan variabel usaha pada data ekstrim maupun hasil IPAS.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo("/ntb")}
                      className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
                    >
                      Buka Menu →
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">3. Permintaan Data (IPAS)</div>
                      <p className="mt-0.5 text-slate-600">
                        Ajukan permintaan rincian usaha ke Provinsi untuk KBLI minus dan unggah file balasan IPAS saat tersedia.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo("/ipas")}
                      className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
                    >
                      Buka Menu →
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Referensi Kode Catatan (#DC_00 – #DC_04)</span>
                    <button
                      type="button"
                      onClick={() => setShowRemarks((v) => !v)}
                      className="font-semibold text-orange-700 hover:underline"
                    >
                      {showRemarks ? "Tutup" : "Lihat Daftar Kode"}
                    </button>
                  </div>
                  {showRemarks && (
                    <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-slate-600">
                      {REMARK_CODES.map((r) => (
                        <li key={r.code}>
                          <span className="font-mono font-semibold text-slate-900">{r.code}</span> — {r.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {topic === "submit" && (
              <div className="space-y-3">
                <ol className="space-y-2">
                  <li className="rounded-xl border border-slate-200 p-3">
                    <div className="font-semibold text-slate-900">1. Pilih Mode Unduhan</div>
                    <p className="mt-0.5 text-slate-600">
                      Gunakan mode <b>CEK</b> untuk pemeriksaan internal, atau mode <b>SETOR</b> saat file siap dikirim ke Provinsi pada menu <b>Hasil &amp; Export</b>.
                    </p>
                  </li>
                  <li className="rounded-xl border border-slate-200 p-3">
                    <div className="font-semibold text-slate-900">2. Kirim File ke Folder OneDrive</div>
                    <p className="mt-0.5 text-slate-600">
                      Unggah file <code>.xlsx</code> hasil unduhan ke folder tujuan (Template Konfirmasi Data, Cek KBLI Kako, atau Usulan Eksplorasi IPAS).
                    </p>
                  </li>
                  <li className="rounded-xl border border-slate-200 p-3">
                    <div className="font-semibold text-slate-900">3. Konfirmasi Status Setor</div>
                    <p className="mt-0.5 text-slate-600">
                      Klik <b>Konfirmasi Disetor</b> pada riwayat batch setelah file berhasil diunggah agar tidak tercampur dengan usulan baru berikutnya.
                    </p>
                  </li>
                </ol>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => navigateTo("/monitor")}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Lihat Monitor Progress
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo("/export")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700"
                  >
                    Buka Hasil &amp; Export
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
