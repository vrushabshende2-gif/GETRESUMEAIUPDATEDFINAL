import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";

function loadLocalEnvironment() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || line.trimStart().startsWith("#") || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
}

loadLocalEnvironment();

const port = process.env.PORT || "3000";
const runnerSecret = process.env.TASK_RUNNER_SECRET;
const serverPath = existsSync("server.js") ? "server.js" : ".next/standalone/server.js";
const server = spawn(process.execPath, [serverPath], { env: process.env, stdio: "inherit" });

let stopped = false;
let shutdownRequested = false;
let timer;
const taskIntervalMs = 15_000;

async function runTasks() {
  if (!runnerSecret || stopped) return;
  try {
    await fetch("http://127.0.0.1:" + port + "/api/internal/tasks/run?limit=20", {
      method: "POST",
      headers: { authorization: "Bearer " + runnerSecret },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // The server may still be starting, or a transient request can be retried next interval.
  }
}

if (runnerSecret) {
  setTimeout(() => { void runTasks(); }, 2_000).unref();
  timer = setInterval(() => { void runTasks(); }, taskIntervalMs);
  timer.unref();
} else {
  console.warn("TASK_RUNNER_SECRET is not set; durable background tasks will not be processed.");
}

function shutdown(signal) {
  shutdownRequested = true;
  stopped = true;
  if (timer) clearInterval(timer);
  server.kill(signal);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
server.once("exit", (code) => {
  stopped = true;
  if (timer) clearInterval(timer);
  process.exit(shutdownRequested ? 0 : code ?? 1);
});
