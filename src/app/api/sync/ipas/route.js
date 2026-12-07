import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiSession } from "@/lib/apiUtils";
import { addIpasDraftDb, deleteIpasDraftDb } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const body = await request.json().catch(() => ({}));
    const res = await addIpasDraftDb({ draft: body.draft || body, actorName: body.actor_name });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menambah permintaan IPAS ke Neon.");
  }
}

export async function DELETE(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const id = String(url.searchParams.get("id") || body.id || "").trim();
    if (!id) {
      return NextResponse.json({ detail: "ID permintaan IPAS wajib diisi." }, { status: 400 });
    }
    const res = await deleteIpasDraftDb({ id, actorName: body.actor_name });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menghapus permintaan IPAS dari Neon.");
  }
}
