import { spawn, type ChildProcess } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { afterEach, describe, expect, it } from "vitest";

import { createTestHarness, type TestHarness } from "./helpers.js";

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Unable to allocate a free port."));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs = 15_000): Promise<void> {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { method: "GET" });
      if (response.status === 405) {
        return;
      }
    } catch {
      // Server is still starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`HTTP server at ${url} did not become ready within ${timeoutMs}ms.`);
}

function getTsxPath(): string {
  return path.resolve(import.meta.dirname, "../node_modules/.bin/tsx");
}

function strictProcessEnv(extra: Record<string, string>): Record<string, string> {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    ),
    ...extra,
  };
}

describe("server end-to-end", () => {
  let harness: TestHarness | undefined;
  let spawnedProcess: ChildProcess | undefined;
  let tempDir: string | undefined;

  afterEach(async () => {
    await harness?.cleanup();
    harness = undefined;

    if (spawnedProcess) {
      spawnedProcess.kill("SIGTERM");
      spawnedProcess = undefined;
    }

    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  it("supports generate, upload, edit, and asset reads through MCP transport", async () => {
    harness = await createTestHarness();

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "imagegen-test-client", version: "0.1.0" }, { capabilities: {} });

    await Promise.all([harness.server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toContain("imagegen_generate");
    expect(tools.tools.map((tool) => tool.name)).toContain("imagegen_finalize_upload");

    const generated = await client.callTool({
      name: "imagegen_generate",
      arguments: {
        prompt: "A sharp product shot of a matte camera body on polished metal",
        model: "gpt-image-1.5",
        aspect_ratio: "16:9",
        quality_profile: "high",
      },
    });
    const generatedAssetId = (generated.structuredContent as { assetId: string }).assetId;
    const generatedContent = generated.content as Array<{ type: string; data?: string; mimeType?: string }>;
    const generatedImageBlock = generatedContent.find(
      (item): item is { type: "image"; data: string; mimeType: string } => item.type === "image",
    );
    expect(generatedImageBlock).toBeDefined();
    expect(generatedImageBlock?.mimeType).toBe("image/png");
    expect(
      JSON.parse(Buffer.from(generatedImageBlock?.data ?? "", "base64").toString("utf8")) as {
        operation: string;
        provider: string;
      },
    ).toMatchObject({
      operation: "generate",
      provider: "openai",
    });

    const createdUpload = await client.callTool({
      name: "imagegen_create_upload",
      arguments: {
        mime_type: "image/png",
        filename: "source.png",
        total_bytes: 11,
      },
    });
    const uploadId = (createdUpload.structuredContent as { uploadId: string }).uploadId;

    await client.callTool({
      name: "imagegen_append_upload_chunk",
      arguments: {
        upload_id: uploadId,
        offset: 0,
        bytes: Buffer.from("hello world", "utf8").toString("base64"),
      },
    });

    const finalized = await client.callTool({
      name: "imagegen_finalize_upload",
      arguments: {
        upload_id: uploadId,
      },
    });
    const uploadedAssetId = (finalized.structuredContent as { assetId: string }).assetId;

    const edited = await client.callTool({
      name: "imagegen_edit",
      arguments: {
        prompt: "Keep the camera form, add a soft rim light and warmer reflections",
        base_asset_id: generatedAssetId,
        reference_asset_ids: [uploadedAssetId],
        model: "gemini-3.1-flash-image-preview",
        aspect_ratio: "4:3",
        quality_profile: "standard",
      },
    });
    const editedAssetId = (edited.structuredContent as { assetId: string }).assetId;
    const editedContent = edited.content as Array<{ type: string; data?: string; mimeType?: string }>;
    const editedImageBlock = editedContent.find(
      (item): item is { type: "image"; data: string; mimeType: string } => item.type === "image",
    );
    expect(editedImageBlock).toBeDefined();
    expect(
      JSON.parse(Buffer.from(editedImageBlock?.data ?? "", "base64").toString("utf8")) as {
        operation: string;
        referenceCount: number;
        provider: string;
      },
    ).toMatchObject({
      operation: "edit",
      referenceCount: 1,
      provider: "google",
    });

    const assets = await client.callTool({
      name: "imagegen_list_assets",
      arguments: { limit: 10, offset: 0 },
    });
    const listed = assets.structuredContent as { total: number; items: Array<{ assetId: string }> };
    expect(listed.total).toBe(3);
    expect(listed.items.map((asset) => asset.assetId)).toContain(generatedAssetId);
    expect(listed.items.map((asset) => asset.assetId)).toContain(uploadedAssetId);
    expect(listed.items.map((asset) => asset.assetId)).toContain(editedAssetId);

    const bytes = await client.callTool({
      name: "imagegen_read_asset_bytes",
      arguments: {
        asset_id: editedAssetId,
        offset: 0,
        byte_count: 4096,
      },
    });
    const read = bytes.structuredContent as { bytes: string; hasMore: boolean };
    const payload = JSON.parse(Buffer.from(read.bytes, "base64").toString("utf8")) as {
      operation: string;
      referenceCount: number;
      provider: string;
    };

    expect(payload).toMatchObject({
      operation: "edit",
      referenceCount: 1,
      provider: "google",
    });
    expect(read.hasMore).toBe(false);

    await client.close();
  });

  it("supports a real stdio server handshake and list-models call", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "imagegen-stdio-e2e-"));
    const transport = new StdioClientTransport({
      command: getTsxPath(),
      args: ["packages/server/src/main.ts", "--stdio"],
      cwd: path.resolve(import.meta.dirname, "../../.."),
      env: strictProcessEnv({
        OPENAI_API_KEY: "test-openai-key",
        IMAGEGEN_ENABLED_MODELS: "gpt-image-1.5",
        IMAGEGEN_DEFAULT_MODEL: "gpt-image-1.5",
        MCP_IMAGEGEN_DATA_DIR: tempDir,
      }),
      stderr: "pipe",
    });
    const client = new Client({ name: "imagegen-stdio-client", version: "0.1.0" }, { capabilities: {} });

    await client.connect(transport);

    const result = await client.callTool({
      name: "imagegen_list_models",
      arguments: {},
    });
    const models = result.structuredContent as { defaultModel: string; models: Array<{ id: string }> };

    expect(models.defaultModel).toBe("gpt-image-1.5");
    expect(models.models.map((model) => model.id)).toEqual(["gpt-image-1.5"]);

    await client.close();
  });

  it(
    "supports a real streamable HTTP server handshake and list-models call",
    async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "imagegen-http-e2e-"));
    const port = await getFreePort();
    const rootDir = path.resolve(import.meta.dirname, "../../..");

    spawnedProcess = spawn(
      getTsxPath(),
      ["packages/server/src/main.ts"],
      {
        cwd: rootDir,
        env: {
          ...process.env,
          OPENAI_API_KEY: "test-openai-key",
          IMAGEGEN_ENABLED_MODELS: "gpt-image-1.5",
          IMAGEGEN_DEFAULT_MODEL: "gpt-image-1.5",
          MCP_IMAGEGEN_DATA_DIR: tempDir,
          IMAGEGEN_HTTP_HOST: "127.0.0.1",
          IMAGEGEN_HTTP_PORT: String(port),
        },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );

    const serverUrl = `http://127.0.0.1:${port}/mcp`;
    await waitForHttpReady(serverUrl);

    const transport = new StreamableHTTPClientTransport(new URL(serverUrl));
    const client = new Client({ name: "imagegen-http-client", version: "0.1.0" }, { capabilities: {} });

    await client.connect(transport as unknown as Transport);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toContain("imagegen_list_models");

    const result = await client.callTool({
      name: "imagegen_list_models",
      arguments: {},
    });
    const models = result.structuredContent as { defaultModel: string; models: Array<{ id: string }> };

    expect(models.defaultModel).toBe("gpt-image-1.5");
    expect(models.models.map((model) => model.id)).toEqual(["gpt-image-1.5"]);

      await client.close();
    },
    20_000,
  );
});
