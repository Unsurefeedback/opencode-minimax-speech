export const PACKAGE_NAME = "opencode-minimax-speech";
export const PROVIDER_ID = "minimax-speech";
export const PROVIDER_NAME = "MiniMax Speech";
export const DEFAULT_API_ORIGIN = "https://api.minimax.cn";
export const DEFAULT_MODEL = "speech-2.8-turbo";
export const DEFAULT_VOICE = "female-shaonv";
export const DEFAULT_FORMAT = "mp3";
export const MAX_SYNC_TEXT = 8000;
export const MAX_ASYNC_TEXT = 100000;
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export const SPEECH_MODELS = Object.freeze([
  { id: "speech-2.8-hd", name: "MiniMax Speech 2.8 HD" },
  { id: "speech-2.8-turbo", name: "MiniMax Speech 2.8 Turbo" },
  { id: "speech-2.6-hd", name: "MiniMax Speech 2.6 HD" },
  { id: "speech-2.6-turbo", name: "MiniMax Speech 2.6 Turbo" },
  { id: "speech-02-hd", name: "MiniMax Speech 02 HD" },
  { id: "speech-02-turbo", name: "MiniMax Speech 02 Turbo" },
  { id: "speech-01-hd", name: "MiniMax Speech 01 HD" },
  { id: "speech-01-turbo", name: "MiniMax Speech 01 Turbo" }
]);

export const MODEL_IDS = Object.freeze(SPEECH_MODELS.map((m) => m.id));

export const AUDIO_FORMATS = Object.freeze(["mp3", "wav", "flac", "pcm", "pcmu_raw", "pcmu_wav", "opus"]);

export const MIME_BY_FORMAT = Object.freeze({
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  pcm: "application/octet-stream",
  pcmu_raw: "application/octet-stream",
  pcmu_wav: "audio/wav",
  opus: "audio/opus"
});

export const ENDPOINTS = Object.freeze({
  models: "/v1/models",
  voices: "/v1/get_voice",
  syncTts: "/v1/t2a_v2",
  asyncCreate: "/v1/t2a_async_v2",
  asyncQuery: "/v1/query/t2a_async_query_v2",
  fileUpload: "/v1/files/upload",
  fileContent: "/v1/files/retrieve_content"
});

export function apiOrigin() {
  const value = process.env.MINIMAX_API_ORIGIN || DEFAULT_API_ORIGIN;
  return value.replace(/\/+$/, "");
}

export function isValidModel(id) {
  return MODEL_IDS.includes(id);
}
