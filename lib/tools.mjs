import { readFile } from "node:fs/promises";
import path from "node:path";
import { MAX_SYNC_TEXT } from "./constants.mjs";
import { resolveAccount, safeAccountSummary } from "./credentials.mjs";
import { downloadAsync, queryAsync, submitAsync } from "./async-tts.mjs";
import { synthesizeSync } from "./sync-tts.mjs";
import { getVoices, filterVoices } from "./voices.mjs";
import { getTask, listTasks, upsertTask, writeAudioFile } from "./tasks.mjs";
import {
  requireText,
  safeFilename
} from "./validation.mjs";

const tool = (definition) => definition;

const accountArg = {
  type: "string",
  description: "Optional Magpie account id when more than one MiniMax Speech account is signed in"
};

const textProperties = {
  text: { type: "string", description: "Text to synthesize" },
  text_file: { type: "string", description: "Optional .txt file under the current project directory" },
  model: {
    type: "string",
    enum: ["speech-2.8-hd", "speech-2.8-turbo", "speech-2.6-hd", "speech-2.6-turbo", "speech-02-hd", "speech-02-turbo", "speech-01-hd", "speech-01-turbo"],
    default: "speech-2.8-turbo"
  },
  voice_id: { type: "string", description: "MiniMax voice_id; default female-shaonv" },
  speed: { type: "number", minimum: 0.5, maximum: 2, default: 1 },
  vol: { type: "number", minimum: 0, maximum: 10, default: 1 },
  pitch: { type: "integer", minimum: -12, maximum: 12, default: 0 },
  emotion: { type: "string", description: "Optional MiniMax emotion, e.g. happy or calm" },
  language_boost: { type: "string", description: "Optional MiniMax language boost, e.g. auto or Chinese" },
  format: { type: "string", enum: ["mp3", "wav", "flac", "pcm", "opus"], default: "mp3" },
  sample_rate: { type: "integer", minimum: 8000, maximum: 48000, default: 32000 },
  bitrate: { type: "integer", minimum: 32000, maximum: 256000, default: 128000 },
  channel: { type: "integer", enum: [1, 2], default: 1 },
  filename: { type: "string", description: "Optional output filename; path separators are removed" },
  account: accountArg
};

function schema(properties, required = []) {
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false
  };
}

function resolveInsideProject(directory, filename) {
  if (!filename) return null;
  const root = path.resolve(directory || process.cwd());
  const target = path.resolve(root, filename);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("text_file must stay inside the current project directory");
  }
  return target;
}

async function fileArgument(directory, filename) {
  const target = resolveInsideProject(directory, filename);
  if (!target) return null;
  const bytes = await readFile(target);
  return {
    bytes,
    filename: path.basename(target),
    mime: target.toLowerCase().endsWith(".zip") ? "application/zip" : "text/plain"
  };
}

function accountSummary(accountId, auth) {
  return safeAccountSummary(accountId, auth);
}

function taskSummary(task) {
  return {
    task_id: task.task_id,
    status: task.status,
    file_id: task.file_id,
    model: task.model,
    voice_id: task.voice_id,
    billing: task.billing,
    characters: task.characters,
    input_kind: task.input_kind,
    text_file_id: task.text_file_id,
    downloaded_path: task.downloaded_path,
    created_at: task.created_at,
    updated_at: task.updated_at
  };
}

export function createTools({ configDirectory }) {
  if (!configDirectory) throw new Error("MiniMax Speech tools require Magpie's config directory");

  const selectAuth = async (selector) => resolveAccount(configDirectory, selector);

  return {
    tts_sync: tool({
      description: "Generate a short MiniMax speech audio file (mp3/wav) and save it locally. Uses the Magpie account's credits or API key. For long text use tts_async_submit.",
      args: schema({
        text: { type: "string", description: `Text to synthesize, up to ${MAX_SYNC_TEXT} characters` },
        voice_id: textProperties.voice_id,
        model: textProperties.model,
        speed: textProperties.speed,
        vol: textProperties.vol,
        pitch: textProperties.pitch,
        emotion: textProperties.emotion,
        format: textProperties.format,
        filename: textProperties.filename,
        account: accountArg
      }, ["text"]),
      async execute(args, ctx) {
        const { accountId, auth } = await selectAuth(args.account);
        const text = requireText(args.text);
        const result = await synthesizeSync(args, { auth, signal: ctx?.abort });
        const target = await writeAudioFile(configDirectory, {
          bytes: result.bytes,
          filename: args.filename || `minimax-speech-${Date.now()}`,
          format: result.format
        });
        return {
          output: target,
          metadata: {
            account: accountId,
            billing: result.billing,
            model: result.model,
            voice_id: result.voice_id,
            format: result.format,
            bytes: result.bytes.length
          }
        };
      }
    }),

    tts_async_submit: tool({
      description: "Submit a long MiniMax text-to-speech task. Use tts_async_status to check it and tts_async_download when it succeeds. text and text_file are mutually exclusive.",
      args: schema({
        text: { type: "string", description: "Text to synthesize; up to 100,000 characters" },
        text_file: { type: "string", description: "Optional .txt file under the current project directory; can be longer than text" },
        model: textProperties.model,
        voice_id: textProperties.voice_id,
        speed: textProperties.speed,
        vol: textProperties.vol,
        pitch: textProperties.pitch,
        emotion: textProperties.emotion,
        language_boost: textProperties.language_boost,
        format: textProperties.format,
        sample_rate: textProperties.sample_rate,
        bitrate: textProperties.bitrate,
        channel: textProperties.channel,
        filename: textProperties.filename,
        account: accountArg
      }),
      async execute(args, ctx) {
        const { accountId, auth } = await selectAuth(args.account);
        if (args.text && args.text_file) throw new Error("Use either text or text_file, not both");
        const file = args.text_file ? await fileArgument(ctx?.directory, args.text_file) : null;
        if (!args.text && !file) throw new Error("text or text_file is required");
        const submitted = await submitAsync(args, { auth, signal: ctx?.abort, file });
        const task = await upsertTask(configDirectory, {
          ...submitted,
          account_id: accountId,
          filename: args.filename ? safeFilename(args.filename) : undefined,
          created_at: new Date().toISOString()
        });
        return {
          output: `submitted ${task.task_id}`,
          metadata: {
            ...taskSummary(task),
            account: accountSummary(accountId, auth)
          }
        };
      }
    }),

    tts_async_status: tool({
      description: "Query a MiniMax asynchronous text-to-speech task. Returns processing, success, failed, or expired.",
      args: schema({ task_id: { type: "string" }, account: accountArg }, ["task_id"]),
      async execute(args, ctx) {
        const { accountId, auth } = await selectAuth(args.account);
        const status = await queryAsync({ taskId: args.task_id, auth, signal: ctx?.abort });
        const task = await upsertTask(configDirectory, {
          task_id: args.task_id,
          status: status.status,
          file_id: status.file_id,
          billing: status.billing,
          account_id: accountId
        });
        return {
          output: `${status.task_id}: ${status.status}`,
          metadata: { ...taskSummary(task), account: accountSummary(accountId, auth) }
        };
      }
    }),

    tts_async_download: tool({
      description: "Download a completed MiniMax asynchronous speech task to the local output directory. You may pass task_id (recommended) or file_id.",
      args: schema({
        task_id: { type: "string" },
        file_id: { type: "string" },
        format: { type: "string", enum: ["mp3", "wav", "flac", "pcm", "opus"], description: "Optional output format when downloading by file_id" },
        filename: textProperties.filename,
        account: accountArg
      }),
      async execute(args, ctx) {
        const { accountId, auth } = await selectAuth(args.account);
        if (!args.task_id && !args.file_id) throw new Error("task_id or file_id is required");
        let task = args.task_id ? await getTask(configDirectory, args.task_id) : null;
        let fileId = args.file_id || task?.file_id;
        let status = task?.status;
        if (!fileId) {
          const queried = await queryAsync({ taskId: args.task_id, auth, signal: ctx?.abort });
          status = queried.status;
          fileId = queried.file_id;
          if (args.task_id) {
            task = await upsertTask(configDirectory, {
              task_id: args.task_id,
              status,
              file_id: fileId,
              account_id: accountId
            });
          }
        }
        if (!fileId) throw new Error("The task has not produced a file yet");
        if (status && status !== "success") {
          throw new Error(`The task is ${status}; check tts_async_status before downloading`);
        }
        const data = await downloadAsync({
          fileId,
          auth,
          signal: ctx?.abort,
          format: args.format || task?.format
        });
        const target = await writeAudioFile(configDirectory, {
          bytes: data.bytes,
          filename: args.filename || task?.filename || `minimax-${args.task_id || fileId}`,
          format: data.format
        });
        if (task) {
          task = await upsertTask(configDirectory, {
            task_id: task.task_id,
            status: "success",
            file_id: fileId,
            downloaded_path: target,
            format: data.format,
            account_id: accountId
          });
        }
        return {
          output: target,
          metadata: {
            task_id: task?.task_id || args.task_id,
            file_id: fileId,
            format: data.format,
            bytes: data.bytes.length,
            path: target,
            account: accountSummary(accountId, auth)
          }
        };
      }
    }),

    tts_voices: tool({
      description: "List MiniMax voices available to the signed-in account. Filter by voice type or text.",
      args: schema({
        type: { type: "string", enum: ["all", "system", "cloning", "generation"], default: "all" },
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        refresh: { type: "boolean", default: false },
        account: accountArg
      }),
      async execute(args, ctx) {
        const { accountId, auth } = await selectAuth(args.account);
        const result = await getVoices({ auth, voiceType: args.type || "all", signal: ctx?.abort, refresh: args.refresh });
        const filtered = filterVoices(result.voices, {
          type: args.type,
          query: args.query,
          limit: args.limit
        });
        return {
          output: `${filtered.returned}/${filtered.total} voices`,
          metadata: {
            ...filtered,
            billing: result.billing,
            account: accountSummary(accountId, auth)
          }
        };
      }
    }),

    tts_tasks: tool({
      description: "List recently submitted MiniMax asynchronous speech tasks stored on this computer.",
      args: schema({ limit: { type: "integer", minimum: 1, maximum: 100, default: 20 } }),
      async execute(args) {
        const tasks = await listTasks(configDirectory, args.limit || 20);
        return {
          output: `${tasks.length} task(s)`,
          metadata: { tasks: tasks.map(taskSummary) }
        };
      }
    })
  };
}
