"use client";

import { ExternalLink, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { INPUT_UPLOAD_GUIDE, SE2026_SOURCE_URL } from "@/lib/engines/constants";
import Badge from "./Badge";

/** Reusable checklist explaining the 6 SE2026 source Excels and their link. */
export default function UploadGuideList({ inputsStatus = null, compact = false }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200/80 bg-white/90 px-3.5 py-2.5 text-xs">
        <div className="text-slate-700">
          <span className="font-semibold text-slate-900">Sumber Data Provinsi:</span>{" "}
          Unduh file <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">.xlsx</code> sesuai wilayah kerja dari folder{" "}
          <span className="font-semibold text-orange-700">Peningkatan Kualitas Data SE2026</span> (boleh diunggah bertahap).
        </div>
        <a
          href={SE2026_SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 font-semibold text-orange-700 transition hover:bg-orange-100"
        >
          Buka Peningkatan Kualitas Data SE2026
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      <div className={`grid grid-cols-1 gap-2 ${compact ? "" : "md:grid-cols-2"}`}>
        {INPUT_UPLOAD_GUIDE.map((item, idx) => {
          const loaded = Boolean(inputsStatus?.[item.key]?.exists);
          return (
            <div
              key={item.key}
              className="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                    {idx + 1}
                  </span>
                  <span className="font-semibold text-slate-900">{item.label}</span>
                  <Badge tone={item.priority === "Utama" ? "amber" : "slate"}>{item.priority}</Badge>
                  {loaded && (
                    <Badge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" /> Sudah dimuat
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-600">
                  <FileSpreadsheet className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="break-all">{item.pattern}</span>
                </div>
                {item.portalNav && (
                  <div className="text-[11px] text-orange-800">
                    Ambil di portal menu: <span className="font-semibold">{item.portalNav}</span>
                  </div>
                )}
                <div className="text-[11px] text-slate-500">
                  {item.desc}{" "}
                  <span className="font-medium text-slate-700">(Menu: {item.menu})</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500">
        Tambahan IPAS: Jika sudah menerima file Excel balasan rincian usaha dari folder <b>Cek IPAS</b> Provinsi, unggah melalui menu{" "}
        <span className="font-medium text-slate-700">Minus &amp; Ekstrim → tab Data Ekstrim &amp; IPAS → Tambah File Hasil IPAS (.xlsx)</span>.
      </p>
    </div>
  );
}
