import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiSession } from "@/lib/apiUtils";
import { upsertKbliDecisionsBatch } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const body = await request.json().catch(() => ({}));
    const decisions = Array.isArray(body.decisions) ? body.decisions : [];
    const konfirmasiDrafts = Array.isArray(body.konfirmasi_drafts) ? body.konfirmasi_drafts : [];
    if (decisions.length === 0) {
      return NextResponse.json({ ok: true, applied: 0 });
    }

    const res = await upsertKbliDecisionsBatch({
      decisions,
      konfirmasiDrafts,
      deleteKonfSourceKeys: decisions.map((d) => d.row_key).filter(Boolean),
      actorName: body.actor_name,
      actionLabel: body.action_label || `Batch KBLI (${decisions.length} usaha)`,
    });

    return NextResponse.json({ ok: true, applied: decisions.length, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan batch KBLI ke Neon.");
  }
}
