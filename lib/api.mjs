import { apiOrigin, ENDPOINTS, MIME_BY_FORMAT } from "./constants.mjs";
import {
  MiniMaxError,
  canFallbackToNextCredential,
  classifyStatus,
  makeHttpError,
  redactSecrets
} from "./errors.mjs";
import { credentialsFor } from "./credentials.mjs";

function withSignalTimeout(signal, timeoutMs) {
  if (!timeoutMs || timeoutMs <= 0) return signal;
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function urlFor(pathname) {
  return new URL(pathname, apiOrigin());
}

async function parsePayload(response) {
  const type = response.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    try {
      return await response.json();
    } catch {
      return {};
    }
  }
  const text = await response.text().catch(() => "");
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return { message: text.slice(0, 2000) };
    }
  }
  return {};
}

export async function minimaxJson(pathname, {
  method = "GET",
  key,
  query,
  body,
  headers = {},
  signal,
  timeoutMs = 60000
} = {}) {
  if (!key) throw new Error("MiniMax API key is missing");
  const url = urlFor(pathname);
  if (query) {
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    }
  }
  const init = {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      ...headers
    },
    redirect: "follow",
    signal: withSignalTimeout(signal, timeoutMs)
  };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new MiniMaxError(redactSecrets(`MiniMax network error: ${error?.message || error}`, [key]), {
      kind: "network",
      cause: error
    });
  }
  const payload = await parsePayload(response);
  if (!response.ok) throw makeHttpError(response.status, payload, [key]);
  if (payload?.base_resp && Number(payload.base_resp.status_code) !== 0) {
    throw new MiniMaxError(redactSecrets(payload.base_resp.status_msg || "MiniMax request failed", [key]), {
      status: response.status,
      code: payload.base_resp.status_code,
      kind: classifyStatus(response.status, payload.base_resp.status_code)
    });
  }
  return payload;
}

export async function minimaxBinary(pathname, {
  key,
  query,
  signal,
  timeoutMs = 120000
} = {}) {
  if (!key) throw new Error("MiniMax API key is missing");
  const url = urlFor(pathname);
  if (query) {
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    }
  }
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/octet-stream" },
      redirect: "follow",
      signal: withSignalTimeout(signal, timeoutMs)
    });
  } catch (error) {
    throw new MiniMaxError(redactSecrets(`MiniMax network error: ${error?.message || error}`, [key]), {
      kind: "network",
      cause: error
    });
  }
  if (!response.ok) {
    const payload = await parsePayload(response);
    throw makeHttpError(response.status, payload, [key]);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  return {
    bytes,
    contentType: (response.headers.get("content-type") || "application/octet-stream").split(";")[0],
    filename: response.headers.get("content-disposition") || ""
  };
}

export async function uploadTextFile({
  key,
  bytes,
  filename = "input.txt",
  purpose = "t2a_async_input",
  mime = "text/plain",
  signal,
  timeoutMs = 120000
}) {
  if (!key) throw new Error("MiniMax API key is missing");
  const form = new FormData();
  form.append("purpose", purpose);
  form.append("file", new Blob([bytes], { type: mime }), filename);
  let response;
  try {
    response = await fetch(urlFor(ENDPOINTS.fileUpload), {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      body: form,
      signal: withSignalTimeout(signal, timeoutMs)
    });
  } catch (error) {
    throw new MiniMaxError(redactSecrets(`MiniMax upload error: ${error?.message || error}`, [key]), {
      kind: "network",
      cause: error
    });
  }
  const payload = await parsePayload(response);
  if (!response.ok) throw makeHttpError(response.status, payload, [key]);
  if (payload?.base_resp && Number(payload.base_resp.status_code) !== 0) {
    throw new MiniMaxError(redactSecrets(payload.base_resp.status_msg || "MiniMax upload failed", [key]), {
      status: response.status,
      code: payload.base_resp.status_code,
      kind: "api"
    });
  }
  return payload;
}

export async function withCredentialFallback(auth, operation, { signal } = {}) {
  const credentials = credentialsFor(auth);
  if (!credentials.length) throw new Error("MiniMax Speech has no usable credentials");
  let lastError;
  for (let i = 0; i < credentials.length; i++) {
    const credential = credentials[i];
    try {
      return await operation(credential.key, credential, signal);
    } catch (error) {
      lastError = error;
      const more = i < credentials.length - 1;
      if (!more || !canFallbackToNextCredential(error)) throw error;
    }
  }
  throw lastError;
}

export function contentTypeForFormat(format) {
  return MIME_BY_FORMAT[String(format || "mp3").toLowerCase()] || "application/octet-stream";
}

export function apiPath(pathname) {
  return urlFor(pathname).pathname;
}
