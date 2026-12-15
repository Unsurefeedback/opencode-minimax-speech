import { ENDPOINTS, MIME_BY_FORMAT } from "./constants.mjs";
import { minimaxJson } from "./api.mjs";
import { withCredentialFallback } from "./api.mjs";
import { MiniMaxError } from "./errors.mjs";
import {
  normalizeFormat,
  normalizeModel,
  requireText,
  syncAudioSetting,
  voiceSetting
} from "./validation.mjs";

function decodeAudio(value, format) {
  if (typeof value !== "string" || !value) {
    throw new MiniMaxError("MiniMax returned no audio data", { kind: "api" });
  }
  if (/^https:\/\//i.test(value)) {
    throw new MiniMaxError("MiniMax returned a URL instead of inline audio", { kind: "api" });
  }
  if (/^[0-9a-f]+$/i.test(value) && value.length % 2 === 0) {
    return Buffer.from(value, "hex");
  }
  return Buffer.from(value, "base64");
}

export async function synthesizeSync(input, { auth, signal } = {}) {
  const text = requireText(input.text ?? input.input);
  const model = normalizeModel(input.model);
  const format = normalizeFormat(input.format || input.response_format);
  const voice = voiceSetting(input);
  const audio = syncAudioSetting({ ...input, format });
  const result = await withCredentialFallback(auth, async (key, credential) => {
    const payload = await minimaxJson(ENDPOINTS.syncTts, {
      method: "POST",
      key,
      signal,
      body: {
        model,
        text,
        stream: false,
        voice_setting: voice,
        audio_setting: audio,
        subtitle_enable: Boolean(input.subtitle_enable),
        output_format: "hex"
      }
    });
    return { payload, credential };
  }, { signal });
  const bytes = decodeAudio(result.payload?.data?.audio, format);
  return {
    bytes,
    format,
    contentType: MIME_BY_FORMAT[format] || "application/octet-stream",
    model,
    voice_id: voice.voice_id,
    usage: result.payload?.extra_info || {},
    billing: result.credential.role,
    trace_id: result.payload?.trace_id
  };
}
