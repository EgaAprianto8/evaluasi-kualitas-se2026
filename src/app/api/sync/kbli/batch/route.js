import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { upsertKbliDecisionsBatch } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const decisions = Array.isArray(body.decisions) ? body.decisions : [];
    const konfirmasiDrafts = Array.isArray(body.konfirmasi_drafts) ? body.konfirmasi_drafts : [];
    if (decisions.length === 0) {
      return NextResponse.json({ ok: true, applied: 0 });
    }

    const res = await upsertKbliDecisionsBatch({
      decisions,
      konfirmasiDrafts,
      deleteKonfSourceKeys: decisions.map((d) => d.row_key).filter(Boolean),
      expectedSourceHashes: body.expected_source_hashes || null,
      actorName: auth.actor,
      actionLabel: body.action_label || `Batch KBLI (${decisions.length} usaha)`,
    });

    return NextResponse.json({ ok: true, applied: decisions.length, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan batch KBLI ke database.");
  }
}
