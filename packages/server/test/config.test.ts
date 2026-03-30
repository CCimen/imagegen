import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ImagegenError } from "../src/domain/errors.js";
import { loadConfig } from "../src/infra/config.js";

describe("loadConfig", () => {
  it("uses stable defaults and resolves the home-relative data dir", () => {
    const config = loadConfig({
      OPENAI_API_KEY: "openai-test",
      GOOGLE_API_KEY: "google-test",
    });

    expect(config.enabledModels).toEqual(["gpt-image-1.5", "gemini-3.1-flash-image-preview"]);
    expect(config.defaultModel).toBe("gpt-image-1.5");
    expect(config.dataDir).toBe(path.join(os.homedir(), ".mcp-imagegen"));
    expect(config.httpHost).toBe("127.0.0.1");
    expect(config.httpPort).toBe(3001);
  });

  it("fails fast when required provider credentials are missing", () => {
    expect(() =>
      loadConfig({
        IMAGEGEN_ENABLED_MODELS: "gemini-3.1-flash-image-preview",
      }),
    ).toThrowError(ImagegenError);

    expect(() =>
      loadConfig({
        IMAGEGEN_ENABLED_MODELS: "gpt-image-1.5",
      }),
    ).toThrowError(/OPENAI_API_KEY/);
  });

  it("rejects unknown or disabled default models", () => {
    expect(() =>
      loadConfig({
        OPENAI_API_KEY: "openai-test",
        IMAGEGEN_ENABLED_MODELS: "gpt-image-1.5",
        IMAGEGEN_DEFAULT_MODEL: "gemini-3.1-flash-image-preview",
      }),
    ).toThrowError(/default model/);

    expect(() =>
      loadConfig({
        OPENAI_API_KEY: "openai-test",
        IMAGEGEN_ENABLED_MODELS: "not-a-model",
      }),
    ).toThrowError(/capability registry/);
  });
});
