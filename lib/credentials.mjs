import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PROVIDER_ID } from "./constants.mjs";

function object(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return {};
}

export function metadataOf(auth) {
  return object(auth?.metadata);
}

export function preferenceOf(auth) {
  const value = metadataOf(auth).billingPreference;
  return value === "api-first" ? "api-first" : "credits-first";
}

export function keyFingerprint(key) {
  return createHash("sha256").update(String(key || "")).digest("hex").slice(0, 16);
}

export function accountIdForKeys(keys) {
  const joined = [...new Set(keys.filter(Boolean))].sort().join("\n");
  return "minimax-speech:" + keyFingerprint(joined);
}

export function credentialsFor(auth) {
  if (!auth || (auth.type !== "api" && auth.type !== "success")) return [];
  const meta = metadataOf(auth);
  const apiKey = typeof meta.apiKey === "string" ? meta.apiKey.trim() : "";
  const creditsKey = typeof meta.creditsKey === "string" ? meta.creditsKey.trim() : "";
  const fallbackKey = typeof auth.key === "string" ? auth.key.trim() : "";

  const api = apiKey || (fallbackKey.startsWith("sk-api-") ? fallbackKey : "");
  const credits = creditsKey || (fallbackKey.startsWith("sk-cp-") ? fallbackKey : "");
  const ordered = preferenceOf(auth) === "api-first"
    ? [
        { role: "api", key: api },
        { role: "credits", key: credits }
      ]
    : [
        { role: "credits", key: credits },
        { role: "api", key: api }
      ];

  const seen = new Set();
  return ordered.filter((item) => {
    if (!item.key || seen.has(item.key)) return false;
    seen.add(item.key);
    return true;
  });
}

export function primaryKeyFor(auth) {
  return credentialsFor(auth)[0]?.key || "";
}

export function accountLabel(auth, fallback = "MiniMax Speech") {
  const meta = metadataOf(auth);
  if (typeof meta.label === "string" && meta.label.trim()) return meta.label.trim();
  const key = primaryKeyFor(auth);
  return key ? `${fallback} · ${key.slice(-4)}` : fallback;
}

export function safeAccountSummary(accountId, auth) {
  const meta = metadataOf(auth);
  return {
    account: accountId,
    label: accountLabel(auth),
    billing: preferenceOf(auth),
    hasCreditsKey: credentialsFor(auth).some((c) => c.role === "credits"),
    hasApiKey: credentialsFor(auth).some((c) => c.role === "api"),
    warnings: Array.isArray(meta.warnings) ? meta.warnings : []
  };
}

function belongsToProvider(key) {
  return key === PROVIDER_ID || (key.startsWith(`${PROVIDER_ID}#`) && key.length > PROVIDER_ID.length + 1);
}

export async function readAuthStore(configDirectory) {
  if (!configDirectory) throw new Error("Magpie config directory is unavailable");
  const file = path.join(configDirectory, "plugin-auth.json");
  let raw;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`Sign in to ${PROVIDER_ID} in Magpie before using MiniMax Speech`);
    }
    throw new Error("MiniMax Speech: Magpie's plugin-auth.json could not be read");
  }
  const parsed = JSON.parse(raw);
  if (!object(parsed)) throw new Error("MiniMax Speech: invalid Magpie account store");
  return parsed;
}

export function accountIdsInStore(store) {
  return Object.keys(store)
    .filter(belongsToProvider)
    .sort((a, b) => (a === PROVIDER_ID ? -1 : b === PROVIDER_ID ? 1 : a.localeCompare(b)));
}

export function pickAccount(store, selector) {
  const ids = accountIdsInStore(store);
  if (!ids.length) {
    throw new Error(`Sign in to ${PROVIDER_ID} in Magpie before using MiniMax Speech`);
  }
  if (!selector) return { accountId: ids[0], auth: store[ids[0]] };
  const wanted = String(selector).toLowerCase();
  for (const id of ids) {
    const auth = store[id];
    const label = accountLabel(auth).toLowerCase();
    if (id.toLowerCase() === wanted || label === wanted || id.toLowerCase().endsWith(wanted)) {
      return { accountId: id, auth };
    }
  }
  throw new Error(`MiniMax Speech account not found: ${selector}`);
}

export async function resolveAccount(configDirectory, selector) {
  const store = await readAuthStore(configDirectory);
  const picked = pickAccount(store, selector);
  if (!credentialsFor(picked.auth).length) {
    throw new Error(`MiniMax Speech account ${picked.accountId} has no usable API key`);
  }
  return picked;
}

export function buildAuthorizeResult({ creditsKey, apiKey, billingPreference, warnings = [] }) {
  const cleanCredits = String(creditsKey || "").trim();
  const cleanApi = String(apiKey || "").trim();
  if (!cleanCredits && !cleanApi) {
    return { type: "failed", error: "Enter a MiniMax subscription/credits key or API key." };
  }
  if (cleanCredits && !cleanCredits.startsWith("sk-cp-")) {
    return { type: "failed", error: "The subscription/credits key should start with sk-cp-." };
  }
  if (cleanApi && !cleanApi.startsWith("sk-api-")) {
    return { type: "failed", error: "The pay-as-you-go API key should start with sk-api-." };
  }
  const preference = billingPreference === "api-first" ? "api-first" : "credits-first";
  const primary = preference === "api-first"
    ? (cleanApi || cleanCredits)
    : (cleanCredits || cleanApi);
  return {
    type: "success",
    key: primary,
    accountId: `MiniMax Speech · ${primary.slice(-4)}`,
    metadata: {
      label: `MiniMax Speech · ${primary.slice(-4)}`,
      billingPreference: preference,
      creditsKey: cleanCredits || undefined,
      apiKey: cleanApi || undefined,
      warnings
    }
  };
}
