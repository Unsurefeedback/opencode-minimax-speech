import { ENDPOINTS } from "./constants.mjs";
import { minimaxJson, withCredentialFallback } from "./api.mjs";
import { keyFingerprint } from "./credentials.mjs";

const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;

function flatten(payload) {
  const system = Array.isArray(payload.system_voice) ? payload.system_voice : [];
  const cloning = Array.isArray(payload.voice_cloning) ? payload.voice_cloning : [];
  const generation = Array.isArray(payload.voice_generation) ? payload.voice_generation : [];
  return [
    ...system.map((v) => ({ ...v, type: "system" })),
    ...cloning.map((v) => ({ ...v, type: "cloning" })),
    ...generation.map((v) => ({ ...v, type: "generation" }))
  ];
}

export async function getVoices({ auth, voiceType = "all", signal, refresh = false } = {}) {
  const key = keyFingerprint(JSON.stringify(auth?.metadata || {}));
  const now = Date.now();
  if (!refresh && cache.has(key) && cache.get(key).expiresAt > now) {
    return cache.get(key).value;
  }
  const result = await withCredentialFallback(auth, async (apiKey, credential) => {
    const payload = await minimaxJson(ENDPOINTS.voices, {
      method: "POST",
      key: apiKey,
      signal,
      body: { voice_type: voiceType === "all" ? "all" : voiceType }
    });
    return { payload, credential };
  }, { signal });
  const voices = flatten(result.payload);
  const value = {
    voices,
    count: voices.length,
    billing: result.credential.role
  };
  cache.set(key, { expiresAt: now + CACHE_MS, value });
  return value;
}

export function filterVoices(voices, { type, query, limit = 50 } = {}) {
  const q = String(query || "").trim().toLowerCase();
  const wantedType = type && type !== "all" ? String(type) : "";
  const filtered = voices.filter((voice) => {
    if (wantedType && voice.type !== wantedType) return false;
    if (!q) return true;
    return [voice.voice_id, voice.voice_name, ...(voice.description || [])]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(q));
  });
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return {
    total: filtered.length,
    returned: Math.min(filtered.length, n),
    voices: filtered.slice(0, n)
  };
}

export function clearVoiceCache() {
  cache.clear();
}
