import os from "node:os";
import path from "node:path";

import { getModelCapability } from "@imagegen/contracts";
import { z } from "zod";

import { ImagegenError } from "../domain/errors.js";

const envSchema = z.object({
  OPENAI_API_KEY: z.string().trim().optional(),
  GOOGLE_API_KEY: z.string().trim().optional(),
  MCP_IMAGEGEN_DATA_DIR: z.string().trim().optional(),
  IMAGEGEN_ENABLED_MODELS: z.string().trim().optional(),
  IMAGEGEN_DEFAULT_MODEL: z.string().trim().optional(),
  IMAGEGEN_CONCURRENCY_LIMIT: z.string().trim().optional(),
  IMAGEGEN_HTTP_HOST: z.string().trim().optional(),
  IMAGEGEN_HTTP_PORT: z.string().trim().optional(),
});

export interface AppConfig {
  dataDir: string;
  enabledModels: string[];
  defaultModel: string;
  concurrencyLimit: number;
  httpHost: string;
  httpPort: number;
  openAiApiKey?: string;
  googleApiKey?: string;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const env = envSchema.parse(source);
  const dataDir = env.MCP_IMAGEGEN_DATA_DIR || path.join(os.homedir(), ".mcp-imagegen");
  const enabledModels = (env.IMAGEGEN_ENABLED_MODELS || "gpt-image-1.5,gemini-3.1-flash-image-preview")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (enabledModels.length === 0) {
    throw new ImagegenError("invalid_input", "At least one enabled model must be configured.");
  }

  for (const modelId of enabledModels) {
    if (!getModelCapability(modelId)) {
      throw new ImagegenError("invalid_input", `Enabled model '${modelId}' is not present in the capability registry.`);
    }
  }

  const defaultModel = env.IMAGEGEN_DEFAULT_MODEL || enabledModels[0];
  if (!defaultModel || !enabledModels.includes(defaultModel)) {
    throw new ImagegenError("invalid_input", "The default model must be one of the enabled models.");
  }

  const needsOpenAI = enabledModels.some((modelId) => getModelCapability(modelId)?.provider === "openai");
  const needsGoogle = enabledModels.some((modelId) => getModelCapability(modelId)?.provider === "google");

  if (needsOpenAI && !env.OPENAI_API_KEY) {
    throw new ImagegenError("auth", "OPENAI_API_KEY is required when OpenAI models are enabled.");
  }

  if (needsGoogle && !env.GOOGLE_API_KEY) {
    throw new ImagegenError("auth", "GOOGLE_API_KEY is required when Google models are enabled.");
  }

  return {
    dataDir,
    enabledModels,
    defaultModel,
    concurrencyLimit: Number(env.IMAGEGEN_CONCURRENCY_LIMIT || 2),
    httpHost: env.IMAGEGEN_HTTP_HOST || "127.0.0.1",
    httpPort: Number(env.IMAGEGEN_HTTP_PORT || 3001),
    ...(env.OPENAI_API_KEY ? { openAiApiKey: env.OPENAI_API_KEY } : {}),
    ...(env.GOOGLE_API_KEY ? { googleApiKey: env.GOOGLE_API_KEY } : {}),
  };
}
