import { Readable } from "node:stream";
import zlib from "node:zlib";
import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { buildBackupFileName } from "@/lib/backupSnapshot";
import { exportBackupSnapshotDb } from "@/lib/syncRepository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const auth = await requireApiActor(body?.actor_name);
    if (auth.error) return auth.error;

    const recordLog = body?.record_log !== false;
    const prefix =
      body?.prefix === "SE2026_Cadangan_PraPulih"
        ? "SE2026_Cadangan_PraPulih"
        : "SE2026_Snapshot_Cadangan";
    const snapshot = await exportBackupSnapshotDb({
      actorName: auth.actor,
      recordLog,
    });

    const jsonString = JSON.stringify(snapshot);
    const filename = buildBackupFileName(snapshot.created_at, { gzip: true, prefix });
    const gzipStream = Readable.from([Buffer.from(jsonString, "utf8")]).pipe(zlib.createGzip({ level: 9 }));

    return new NextResponse(Readable.toWeb(gzipStream), {
      status: 200,
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Backup-Filename": filename,
        "X-Backup-Created-At": snapshot.created_at,
        "X-Backup-Actor": encodeURIComponent(auth.actor),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return apiErrorResponse(err, "Gagal membuat cadangan snapshot database.");
  }
}
