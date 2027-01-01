import { handleSchedule } from "@vercel/schedules";
import { runScheduledReschedule } from "@/lib/cron-reschedule";

export const runtime = "nodejs";
export const POST = handleSchedule(async () => runScheduledReschedule());
