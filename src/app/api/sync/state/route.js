import { NextResponse } from "next/server";
import {
  apiErrorResponse,
  getRequestedActorFromCookies,
  requireApiActor,
  requireApiSession,
} from "@/lib/apiUtils";
import { applyWorkspaceSyncAction, getWorkspaceState } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;
  try {
    const requestedActor = await getRequestedActorFromCookies();
    const state = await getWorkspaceState({ requestedActor });
    return NextResponse.json(state);
  } catch (err) {
    return apiErrorResponse(err, "Gagal memuat status database.");
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const action = String(body.action || "").trim();
    if (!["reset", "replace", "merge"].includes(action)) {
      return NextResponse.json({ detail: "Aksi sinkronisasi tidak valid." }, { status: 400 });
    }
    const result = await applyWorkspaceSyncAction({
      action,
      kbliDecisions: body.kbli_decisions || {},
      ekstrimDecisions: body.ekstrim_decisions || {},
      konfirmasiDrafts: Array.isArray(body.konfirmasi_drafts) ? body.konfirmasi_drafts : [],
      ipasDrafts: Array.isArray(body.ipas_drafts) ? body.ipas_drafts : [],
      actorName: auth.actor,
    });
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyinkronkan progres ke database.");
  }
}
