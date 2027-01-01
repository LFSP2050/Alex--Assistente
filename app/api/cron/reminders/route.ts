import { handleSchedule } from "@vercel/schedules";
import { runScheduledReminders } from "@/lib/cron-reminders";

export const runtime = "nodejs";
export const POST = handleSchedule(async () => runScheduledReminders());
