import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { synthesizeSync } from "../lib/sync-tts.mjs";
import { submitAsync, queryAsync, downloadAsync } from "../lib/async-tts.mjs";
import { MiniMaxSpeechToolsPlugin } from "../lib/runtime.mjs";
import { clearVoiceCache, getVoices } from "../lib/voices.mjs";
import { buildAuthorizeResult, credentialsFor } from "../lib/credentials.mjs";

const goodKey = "sk-api-test-good";
const badKey = "sk-api-test-bad";
const emptyCreditsKey = "sk-cp-test-empty";
const audioBytes = Buffer.from("4944330400000000544553542d415544494f", "hex");
let server;
let origin;
let queryCount = 0;
let seenKeys = [];
let uploadCount = 0;
let lastCreateBody = null;
let lastUploadBytes = 0;

async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function json(res, status, value) {
  const bytes = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { "content-type": "application/json", "content-length": bytes.length });
  res.end(bytes);
}

async function handle(req, res) {
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) seenKeys.push(auth.slice(7));
  const url = new URL(req.url, origin);
  const raw = await body(req);
  if (url.pathname === "/v1/t2a_v2") {
    if (auth === `Bearer ${badKey}`) return json(res, 401, { base_resp: { status_code: 1004, status_msg: "bad key" } });
    if (auth === `Bearer ${emptyCreditsKey}`) return json(res, 200, { base_resp: { status_code: 2053, status_msg: "积分不足" } });
    const payload = JSON.parse(raw.toString());
    return json(res, 200, {
      data: { audio: audioBytes.toString("hex"), status: 2 },
      extra_info: { audio_size: audioBytes.length, usage_characters: payload.text.length },
      base_resp: { status_code: 0, status_msg: "success" }
    });
  }
  if (url.pathname === "/v1/get_voice") {
    if (auth === `Bearer ${badKey}`) return json(res, 401, { base_resp: { status_code: 1004, status_msg: "bad key" } });
    return json(res, 200, {
      system_voice: [{ voice_id: "female-shaonv", voice_name: "少女音色", description: [] }],
      voice_cloning: [],
      voice_generation: [],
      base_resp: { status_code: 0, status_msg: "success" }
    });
  }
  if (url.pathname === "/v1/files/upload") {
    uploadCount++;
    lastUploadBytes = raw.length;
    return json(res, 200, {
      file: { file_id: 777, bytes: raw.length, filename: "input.txt", purpose: "t2a_async_input" },
      base_resp: { status_code: 0, status_msg: "success" }
    });
  }
  if (url.pathname === "/v1/t2a_async_v2") {
    if (auth === `Bearer ${badKey}`) return json(res, 401, { base_resp: { status_code: 1004, status_msg: "bad key" } });
    lastCreateBody = JSON.parse(raw.toString());
    return json(res, 200, {
      task_id: 12345,
      file_id: 67890,
      usage_characters: 16,
      base_resp: { status_code: 0, status_msg: "success" }
    });
  }
  if (url.pathname === "/v1/query/t2a_async_query_v2") {
    queryCount++;
    return json(res, 200, {
      task_id: 12345,
      status: queryCount % 2 ? "Processing" : "Success",
      file_id: 67890,
      base_resp: { status_code: 0, status_msg: "success" }
    });
  }
  if (url.pathname === "/v1/files/retrieve_content") {
    res.writeHead(200, { "content-type": "audio/mpeg", "content-length": audioBytes.length });
    return res.end(audioBytes);
  }
  if (url.pathname === "/v1/models") {
    return json(res, 200, { object: "list", data: [{ id: "MiniMax-M4" }] });
  }
  return json(res, 404, { base_resp: { status_code: 404, status_msg: "not found" } });
}

before(async () => {
  server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  origin = `http://127.0.0.1:${port}`;
  process.env.MINIMAX_API_ORIGIN = origin;
});

after(async () => {
  clearVoiceCache();
  delete process.env.MINIMAX_API_ORIGIN;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

describe("credentials", () => {
  it("runs credits first by default and keeps both keys", () => {
    const auth = { type: "api", key: "sk-cp-primary", metadata: { creditsKey: "sk-cp-primary", apiKey: "sk-api-fallback" } };
    assert.deepEqual(credentialsFor(auth).map((c) => c.role), ["credits", "api"]);
  });

  it("honors api-first", () => {
    const auth = { type: "api", key: "sk-cp-primary", metadata: { creditsKey: "sk-cp-primary", apiKey: "sk-api-fallback", billingPreference: "api-first" } };
    assert.deepEqual(credentialsFor(auth).map((c) => c.role), ["api", "credits"]);
  });

  it("rejects an empty login", () => {
    assert.equal(buildAuthorizeResult({}).type, "failed");
  });
});

describe("MiniMax API adapters", () => {
  it("falls back from an invalid credits key to a valid API key", async () => {
    const auth = { type: "api", key: badKey, metadata: { creditsKey: badKey, apiKey: goodKey } };
    const result = await synthesizeSync({ text: "测试", model: "speech-2.8-turbo" }, { auth });
    assert.equal(result.billing, "api");
    assert.deepEqual(result.bytes, audioBytes);
    assert.ok(seenKeys.includes(badKey));
    assert.ok(seenKeys.includes(goodKey));
  });

  it("falls back when the credits key is out of credits (business code 2053)", async () => {
    const auth = { type: "api", key: emptyCreditsKey, metadata: { creditsKey: emptyCreditsKey, apiKey: goodKey } };
    const result = await synthesizeSync({ text: "测试" }, { auth });
    assert.equal(result.billing, "api");
    assert.deepEqual(result.bytes, audioBytes);
  });

  it("submits, queries and downloads async speech", async () => {
    const auth = { type: "api", key: goodKey, metadata: { apiKey: goodKey } };
    const task = await submitAsync({ text: "异步测试", model: "speech-2.8-turbo" }, { auth });
    assert.equal(task.task_id, "12345");
    assert.equal(task.billing, "api");
    const status = await queryAsync({ taskId: task.task_id, auth });
    assert.equal(status.status, "processing");
    const status2 = await queryAsync({ taskId: task.task_id, auth });
    assert.equal(status2.status, "success");
    const file = await downloadAsync({ fileId: status2.file_id, auth });
    assert.deepEqual(file.bytes, audioBytes);
    assert.equal(file.format, "mp3");
  });

  it("lists voices", async () => {
    const auth = { type: "api", key: goodKey, metadata: { apiKey: goodKey } };
    const result = await getVoices({ auth, refresh: true });
    assert.equal(result.count, 1);
    assert.equal(result.voices[0].voice_id, "female-shaonv");
  });

  it("uploads a text file and uses text_file_id in the async task", async () => {
    const auth = { type: "api", key: goodKey, metadata: { apiKey: goodKey } };
    const task = await submitAsync(
      { model: "speech-2.8-turbo" },
      { auth, file: { bytes: Buffer.from("file input"), filename: "input.txt", mime: "text/plain" } }
    );
    assert.equal(task.task_id, "12345");
    assert.equal(task.input_kind, "file");
    assert.equal(task.text_file_id, "777");
    assert.equal(lastCreateBody.text_file_id, 777);
    assert.equal(lastCreateBody.text, undefined);
    assert.ok(lastUploadBytes > 0);
    assert.ok(uploadCount > 0);
  });
});

describe("tools", () => {
  it("runs a sync tool and async task lifecycle through the Magpie account store", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "minimax-speech-tool-"));
    const out = path.join(root, "out");
    process.env.MINIMAX_SPEECH_STATE_DIR = path.join(root, "state");
    process.env.MINIMAX_SPEECH_OUTPUT_DIR = out;
    try {
      await mkdir(root, { recursive: true });
      await writeFile(path.join(root, "plugin-auth.json"), JSON.stringify({
        "minimax-speech": {
          type: "api",
          key: goodKey,
          metadata: { apiKey: goodKey, billingPreference: "api-first", label: "Test account" }
        }
      }, null, 2), { mode: 0o600 });
      const tools = (await MiniMaxSpeechToolsPlugin({ directory: root })).tool;
      const ctx = { directory: root, abort: AbortSignal.timeout(10000) };

      const sync = await tools.tts_sync.execute({ text: "同步测试" }, ctx);
      assert.ok(sync.output.endsWith(".mp3"));
      assert.deepEqual(await readFile(sync.output), audioBytes);

      const submitted = await tools.tts_async_submit.execute({ text: "异步测试", filename: "async" }, ctx);
      assert.equal(submitted.metadata.task_id, "12345");
      const status = await tools.tts_async_status.execute({ task_id: "12345" }, ctx);
      assert.ok(["processing", "success"].includes(status.metadata.status));
      const status2 = await tools.tts_async_status.execute({ task_id: "12345" }, ctx);
      assert.equal(status2.metadata.status, "success");
      const downloaded = await tools.tts_async_download.execute({ task_id: "12345" }, ctx);
      assert.ok(downloaded.output.endsWith(".mp3"));
      assert.deepEqual(await readFile(downloaded.output), audioBytes);

      const tasks = await tools.tts_tasks.execute({}, ctx);
      assert.equal(tasks.metadata.tasks.length, 1);
      assert.equal(tasks.metadata.tasks[0].task_id, "12345");

      await writeFile(path.join(root, "sample.txt"), "项目内文本文件");
      const fromFile = await tools.tts_async_submit.execute({ text_file: "sample.txt" }, ctx);
      assert.equal(fromFile.metadata.input_kind, "file");
      assert.equal(fromFile.metadata.text_file_id, "777");
      await assert.rejects(
        () => tools.tts_async_submit.execute({ text_file: "../outside.txt" }, ctx),
        /inside the current project directory/
      );
    } finally {
      delete process.env.MINIMAX_SPEECH_STATE_DIR;
      delete process.env.MINIMAX_SPEECH_OUTPUT_DIR;
      await rm(root, { recursive: true, force: true });
    }
  });
});
