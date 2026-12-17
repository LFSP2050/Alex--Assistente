import { getCloudflareContext } from "@opennextjs/cloudflare";
import { runReminders } from "@/app/api/cron/reminders/route";
import { runReschedule } from "@/app/api/cron/reschedule/route";
import { deletePrivateRecord, insertPrivateRecordIfAbsent, readPrivateRecord, writePrivateRecord } from "@/lib/persistent-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = getCloudflareContext();
  const cronEnv = env as unknown as { CRON_SECRET?: string };
  const secret = cronEnv.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cron = request.headers.get("x-alex-cron");
  try {
    if (cron === "storage-smoke") {
      const key = "__alex_cloudflare_storage_smoke__";
      const firstInsert = await insertPrivateRecordIfAbsent(key, "first");
      const duplicateInsert = await insertPrivateRecordIfAbsent(key, "duplicate");
      const firstRead = await readPrivateRecord(key);
      await writePrivateRecord(key, "updated");
      const secondRead = await readPrivateRecord(key);
      await deletePrivateRecord(key);
      const afterDelete = await readPrivateRecord(key);
      if (!firstInsert || duplicateInsert || firstRead !== "first" || secondRead !== "updated" || afterDelete !== null) {
        return Response.json({ error: "D1 storage smoke test failed" }, { status: 500 });
      }
      return Response.json({ ok: true, storage: "D1 CRUD and unique insert verified" });
    }
    if (cron === "*/15 * * * *") {
      await runReminders();
      return Response.json({ ok: true, job: "reminders" });
    }
    if (cron === "*/30 * * * *") {
      await runReschedule();
      return Response.json({ ok: true, job: "reschedule" });
    }
    return Response.json({ error: "Unknown cron schedule" }, { status: 400 });
  } catch (error) {
    console.error("ALEX scheduled job failed", error);
    return Response.json({ error: "Scheduled job failed" }, { status: 500 });
  }
}
