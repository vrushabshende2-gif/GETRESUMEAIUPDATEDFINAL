import { timingSafeEqual } from "node:crypto";

import { runPendingTasks } from "@/lib/tasks/worker";

export const runtime = "nodejs";

function validRunnerSecret(request: Request) {
  const expected = process.env.TASK_RUNNER_SECRET;
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!expected || !provided) return false;
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer);
}

export async function POST(request: Request) {
  if (!validRunnerSecret(request)) return Response.json({ error: "Task runner authorization is required." }, { status: 401 });
  const count = Math.min(100, Math.max(1, Number(new URL(request.url).searchParams.get("limit")) || 20));
  return Response.json(await runPendingTasks(count), { headers: { "Cache-Control": "no-store" } });
}
