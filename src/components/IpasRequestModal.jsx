"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, Clock, Plus, Search, X } from "lucide-react";
import { fmtCompactRp, fmtRp } from "@/lib/formatters";
import Modal from "@/components/Modal";

const MAX_COMBOBOX_ITEMS = 50;
const VIRTUAL_THRESHOLD = 200;

const IPAS_TEMPLATES = [
  {
    key: "kbli_minus",
    requiresKbli: true,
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
    requiresKbli: true,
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
    requiresKbli: true,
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

function escapeRegExp(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightMatch({ text, query }) {
  const source = String(text ?? "");
  const tokens = String(query || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0 || !source) return source;

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join("|")})`, "gi");
  const parts = source.split(pattern);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rounded bg-amber-200/85 px-0.5 text-slate-950">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function scoreKbliMatch(item, rawQuery) {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return 0;

  const code = String(item?.kbli || "Kosong").toLowerCase();
  const title = String(item?.judul || "Tanpa Judul").toLowerCase();
  const combined = `${code} ${title}`;
  const tokens = q.split(/\s+/).filter(Boolean);

  if (!tokens.every((t) => combined.includes(t))) return -1;

  let score = 0;
  if (code === q) score += 1000;
  else if (code.startsWith(q)) score += 800;
  else if (code.includes(q)) score += 600;

  if (title.startsWith(q)) score += 450;
  else if (title.includes(` ${q}`)) score += 300;
  else if (title.includes(q)) score += 180;

  for (const t of tokens) {
    if (code.startsWith(t)) score += 120;
    else if (code.includes(t)) score += 70;
    if (title.startsWith(t) || title.includes(` ${t}`)) score += 50;
    else if (title.includes(t)) score += 25;
  }
  return score;
}

function compareBySortMode(a, b, sortBy) {
  if (sortBy === "CODE") {
    return String(a?.kbli || "Kosong").localeCompare(String(b?.kbli || "Kosong"), "id", { numeric: true });
  }
  if (sortBy === "COUNT") {
    const diffCount = Number(b?.n_usaha || 0) - Number(a?.n_usaha || 0);
    if (diffCount !== 0) return diffCount;
  }
  const aNeg = Number(a?.ntb || 0) < 0 ? 0 : 1;
  const bNeg = Number(b?.ntb || 0) < 0 ? 0 : 1;
  if (aNeg !== bNeg) return aNeg - bNeg;
  return Number(a?.ntb || 0) - Number(b?.ntb || 0);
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

  // KBLI Combobox states
  const [comboOpen, setComboOpen] = useState(false);
  const [comboQuery, setComboQuery] = useState("");
  const [isEditingCombo, setIsEditingCombo] = useState(false);
  const [sortBy, setSortBy] = useState("NTB");
  const [activeIndex, setActiveIndex] = useState(0);

  const comboboxRef = useRef(null);
  const comboInputRef = useRef(null);
  const optionRefs = useRef(new Map());
  const lastComboEnterAtRef = useRef(0);
  const comboboxBaseId = useId();
  const listboxId = `${comboboxBaseId}-kbli-listbox`;
  const comboInputId = `${comboboxBaseId}-kbli-input`;

  const allNtbItems = summary?.datasets?.ntbItems || [];
  const ipasDrafts = summary?.datasets?.ipasDrafts || [];

  const ntbKbliOptions = useMemo(() => {
    return [...allNtbItems].sort((a, b) => compareBySortMode(a, b, "NTB"));
  }, [allNtbItems]);

  const recentKbliOptions = useMemo(() => {
    if (!ipasDrafts.length || !ntbKbliOptions.length) return [];
    const byKbli = new Map();
    for (const it of ntbKbliOptions) {
      if (it?.kbli) byKbli.set(String(it.kbli), it);
    }
    const orderedDrafts = [...ipasDrafts].sort((a, b) => {
      const ta = Date.parse(a?.created_at || "") || 0;
      const tb = Date.parse(b?.created_at || "") || 0;
      return tb - ta;
    });
    const out = [];
    const seen = new Set();
    for (const d of orderedDrafts) {
      const code = extractKbliFromText(d?.rule) || extractKbliFromText(d?.deskripsi);
      if (!code || seen.has(code)) continue;
      const found = byKbli.get(code);
      if (!found) continue;
      seen.add(code);
      out.push(found);
      if (out.length >= 3) break;
    }
    return out;
  }, [ipasDrafts, ntbKbliOptions]);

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
    setComboOpen(false);
    setComboQuery("");
    setIsEditingCombo(false);
    setSortBy("NTB");
    setActiveIndex(0);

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

  // Filtered + sorted combobox list (ranking by match relevance when typing, else chosen sort mode)
  const trimmedComboQuery = comboQuery.trim();
  const comboFilterResult = useMemo(() => {
    const total = ntbKbliOptions.length;
    let matched = [];
    if (trimmedComboQuery) {
      const scored = [];
      for (const it of ntbKbliOptions) {
        const score = scoreKbliMatch(it, trimmedComboQuery);
        if (score >= 0) scored.push({ item: it, score });
      }
      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return compareBySortMode(a.item, b.item, sortBy);
      });
      matched = scored.map((s) => s.item);
    } else {
      matched = [...ntbKbliOptions].sort((a, b) => compareBySortMode(a, b, sortBy));
    }

    const capped = total > VIRTUAL_THRESHOLD && matched.length > MAX_COMBOBOX_ITEMS;
    const visibleMain = capped ? matched.slice(0, MAX_COMBOBOX_ITEMS) : matched;
    const visibleRecent = !trimmedComboQuery ? recentKbliOptions : [];
    const navEntries = [
      ...visibleRecent.map((item) => ({
        group: "recent",
        key: item.row_key || item.kbli,
        optionId: `${comboboxBaseId}-recent-${item.row_key || item.kbli}`,
        item,
      })),
      ...visibleMain.map((item) => ({
        group: "main",
        key: item.row_key || item.kbli,
        optionId: `${comboboxBaseId}-main-${item.row_key || item.kbli}`,
        item,
      })),
    ];

    return {
      total,
      matchedCount: matched.length,
      capped,
      visibleRecent,
      visibleMain,
      navEntries,
    };
  }, [ntbKbliOptions, trimmedComboQuery, sortBy, recentKbliOptions, comboboxBaseId]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedComboQuery, sortBy, comboOpen]);

  // Outside click closes dropdown panel cleanly
  useEffect(() => {
    if (!comboOpen) return;
    const handlePointerDown = (e) => {
      if (comboboxRef.current && !comboboxRef.current.contains(e.target)) {
        setComboOpen(false);
        setIsEditingCombo(false);
        setComboQuery("");
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [comboOpen]);

  // Scroll highlighted option into view during keyboard navigation
  useEffect(() => {
    if (!comboOpen) return;
    const entry = comboFilterResult.navEntries[activeIndex];
    if (!entry) return;
    const el = optionRefs.current.get(entry.optionId);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [comboOpen, activeIndex, comboFilterResult.navEntries]);

  const chooseComboboxItem = (item) => {
    if (!item) return;
    const key = item.row_key || item.kbli;
    handleSelectNtbKbli(key);
    setComboOpen(false);
    setIsEditingCombo(false);
    setComboQuery("");
  };

  const clearComboboxSelection = () => {
    setSelectedNtbKey("");
    setComboQuery("");
    setIsEditingCombo(true);
    setComboOpen(true);
    setActiveIndex(0);
    setTimeout(() => comboInputRef.current?.focus(), 0);
  };

  const selectedDisplayText = activeContextItem
    ? `${activeContextItem.kbli || "Kosong"} - ${activeContextItem.judul || "Tanpa Judul"}`
    : "";
  const inputDisplayValue = isEditingCombo ? comboQuery : selectedDisplayText || comboQuery;

  const handleComboKeyDown = (e) => {
    const entries = comboFilterResult.navEntries;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!comboOpen) {
        setComboOpen(true);
        setActiveIndex(0);
      } else if (entries.length > 0) {
        setActiveIndex((prev) => Math.min(entries.length - 1, prev + 1));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!comboOpen) {
        setComboOpen(true);
        setActiveIndex(Math.max(0, entries.length - 1));
      } else if (entries.length > 0) {
        setActiveIndex((prev) => Math.max(0, prev - 1));
      }
      return;
    }
    if (e.key === "Enter") {
      if (comboOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent?.preventDefault?.();
        e.nativeEvent?.stopImmediatePropagation?.();
        lastComboEnterAtRef.current = Date.now();
        const chosen = entries[activeIndex];
        if (chosen?.item) {
          chooseComboboxItem(chosen.item);
        }
      }
      return;
    }
    if (e.key === "Escape") {
      if (comboOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent?.stopImmediatePropagation?.();
        setComboOpen(false);
        setIsEditingCombo(false);
        setComboQuery("");
      }
    }
  };

  const applyTemplate = (tpl) => {
    if (tpl.requiresKbli) {
      if (!activeContextItem) return;
      const code = activeContextItem.kbli || "Kosong";
      setDeskripsi(
        `Mencari daftar usaha KBLI ${code} (${activeContextItem.judul || "-"}) dengan total biaya > pendapatan (NTB minus)`
      );
      setRule(`Kab. Tasikmalaya (3206), KBLI ${code}\n- total biaya > pendapatan (NTB minus)`);
      return;
    }
    setSelectedNtbKey("");
    setComboQuery("");
    setIsEditingCombo(false);
    setComboOpen(false);
    setDeskripsi(tpl.deskripsi);
    setRule(tpl.rule);
  };

  const handleAddConditionChip = (cond) => {
    if (cond.requiresKbli && !activeContextItem) return;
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
    if (Date.now() - lastComboEnterAtRef.current < 400) return;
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

  const hasSelectedKbli = Boolean(activeContextItem);
  const activeNavEntry = comboOpen ? comboFilterResult.navEntries[activeIndex] : null;
  let runningNavIdx = -1;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={modalTitle}
      subtitle="Atur deskripsi, variabel yang diminta, dan syarat kriteria (Kolom Rule) sebelum masuk ke antrean IPAS."
      maxWidth="max-w-2xl"
    >
      <form
        onSubmit={handleFormSubmit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target?.tagName === "INPUT") {
            e.preventDefault();
          }
        }}
        className="space-y-4 text-xs"
      >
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
          <div ref={comboboxRef} className="relative w-full">
            <label htmlFor={comboInputId} className="mb-1 block font-medium text-slate-700">
              Pilih KBLI dari Halaman NTB (Opsional)
            </label>

            <div className="relative flex w-full items-center">
              <Search
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                ref={comboInputRef}
                id={comboInputId}
                type="text"
                role="combobox"
                aria-expanded={comboOpen}
                aria-haspopup="listbox"
                aria-controls={listboxId}
                aria-autocomplete="list"
                aria-activedescendant={activeNavEntry ? activeNavEntry.optionId : undefined}
                disabled={ntbKbliOptions.length === 0}
                value={inputDisplayValue}
                placeholder={
                  ntbKbliOptions.length > 0
                    ? "Cari kode atau nama KBLI..."
                    : "Belum ada data Tabulasi NTB yang dimuat"
                }
                onFocus={(e) => {
                  if (ntbKbliOptions.length === 0) return;
                  setComboOpen(true);
                  if (!isEditingCombo && selectedDisplayText) {
                    e.target.select();
                  }
                }}
                onClick={(e) => {
                  if (ntbKbliOptions.length === 0) return;
                  if (!comboOpen) setComboOpen(true);
                  if (!isEditingCombo && selectedDisplayText) {
                    e.target.select();
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setIsEditingCombo(true);
                  setComboQuery(val);
                  if (!comboOpen) setComboOpen(true);
                  if (selectedNtbKey && val !== selectedDisplayText) {
                    setSelectedNtbKey("");
                  }
                }}
                onKeyDown={handleComboKeyDown}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-14 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-orange-500 focus-visible:ring-2 focus-visible:ring-orange-500/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
              />

              <div className="absolute right-1.5 flex items-center gap-0.5">
                {(selectedNtbKey || inputDisplayValue) && (
                  <button
                    type="button"
                    onClick={clearComboboxSelection}
                    aria-label="Hapus pilihan KBLI"
                    title="Hapus pilihan"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={ntbKbliOptions.length === 0}
                  onClick={() => {
                    if (ntbKbliOptions.length === 0) return;
                    setComboOpen((prev) => !prev);
                    comboInputRef.current?.focus();
                  }}
                  aria-label={comboOpen ? "Tutup daftar KBLI" : "Buka daftar KBLI"}
                  tabIndex={-1}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${comboOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            {comboOpen && ntbKbliOptions.length > 0 && (
              <div className="absolute left-0 right-0 z-30 mt-1 flex max-h-[320px] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                {/* Sort + status bar */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 bg-slate-50/90 px-3 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-medium text-slate-500">Urut:</span>
                    {[
                      { key: "NTB", label: "NTB" },
                      { key: "CODE", label: "Kode" },
                      { key: "COUNT", label: "Jumlah usaha" },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setSortBy(opt.key)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                          sortBy === opt.key
                            ? "bg-orange-600 text-white"
                            : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {(trimmedComboQuery || comboFilterResult.capped) && (
                    <span className="text-[10.5px] font-medium tabular-nums text-slate-500">
                      {comboFilterResult.capped
                        ? `Menampilkan ${comboFilterResult.visibleMain.length} dari ${comboFilterResult.matchedCount} KBLI · ketik untuk mempersempit`
                        : `Menampilkan ${comboFilterResult.matchedCount} dari ${comboFilterResult.total} KBLI`}
                    </span>
                  )}
                </div>

                {/* Scrollable options list */}
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label="Daftar KBLI dari Halaman NTB"
                  className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto overflow-x-hidden"
                >
                  {comboFilterResult.visibleRecent.length > 0 && (
                    <div className="bg-slate-50/50">
                      <div className="flex items-center gap-1.5 border-b border-slate-100 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        <Clock className="h-3 w-3 text-orange-500" aria-hidden="true" />
                        <span>Terakhir dipakai</span>
                      </div>
                      {comboFilterResult.visibleRecent.map((it) => {
                        runningNavIdx += 1;
                        const myIdx = runningNavIdx;
                        const key = it.row_key || it.kbli;
                        const optionId = `${comboboxBaseId}-recent-${key}`;
                        const isActive = myIdx === activeIndex;
                        const isSelected = key === selectedNtbKey;
                        return (
                          <button
                            key={optionId}
                            ref={(el) => {
                              if (el) optionRefs.current.set(optionId, el);
                              else optionRefs.current.delete(optionId);
                            }}
                            id={optionId}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseEnter={() => setActiveIndex(myIdx)}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => chooseComboboxItem(it)}
                            className={`flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left transition focus-visible:outline-none ${
                              isActive
                                ? "bg-orange-50 ring-1 ring-inset ring-orange-300"
                                : isSelected
                                  ? "bg-orange-50/50"
                                  : "hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex w-full min-w-0 items-baseline gap-1.5">
                              <span className="shrink-0 font-mono text-xs font-bold text-slate-900">
                                {it.kbli || "Kosong"}
                              </span>
                              <span
                                className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800"
                                title={it.judul || "Tanpa Judul"}
                              >
                                {it.judul || "Tanpa Judul"}
                              </span>
                            </div>
                            <div className="text-[11px] tabular-nums text-slate-500">
                              {fmtRp(it.n_usaha)} usaha · NTB {fmtCompactRp(it.ntb)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {comboFilterResult.visibleMain.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-slate-500">
                      Tidak ada KBLI yang cocok dengan &lsquo;{trimmedComboQuery}&rsquo;
                    </div>
                  ) : (
                    comboFilterResult.visibleMain.map((it) => {
                      runningNavIdx += 1;
                      const myIdx = runningNavIdx;
                      const key = it.row_key || it.kbli;
                      const optionId = `${comboboxBaseId}-main-${key}`;
                      const isActive = myIdx === activeIndex;
                      const isSelected = key === selectedNtbKey;
                      const kbliText = it.kbli || "Kosong";
                      const titleText = it.judul || "Tanpa Judul";
                      return (
                        <button
                          key={optionId}
                          ref={(el) => {
                            if (el) optionRefs.current.set(optionId, el);
                            else optionRefs.current.delete(optionId);
                          }}
                          id={optionId}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setActiveIndex(myIdx)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => chooseComboboxItem(it)}
                          className={`flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left transition focus-visible:outline-none ${
                            isActive
                              ? "bg-orange-50 ring-1 ring-inset ring-orange-300"
                              : isSelected
                                ? "bg-orange-50/50"
                                : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex w-full min-w-0 items-baseline gap-1.5">
                            <span className="shrink-0 font-mono text-xs font-bold text-slate-900">
                              <HighlightMatch text={kbliText} query={trimmedComboQuery} />
                            </span>
                            <span
                              className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800"
                              title={titleText}
                            >
                              <HighlightMatch text={titleText} query={trimmedComboQuery} />
                            </span>
                          </div>
                          <div className="text-[11px] tabular-nums text-slate-500">
                            {fmtRp(it.n_usaha)} usaha · NTB {fmtCompactRp(it.ntb)}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {!ntbItem && (
          <div>
            <div className="mb-1.5 font-medium text-slate-700">Contoh Cepat (Klik untuk Mengisi):</div>
            <div className="flex flex-wrap gap-1.5">
              {IPAS_TEMPLATES.map((tpl) => {
                const blockedByKbli = Boolean(tpl.requiresKbli && !hasSelectedKbli);
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    disabled={blockedByKbli}
                    title={blockedByKbli ? "Pilih KBLI dulu" : tpl.deskripsi}
                    onClick={() => applyTemplate(tpl)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                      blockedByKbli
                        ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    }`}
                  >
                    {tpl.label}
                  </button>
                );
              })}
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
              const blockedByKbli = Boolean(cond.requiresKbli && !hasSelectedKbli);
              return (
                <button
                  key={cond.key}
                  type="button"
                  disabled={blockedByKbli}
                  title={blockedByKbli ? "Pilih KBLI dulu" : cond.hint}
                  onClick={() => handleAddConditionChip(cond)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                    blockedByKbli
                      ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                      : active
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
