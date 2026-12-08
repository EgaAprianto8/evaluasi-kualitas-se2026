import { NextResponse } from "next/server";
import {
  ACTOR_COOKIE_NAME,
  apiErrorResponse,
  getRequestedActorFromCookies,
  requireApiActor,
  requireApiSession,
} from "@/lib/apiUtils";
import {
  addOrSelectTeamActorDb,
  deleteTeamActorDb,
  listTeamActorsDb,
  renameTeamActorDb,
} from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;
  try {
    const teamActors = await listTeamActorsDb();
    const requested = await getRequestedActorFromCookies();
    const currentActor =
      (requested &&
        teamActors.find((a) => a.name.toLowerCase() === requested.toLowerCase())?.name) ||
      "";
    return NextResponse.json({
      ok: true,
      team_actors: teamActors,
      current_actor: currentActor,
    });
  } catch (err) {
    return apiErrorResponse(err, "Gagal memuat daftar pemegang akun tim.");
  }
}

export async function POST(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;
  try {
    const body = await request.json().catch(() => ({}));
    const createIfMissing = body.mode !== "select";
    const rejectIfExists = body.mode === "add";
    const result = await addOrSelectTeamActorDb(body.name, { createIfMissing, rejectIfExists });
    const res = NextResponse.json({
      ok: true,
      current_actor: result.actor,
      ...result,
    });
    res.cookies.set(ACTOR_COOKIE_NAME, encodeURIComponent(result.actor), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan pemegang akun tim.");
  }
}

export async function DELETE(request) {
  const auth = await requireApiActor();
  if (auth.error) return auth.error;
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const name = url.searchParams.get("name") || body.name || "";
    const result = await deleteTeamActorDb(name, { requestingActor: auth.actor });
    const currentCookie = await getRequestedActorFromCookies();
    const stillValid =
      currentCookie &&
      result.team_actors.some((a) => a.name.toLowerCase() === currentCookie.toLowerCase());

    const res = NextResponse.json({
      ok: true,
      current_actor: stillValid ? currentCookie : "",
      ...result,
    });
    if (!stillValid) {
      res.cookies.set(ACTOR_COOKIE_NAME, "", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }
    return res;
  } catch (err) {
    return apiErrorResponse(err, "Gagal menghapus pemegang akun dari daftar.");
  }
}

export async function PATCH(request) {
  const auth = await requireApiActor();
  if (auth.error) return auth.error;
  try {
    const body = await request.json().catch(() => ({}));
    const oldName = body.old_name || auth.actor;
    const newName = body.new_name || body.name || "";
    const result = await renameTeamActorDb(oldName, newName, { requestingActor: auth.actor });
    const res = NextResponse.json({
      ok: true,
      current_actor: result.actor,
      ...result,
    });
    res.cookies.set(ACTOR_COOKIE_NAME, encodeURIComponent(result.actor), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (err) {
    return apiErrorResponse(err, "Gagal mengganti nama pemegang akun tim.");
  }
}
