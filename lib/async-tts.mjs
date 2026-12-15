import { ENDPOINTS, MAX_ASYNC_TEXT, MAX_UPLOAD_BYTES } from "./constants.mjs";
import {
  minimaxBinary,
  minimaxJson,
  uploadTextFile,
  withCredentialFallback
} from "./api.mjs";
import {
  asyncAudioSetting,
  countCharacters,
  normalizeFormat,
  normalizeModel,
  requireText,
  voiceSetting
} from "./validation.mjs";

function statusOf(payload) {
  const raw = String(payload?.status || "").toLowerCase();
  if (raw === "success" || raw === "succeeded" || raw === "completed") return "success";
  if (raw === "failed" || raw === "error") return "failed";
  if (raw === "expired") return "expired";
  return "processing";
}

function createBody(input, text, fileId) {
  const body = {
    model: normalizeModel(input.model),
    voice_setting: voiceSetting(input),
    audio_setting: asyncAudioSetting(input)
  };
  if (text) body.text = text;
  if (fileId) body.text_file_id = fileId;
  if (input.language_boost) body.language_boost = String(input.language_boost);
  if (input.pronunciation_dict && typeof input.pronunciation_dict === "object") {
    body.pronunciation_dict = input.pronunciation_dict;
  }
  if (input.voice_modify && typeof input.voice_modify === "object") {
    body.voice_modify = input.voice_modify;
  }
  if (input.aigc_watermark !== undefined) body.aigc_watermark = Boolean(input.aigc_watermark);
  return body;
}

export async function submitAsync(input, {
  auth,
  signal,
  file = null
} = {}) {
  const hasFile = Boolean(file);
  const text = hasFile ? "" : requireText(input.text, { max: MAX_ASYNC_TEXT });
  if (hasFile) {
    if (!file.bytes?.length) throw new Error("text_file is empty");
    if (file.bytes.length > MAX_UPLOAD_BYTES) throw new Error("text_file is larger than 100 MB");
  }

  const result = await withCredentialFallback(auth, async (key, credential) => {
    let fileId;
    if (hasFile) {
      const upload = await uploadTextFile({
        key,
        bytes: file.bytes,
        filename: file.filename,
        mime: file.mime,
        signal
      });
      fileId = upload?.file?.file_id;
      if (!fileId) throw new Error("MiniMax upload returned no file_id");
    }
    const payload = await minimaxJson(ENDPOINTS.asyncCreate, {
      method: "POST",
      key,
      signal,
      body: createBody(input, text, fileId)
    });
    return { payload, credential, fileId };
  }, { signal });

  const taskId = result.payload?.task_id;
  if (!taskId) throw new Error("MiniMax did not return a task_id");
  return {
    task_id: String(taskId),
    file_id: result.payload?.file_id ? String(result.payload.file_id) : undefined,
    usage_characters: result.payload?.usage_characters,
    status: "processing",
    model: normalizeModel(input.model),
    voice_id: voiceSetting(input).voice_id,
    format: normalizeFormat(input.format || input.response_format),
    billing: result.credential.role,
    input_kind: hasFile ? "file" : "text",
    text_file_id: result.fileId ? String(result.fileId) : undefined,
    characters: hasFile ? undefined : countCharacters(text),
    filename: input.filename ? String(input.filename) : undefined
  };
}

export async function queryAsync({ taskId, auth, signal }) {
  if (!taskId) throw new Error("task_id is required");
  const result = await withCredentialFallback(auth, async (key, credential) => {
    const payload = await minimaxJson(ENDPOINTS.asyncQuery, {
      method: "GET",
      key,
      query: { task_id: String(taskId) },
      signal
    });
    return { payload, credential };
  }, { signal });
  return {
    task_id: String(result.payload?.task_id || taskId),
    status: statusOf(result.payload),
    file_id: result.payload?.file_id ? String(result.payload.file_id) : undefined,
    billing: result.credential.role,
    raw_status: result.payload?.status
  };
}

function extensionFor(contentType, format) {
  if (format) return normalizeFormat(format);
  const type = String(contentType || "").toLowerCase();
  if (type.includes("mpeg")) return "mp3";
  if (type.includes("wav")) return "wav";
  if (type.includes("flac")) return "flac";
  if (type.includes("opus")) return "opus";
  return "mp3";
}

export async function downloadAsync({
  fileId,
  auth,
  signal,
  format = "mp3"
}) {
  if (!fileId) throw new Error("file_id is required; query the task until it succeeds");
  const result = await withCredentialFallback(auth, async (key, credential) => {
    const binary = await minimaxBinary(ENDPOINTS.fileContent, {
      key,
      query: { file_id: String(fileId) },
      signal
    });
    return { binary, credential };
  }, { signal });
  return {
    bytes: result.binary.bytes,
    contentType: result.binary.contentType,
    format: extensionFor(result.binary.contentType, format),
    billing: result.credential.role
  };
}
