import {
  PROVIDER_ID,
  PROVIDER_NAME,
  SPEECH_MODELS,
  apiOrigin
} from "./constants.mjs";
import { buildAuthorizeResult, credentialsFor } from "./credentials.mjs";
import { MiniMaxError, redactSecrets } from "./errors.mjs";
import { synthesizeSync } from "./sync-tts.mjs";

function modelConfig(model) {
  return {
    name: model.name,
    reasoning: false,
    tool_call: false,
    attachment: false,
    modalities: { input: ["text"], output: ["audio"] },
    limit: { context: 100000, output: 0 },
    cost: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    provider: { npm: "@ai-sdk/openai-compatible" }
  };
}

export function providerConfig() {
  const models = {};
  for (const model of SPEECH_MODELS) models[model.id] = modelConfig(model);
  return {
    name: PROVIDER_NAME,
    npm: "@ai-sdk/openai-compatible",
    api: `${apiOrigin()}/v1`,
    models
  };
}

function errorResponse(error, status = 500) {
  const code = error instanceof MiniMaxError ? error.code : 0;
  const httpStatus = error instanceof MiniMaxError && error.status
    ? error.status
    : status;
  return new Response(JSON.stringify({
    error: {
      message: redactSecrets(error?.message || "MiniMax Speech request failed"),
      code
    }
  }), {
    status: httpStatus,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

function requestFor(input, init) {
  if (input instanceof Request) return init ? new Request(input, init) : input.clone();
  return new Request(input, init);
}

function isSpeechPath(pathname) {
  return pathname === "/audio/speech" || pathname.endsWith("/v1/audio/speech");
}

async function readJsonRequest(req) {
  try {
    return await req.json();
  } catch {
    throw new MiniMaxError("The speech request body must be valid JSON", { status: 400, kind: "invalid_request" });
  }
}

function speechResponse(result) {
  const headers = new Headers({
    "content-type": result.contentType,
    "content-length": String(result.bytes.length),
    "cache-control": "no-store"
  });
  return new Response(result.bytes, { status: 200, headers });
}

async function handleSpeech(req, auth) {
  const body = await readJsonRequest(req);
  const text = body.input ?? body.text;
  if (typeof text !== "string" || !text.trim()) {
    return errorResponse(new Error("speech input is required"), 400);
  }
  try {
    const result = await synthesizeSync({
      text,
      model: body.model,
      voice: body.voice || body.voice_id,
      speed: body.speed,
      vol: body.volume ?? body.vol,
      pitch: body.pitch,
      format: body.response_format || body.format,
      sample_rate: body.sample_rate,
      bitrate: body.bitrate,
      channel: body.channel,
      subtitle_enable: body.subtitle_enable
    }, { auth, signal: req.signal });
    return speechResponse(result);
  } catch (error) {
    return errorResponse(error, 502);
  }
}

async function proxyRequest(req, auth) {
  const credentials = credentialsFor(auth);
  if (!credentials.length) return errorResponse(new Error("MiniMax Speech has no usable credentials"), 401);
  const url = new URL(req.url);
  const allowed = new URL(apiOrigin());
  if (url.origin !== allowed.origin) {
    return errorResponse(new Error("MiniMax Speech only proxies to its configured MiniMax API origin"), 400);
  }
  const headers = new Headers(req.headers);
  headers.set("authorization", `Bearer ${credentials[0].key}`);
  headers.delete("host");
  const upstream = await fetch(url, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
    redirect: "follow",
    signal: req.signal
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: upstream.headers
  });
}

export const MiniMaxSpeechProviderPlugin = async () => ({
  config: async (cfg) => {
    cfg.provider ??= {};
    cfg.provider[PROVIDER_ID] ??= providerConfig();
  },
  provider: {
    id: PROVIDER_ID,
    models: async () => {
      const models = {};
      for (const model of SPEECH_MODELS) models[model.id] = modelConfig(model);
      return models;
    }
  },
  auth: {
    provider: PROVIDER_ID,
    methods: [
      {
        type: "api",
        label: "MiniMax API / 积分 Key",
        placeholder: "sk-api-… 或 sk-cp-…",
        prompts: [
          {
            type: "password",
            key: "apiKey",
            message: "按量 API Key（sk-api-，可留空）",
            placeholder: "sk-api-…"
          },
          {
            type: "password",
            key: "creditsKey",
            message: "订阅 / 积分 Key（sk-cp-，可留空）",
            placeholder: "sk-cp-…"
          },
          {
            type: "select",
            key: "billingPreference",
            message: "优先使用哪种 Key？",
            options: [
              { label: "积分 / 订阅优先", value: "credits-first" },
              { label: "按量 API 优先", value: "api-first" }
            ]
          },
          {
            type: "text",
            key: "label",
            message: "账号名称（可选）",
            placeholder: "例如：MiniMax 语音"
          }
        ],
        async authorize(inputs) {
          const result = buildAuthorizeResult(inputs || {});
          if (result.type === "failed") return result;
          if (inputs?.label) result.metadata.label = String(inputs.label).trim().slice(0, 80);
          return result;
        }
      }
    ],
    async loader(getAuth) {
      const auth = await getAuth();
      return {
        baseURL: `${apiOrigin()}/v1`,
        async fetch(input, init) {
          const req = requestFor(input, init);
          try {
            const url = new URL(req.url);
            if (isSpeechPath(url.pathname)) return handleSpeech(req, auth);
            return proxyRequest(req, auth);
          } catch (error) {
            return errorResponse(error, 502);
          }
        }
      };
    }
  }
});

export const _internal = {
  providerConfig,
  modelConfig,
  isSpeechPath,
  handleSpeech,
  apiOrigin
};
