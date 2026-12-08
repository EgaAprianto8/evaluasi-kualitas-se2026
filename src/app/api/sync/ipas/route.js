import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import {
  addIpasDraftDb,
  addIpasDraftsBatchDb,
  deleteIpasDraftDb,
  updateIpasDraftDb,
} from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    if (Array.isArray(body.drafts)) {
      const res = await addIpasDraftsBatchDb({ drafts: body.drafts, actorName: auth.actor });
      return NextResponse.json({ ok: true, ...res });
    }

    const res = await addIpasDraftDb({ draft: body.draft || body, actorName: auth.actor });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menambah permintaan IPAS ke database.");
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const id = String(body.id || body.draft?.id || "").trim();
    const res = await updateIpasDraftDb({ id, draft: body.draft || body, actorName: auth.actor });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal memperbarui permintaan IPAS di database.");
  }
}

export async function DELETE(request) {
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const id = String(url.searchParams.get("id") || body.id || "").trim();
    if (!id) {
      return NextResponse.json({ detail: "ID permintaan IPAS wajib diisi." }, { status: 400 });
    }
    const res = await deleteIpasDraftDb({ id, actorName: auth.actor });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menghapus permintaan IPAS dari database.");
  }
}
