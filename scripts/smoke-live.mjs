#!/usr/bin/env node
/**
 * One-off live smoke test for the MiniMax Speech plugin.
 *
 * Required:
 *   MINIMAX_API_KEY=sk-api-...
 *
 * Optional:
 *   MINIMAX_SMOKE_TEXT="插件联调测试。"
 *   MINIMAX_SMOKE_TIMEOUT_SECONDS=300
 *
 * The key is read only from the environment; it is never written to this repo.
 */
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildAuthorizeResult } from "../lib/credentials.mjs";
import { MiniMaxSpeechProviderPlugin } from "../lib/provider.mjs";
import { MiniMaxSpeechToolsPlugin } from "../lib/runtime.mjs";
import { apiOrigin } from "../lib/constants.mjs";

const key = process.env.MINIMAX_API_KEY?.trim();
if (!key) {
  console.error("Set MINIMAX_API_KEY in the environment before running this script.");
  process.exit(2);
}

const text = process.env.MINIMAX_SMOKE_TEXT || "插件联调测试。";
const timeoutSeconds = Number(process.env.MINIMAX_SMOKE_TIMEOUT_SECONDS || 300);
const root = await mkdtemp(path.join(tmpdir(), "minimax-speech-live-"));
const configDir = path.join(root, "config");
const stateDir = path.join(root, "state");
const outputDir = path.join(root, "output");
process.env.MINIMAX_SPEECH_STATE_DIR = stateDir;
process.env.MINIMAX_SPEECH_OUTPUT_DIR = outputDir;

const started = Date.now();
const report = { origin: apiOrigin(), text_length: Array.from(text).length, checks: {} };

try {
  await mkdir(configDir, { recursive: true });

  const auth = buildAuthorizeResult({
    apiKey: key,
    billingPreference: "api-first"
  });
  if (auth.type !== "success") throw new Error(auth.error || "Could not build auth");
  auth.metadata.label = "Live smoke account";
  await writeFile(path.join(configDir, "plugin-auth.json"), JSON.stringify({
    "minimax-speech": auth
  }, null, 2), { mode: 0o600 });

  // 1. Native /v1/audio/speech path through the Magpie provider loader.
  const provider = await MiniMaxSpeechProviderPlugin();
  const loader = await provider.auth.loader(async () => auth);
  const speech = await loader.fetch(new Request(`${apiOrigin()}/v1/audio/speech`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: "speech-2.8-turbo",
      input: text,
      voice: "female-shaonv",
      response_format: "mp3",
      speed: 1
    })
  }));
  if (!speech.ok) throw new Error(`native speech failed: HTTP ${speech.status}`);
  const speechBytes = new Uint8Array(await speech.arrayBuffer());
  if (!speechBytes.length) throw new Error("native speech returned empty audio");
  report.checks.native_speech = {
    ok: true,
    status: speech.status,
    content_type: speech.headers.get("content-type"),
    bytes: speechBytes.length
  };

  // 2. Tools plugin: async create -> status -> download.
  const tools = (await MiniMaxSpeechToolsPlugin({ directory: configDir })).tool;
  const ctx = { directory: root, abort: AbortSignal.timeout(10 * 60 * 1000) };
  const submitted = await tools.tts_async_submit.execute({
    text,
    model: "speech-2.8-turbo",
    voice_id: "female-shaonv",
    filename: "live-smoke"
  }, ctx);
  const taskId = submitted.metadata.task_id;
  report.checks.async_submit = { ok: true, task_id: taskId, billing: submitted.metadata.billing };
  let status = "processing";
  let last;
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    last = await tools.tts_async_status.execute({ task_id: taskId }, ctx);
    status = last.metadata.status;
    if (["success", "failed", "expired"].includes(status)) break;
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  report.checks.async_status = { ok: status === "success", status };
  if (status !== "success") throw new Error(`async task ended as ${status}`);
  const downloaded = await tools.tts_async_download.execute({ task_id: taskId }, ctx);
  report.checks.async_download = {
    ok: true,
    path: downloaded.metadata.path,
    bytes: downloaded.metadata.bytes,
    format: downloaded.metadata.format
  };
  report.elapsed_seconds = Math.round((Date.now() - started) / 1000);
  console.log(JSON.stringify(report, null, 2));
} finally {
  delete process.env.MINIMAX_SPEECH_STATE_DIR;
  delete process.env.MINIMAX_SPEECH_OUTPUT_DIR;
  // Keep generated smoke audio for inspection; remove only transient config.
  // The key was never written outside the temporary plugin-auth file.
  await rm(configDir, { recursive: true, force: true });
  console.log(`temporary root kept for output inspection: ${root}`);
}
