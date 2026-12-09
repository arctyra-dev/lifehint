import { timingSafeEqual } from "node:crypto";
import { handleJob } from "@/worker/handlers";
import { queueDependencies, runNextJob } from "@/worker/runtime";
import { scheduleDueJobs } from "@/worker/scheduler";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  const secret = process.env.LIFEHINT_WORKER_SECRET;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const signal = AbortSignal.timeout(85_000);
  try {
    await scheduleDueJobs();
    const processed = await runNextJob({ ...queueDependencies, handle: handleJob }, signal);
    return Response.json({ processed }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Worker unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
