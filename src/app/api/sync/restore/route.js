import zlib from "node:zlib";
import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { validateBackupSnapshot } from "@/lib/backupSnapshot";
import { restoreBackupSnapshotDb } from "@/lib/syncRepository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isGzipBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

export async function POST(req) {
  try {
    const rawBuf = Buffer.from(await req.arrayBuffer());
    if (rawBuf.length === 0) {
      return NextResponse.json({ detail: "Payload cadangan kosong." }, { status: 400 });
    }

    let jsonText;
    try {
      const contentEnc = String(req.headers.get("content-encoding") || "").toLowerCase();
      const contentType = String(req.headers.get("content-type") || "").toLowerCase();
      const unzipped =
        contentEnc.includes("gzip") || contentType.includes("gzip") || isGzipBuffer(rawBuf)
          ? zlib.gunzipSync(rawBuf)
          : rawBuf;
      jsonText = unzipped.toString("utf8");
    } catch {
      return NextResponse.json({ detail: "Gagal mendekompresi file cadangan gzip." }, { status: 400 });
    }

    let body;
    try {
      body = JSON.parse(jsonText);
    } catch {
      return NextResponse.json({ detail: "Format JSON file cadangan tidak valid." }, { status: 400 });
    }

    const headerActor = req.headers.get("x-actor-name");
    const actorClaim = body?.actor_name || (headerActor ? decodeURIComponent(headerActor) : "");
    const rawSnapshot = body?.snapshot ?? body;

    const auth = await requireApiActor(actorClaim);
    if (auth.error) return auth.error;

    try {
      validateBackupSnapshot(rawSnapshot);
    } catch (validationErr) {
      return NextResponse.json(
        { detail: validationErr?.message || "Isi file cadangan tidak valid." },
        { status: 400 }
      );
    }

    const result = await restoreBackupSnapshotDb({
      snapshot: rawSnapshot,
      actorName: auth.actor,
      recordLog: true,
    });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return apiErrorResponse(err, "Gagal memulihkan database dari cadangan.");
  }
}
