import {
  AUDIO_FORMATS,
  DEFAULT_FORMAT,
  DEFAULT_MODEL,
  DEFAULT_VOICE,
  MAX_ASYNC_TEXT,
  MAX_SYNC_TEXT,
  MODEL_IDS,
  isValidModel
} from "./constants.mjs";

export function textOf(value) {
  return typeof value === "string" ? value : "";
}

export function countCharacters(text) {
  return Array.from(String(text || "")).length;
}

export function requireText(text, { max = MAX_SYNC_TEXT, label = "text" } = {}) {
  const clean = textOf(text).trim();
  if (!clean) throw new Error(`${label} is required`);
  const count = countCharacters(clean);
  if (count > max) throw new Error(`${label} is too long: ${count} characters, maximum ${max}`);
  return clean;
}

export function normalizeModel(value) {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) return DEFAULT_MODEL;
  const id = clean.startsWith("minimax-speech/") ? clean.slice("minimax-speech/".length) : clean;
  if (!isValidModel(id)) throw new Error(`Unsupported MiniMax speech model: ${clean}`);
  return id;
}

export function normalizeVoice(value) {
  const clean = typeof value === "string" ? value.trim() : "";
  return clean && clean.length <= 256 ? clean : DEFAULT_VOICE;
}

export function normalizeFormat(value) {
  const clean = typeof value === "string" ? value.trim().toLowerCase() : "";
  return AUDIO_FORMATS.includes(clean) ? clean : DEFAULT_FORMAT;
}

export function numberIn(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function integerIn(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function voiceSetting(input = {}) {
  return {
    voice_id: normalizeVoice(input.voice || input.voice_id),
    speed: numberIn(input.speed, 0.5, 2, 1),
    vol: numberIn(input.vol ?? input.volume, 0, 10, 1),
    pitch: integerIn(input.pitch, -12, 12, 0),
    ...(input.emotion ? { emotion: String(input.emotion) } : {})
  };
}

export function syncAudioSetting(input = {}) {
  return {
    sample_rate: integerIn(input.sample_rate, 8000, 48000, 32000),
    bitrate: integerIn(input.bitrate, 32000, 256000, 128000),
    format: normalizeFormat(input.format || input.response_format),
    channel: integerIn(input.channel, 1, 2, 1)
  };
}

export function asyncAudioSetting(input = {}) {
  return {
    audio_sample_rate: integerIn(input.sample_rate ?? input.audio_sample_rate, 8000, 48000, 32000),
    bitrate: integerIn(input.bitrate, 32000, 256000, 128000),
    format: normalizeFormat(input.format || input.response_format),
    channel: integerIn(input.channel, 1, 2, 1)
  };
}

export function safeFilename(value, fallback = "minimax-speech") {
  const base = String(value || fallback)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\.+$/g, "")
    .trim()
    .slice(0, 160);
  return base || fallback;
}

export function withExtension(filename, format) {
  const base = safeFilename(filename);
  const ext = `.${normalizeFormat(format)}`;
  return base.toLowerCase().endsWith(ext) ? base : base + ext;
}

export function assertModelList() {
  return MODEL_IDS.slice();
}

export function maxForMode(mode) {
  return mode === "async" ? MAX_ASYNC_TEXT : MAX_SYNC_TEXT;
}
