import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor, requireApiSession } from "@/lib/apiUtils";
import {
  cancelExportBatchDb,
  confirmExportBatchDisetorDb,
  createExportBatchDb,
  listExportBatchesDb,
} from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;
  try {
    const batches = await listExportBatchesDb();
    return NextResponse.json({ ok: true, batches });
  } catch (err) {
    return apiErrorResponse(err, "Gagal memuat riwayat batch ekspor.");
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const fileKind = String(body.file_kind || "").trim();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const res = await createExportBatchDb({
      fileKind,
      rawItems,
      actorName: auth.actor,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal membuat batch setor di database.");
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const batchId = String(body.batch_id || "").trim();
    const action = String(body.action || "").trim().toLowerCase();
    if (!batchId) {
      return NextResponse.json({ detail: "batch_id wajib diisi." }, { status: 400 });
    }
    if (action === "confirm") {
      const res = await confirmExportBatchDisetorDb({ batchId, actorName: auth.actor });
      return NextResponse.json({ ok: true, ...res });
    }
    if (action === "cancel") {
      const res = await cancelExportBatchDb({ batchId, actorName: auth.actor });
      return NextResponse.json({ ok: true, ...res });
    }
    return NextResponse.json({ detail: "Aksi batch tidak dikenali." }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err, "Gagal memperbarui status batch ekspor.");
  }
}
