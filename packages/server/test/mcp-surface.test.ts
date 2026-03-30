import { afterEach, describe, expect, it } from "vitest";

import { studioResourceUri, toolDescriptions } from "../src/mcp/contracts.js";
import { createTestHarness, type TestHarness } from "./helpers.js";

describe("mcp surface", () => {
  let harness: TestHarness | undefined;

  afterEach(async () => {
    await harness?.cleanup();
    harness = undefined;
  });

  it("registers the model-visible and app-only tools with the expected metadata", async () => {
    harness = await createTestHarness();
    const registeredTools = (harness.server as unknown as {
      _registeredTools: Record<string, { description?: string; _meta?: Record<string, unknown> }>;
    })._registeredTools;

    expect(Object.keys(registeredTools).sort()).toEqual([
      "imagegen_append_upload_chunk",
      "imagegen_create_upload",
      "imagegen_edit",
      "imagegen_finalize_upload",
      "imagegen_generate",
      "imagegen_list_assets",
      "imagegen_list_models",
      "imagegen_read_asset_bytes",
    ]);

    const generateTool = registeredTools.imagegen_generate;
    const editTool = registeredTools.imagegen_edit;
    const listModelsTool = registeredTools.imagegen_list_models;
    const listAssetsTool = registeredTools.imagegen_list_assets;
    const readAssetBytesTool = registeredTools.imagegen_read_asset_bytes;

    expect(generateTool).toBeDefined();
    expect(editTool).toBeDefined();
    expect(listModelsTool).toBeDefined();
    expect(listAssetsTool).toBeDefined();
    expect(readAssetBytesTool).toBeDefined();

    expect(generateTool?.description).toBe(toolDescriptions.generate);
    expect(editTool?.description).toBe(toolDescriptions.edit);
    expect(listModelsTool?.description).toBe(toolDescriptions.listModels);

    expect(listAssetsTool?._meta).toMatchObject({
      ui: {
        resourceUri: studioResourceUri,
        visibility: ["app"],
      },
    });
    expect(readAssetBytesTool?._meta).toMatchObject({
      ui: {
        resourceUri: studioResourceUri,
        visibility: ["app"],
      },
    });
  });

  it("locks the public tool descriptions as a golden snapshot", () => {
    expect(toolDescriptions).toMatchInlineSnapshot(`
      {
        "appendUploadChunk": "Append a base64-encoded byte chunk to an existing upload session. App-only tool; hidden from the model-visible surface.",
        "createUpload": "Create a streaming upload session for a new source image. App-only tool; hidden from the model-visible surface.",
        "edit": "Edit an existing image asset using a prompt and an optional set of up to two reference assets. Returns a new immutable asset id.",
        "finalizeUpload": "Finalize an upload session into a durable immutable asset. App-only tool; hidden from the model-visible surface.",
        "generate": "Generate a new image from a detailed prompt. Returns the created asset id and effective settings.",
        "listAssets": "List recent image assets for the studio app. App-only tool; hidden from the model-visible surface.",
        "listModels": "List enabled image models and their public capabilities.",
        "readAssetBytes": "Read a byte range from an existing asset as base64. App-only tool; hidden from the model-visible surface.",
      }
    `);
  });
});
