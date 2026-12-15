import { createTools } from "./tools.mjs";

export const MiniMaxSpeechToolsPlugin = async ({ directory } = {}) => ({
  tool: createTools({ configDirectory: directory })
});
