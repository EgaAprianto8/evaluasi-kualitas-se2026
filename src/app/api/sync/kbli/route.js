import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiSession } from "@/lib/apiUtils";
import { deleteKbliDecisionsDb, upsertKbliDecisionsBatch } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const body = await request.json().catch(() => ({}));
    const rowKey = String(body.row_key || "").trim();
    const decision = body.decision;
    if (!rowKey || !decision) {
      return NextResponse.json({ detail: "Data keputusan KBLI tidak lengkap." }, { status: 400 });
    }

    const res = await upsertKbliDecisionsBatch({
      decisions: [{ row_key: rowKey, ...decision }],
      konfirmasiDrafts: body.konfirmasi_draft ? [body.konfirmasi_draft] : [],
      deleteKonfSourceKeys: body.konfirmasi_draft ? [] : [rowKey],
      actorName: body.actor_name,
      actionLabel: `Cek KBLI: ${body.nama_usaha || rowKey} → ${decision.kategori_final || ""} ${decision.kbli_final || ""}`.trim(),
    });

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan keputusan KBLI ke Neon.");
  }
}

export async function DELETE(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const rowKey = String(url.searchParams.get("row_key") || body.row_key || "").trim();
    const rowKeys = Array.isArray(body.row_keys) ? body.row_keys : [];
    const bulkMode = String(url.searchParams.get("bulk_mode") || body.bulk_mode || "").trim();
    if (!rowKey && rowKeys.length === 0 && !bulkMode) {
      return NextResponse.json({ detail: "Parameter row_key, row_keys, atau bulk_mode wajib diisi." }, { status: 400 });
    }
    const res = await deleteKbliDecisionsDb({
      rowKey,
      rowKeys,
      bulkMode,
      actorName: body.actor_name,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal membatalkan keputusan KBLI di Neon.");
  }
}
