import { mkdir, readFile, rename, writeFile, chmod } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { safeFilename, withExtension } from "./validation.mjs";

let writeQueue = Promise.resolve();

export function stateDirectory(configDirectory) {
  if (process.env.MINIMAX_SPEECH_STATE_DIR) return process.env.MINIMAX_SPEECH_STATE_DIR;
  return path.join(configDirectory || path.join(homedir(), ".config", "magpie"), "minimax-speech");
}

export function outputDirectory() {
  if (process.env.MINIMAX_SPEECH_OUTPUT_DIR) return process.env.MINIMAX_SPEECH_OUTPUT_DIR;
  return path.join(homedir(), "Music", "Magpie MiniMax Speech");
}

export async function ensureDirectories(configDirectory) {
  const state = stateDirectory(configDirectory);
  const output = outputDirectory();
  await mkdir(state, { recursive: true, mode: 0o700 });
  await mkdir(output, { recursive: true, mode: 0o700 });
  return { state, output };
}

function tasksFile(configDirectory) {
  return path.join(stateDirectory(configDirectory), "tasks.json");
}

export async function readTasks(configDirectory) {
  try {
    const raw = await readFile(tasksFile(configDirectory), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed;
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw new Error("MiniMax Speech: local task store could not be read");
  }
}

async function writeTasks(configDirectory, tasks) {
  const { state } = await ensureDirectories(configDirectory);
  const target = path.join(state, "tasks.json");
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(tasks, null, 2), { mode: 0o600 });
  await chmod(temp, 0o600);
  await rename(temp, target);
}

export async function upsertTask(configDirectory, record) {
  const taskId = String(record.task_id || record.taskId || "");
  if (!taskId) throw new Error("task_id is required");
  const update = async () => {
    const tasks = await readTasks(configDirectory);
    tasks[taskId] = {
      ...(tasks[taskId] || {}),
      ...record,
      task_id: taskId,
      updated_at: new Date().toISOString()
    };
    await writeTasks(configDirectory, tasks);
    return tasks[taskId];
  };
  const pending = writeQueue.then(update, update);
  writeQueue = pending.catch(() => {});
  return pending;
}

export async function getTask(configDirectory, taskId) {
  const tasks = await readTasks(configDirectory);
  return tasks[String(taskId)] || null;
}

export async function listTasks(configDirectory, limit = 20) {
  const tasks = await readTasks(configDirectory);
  return Object.values(tasks)
    .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    .slice(0, Math.min(Math.max(Number(limit) || 20, 1), 100));
}

export async function writeAudioFile(configDirectory, {
  bytes,
  filename,
  format = "mp3"
}) {
  const { output } = await ensureDirectories(configDirectory);
  const name = withExtension(filename || `minimax-speech-${Date.now()}`, format);
  const target = path.join(output, safeFilename(name));
  const temp = `${target}.${process.pid}.part`;
  await writeFile(temp, bytes, { mode: 0o600 });
  await chmod(temp, 0o600);
  await rename(temp, target);
  return target;
}
