export class MiniMaxError extends Error {
  constructor(message, { status = 0, code = 0, kind = "api", cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = "MiniMaxError";
    this.status = status;
    this.code = code;
    this.kind = kind;
  }
}

// Codes from MiniMax's public error-code table:
// https://platform.minimax.cn/docs/api-reference/errorcode
const AUTH_CODES = new Set([1004, 2049]);
const BALANCE_CODES = new Set([1008, 2053, 2056, 2057, 2061, 2062, 2067, 2068]);
const RATE_CODES = new Set([1002, 2045, 2046, 2047]);

export function canFallbackToNextCredential(error) {
  if (!(error instanceof MiniMaxError)) return false;
  if ([401, 402, 403, 429].includes(error.status)) return true;
  if (AUTH_CODES.has(Number(error.code)) || BALANCE_CODES.has(Number(error.code))) return true;
  return ["auth", "balance", "rate_limit"].includes(error.kind);
}

export function classifyStatus(status, code) {
  if (status === 401 || AUTH_CODES.has(Number(code))) return "auth";
  if (status === 402 || BALANCE_CODES.has(Number(code))) return "balance";
  if (status === 429 || RATE_CODES.has(Number(code))) return "rate_limit";
  if (status >= 500) return "upstream";
  if (status === 400) return "invalid_request";
  return "api";
}

export function redactSecrets(value, secrets = []) {
  let text = String(value ?? "");
  for (const secret of secrets) {
    if (secret && secret.length >= 8) text = text.split(secret).join("[redacted]");
  }
  return text.replace(/sk-(?:api|cp)-[A-Za-z0-9._-]+/g, "[redacted]");
}

export function errorMessageFromPayload(payload, fallback = "MiniMax request failed") {
  const base = payload?.base_resp;
  return redactSecrets(base?.status_msg || payload?.message || payload?.error?.message || fallback);
}

export function makeHttpError(status, payload, secrets = []) {
  const code = Number(payload?.base_resp?.status_code ?? 0);
  const message = errorMessageFromPayload(payload, `MiniMax HTTP ${status}`);
  return new MiniMaxError(message, {
    status,
    code,
    kind: classifyStatus(status, code)
  });
}
