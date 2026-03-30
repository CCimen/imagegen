import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  type AssetRecord,
  appendUploadChunkInputSchema,
  type AppendUploadChunkInput,
  createUploadInputSchema,
  type CreateUploadInput,
  editImageInputSchema,
  type EditImageInput,
  finalizeUploadInputSchema,
  type FinalizeUploadInput,
  generateImageInputSchema,
  type GenerateImageInput,
  listAssetsInputSchema,
  listAssetsOutputSchema,
  listModelsInputSchema,
  listModelsOutputSchema,
  readAssetBytesInputSchema,
  type ReadAssetBytesInput,
  readAssetBytesOutputSchema,
  toolResultSchema,
  uploadSessionOutputSchema,
  type ImagegenErrorShape,
  projectPublicCapability,
} from "@imagegen/contracts";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ImageContent, TextContent } from "@modelcontextprotocol/sdk/types.js";

import { ensureImagegenError } from "../domain/errors.js";
import type { AppConfig } from "../infra/config.js";
import type { Logger } from "../infra/logger.js";
import type { AssetService, EditingService, GenerationService, ModelSelectionService } from "../services/index.js";
import { studioResourceUri, toolDescriptions } from "./contracts.js";

export interface ImagegenMcpContext {
  config: AppConfig;
  logger: Logger;
  modelSelection: ModelSelectionService;
  assetService: AssetService;
  generationService: GenerationService;
  editingService: EditingService;
}

const supportedInlineImageMimeTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxInlineImageBytes = 10 * 1024 * 1024;

export function createImagegenServer(context: ImagegenMcpContext): McpServer {
  const server = new McpServer(
    {
      name: "imagegen",
      version: "0.1.0",
    },
    {
      capabilities: {
        logging: {},
      },
    },
  );

  registerAppResource(
    server,
    "imagegen-studio",
    studioResourceUri,
    {
      description: "Interactive image generation studio.",
    },
    async () => {
      context.logger.info("MCP app resource requested", {
        resourceUri: studioResourceUri,
      });
      return {
        contents: [
          {
            uri: studioResourceUri,
            mimeType: RESOURCE_MIME_TYPE,
            text: await readStudioHtml(),
          },
        ],
      };
    },
  );

  registerAppTool(
    server,
    "imagegen_generate",
    {
      title: "Generate Image",
      description: toolDescriptions.generate,
      inputSchema: generateImageInputSchema.shape,
      outputSchema: toolResultSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
        },
      },
    },
    async (input: GenerateImageInput, extra: { signal?: AbortSignal }) => {
      try {
        const operation = await context.generationService.generate(
          {
            prompt: input.prompt,
            ...(input.model ? { model: input.model } : {}),
            ...(input.aspect_ratio ? { aspect_ratio: input.aspect_ratio } : {}),
            ...(input.quality_profile ? { quality_profile: input.quality_profile } : {}),
          },
          extra.signal,
        );
        const result = toToolResult(operation.asset, operation.durationMs, operation.warnings);
        const content = buildImageToolContent("generated", result, operation.image);
        context.logger.info("Generated image tool completed", {
          toolName: "imagegen_generate",
          assetId: result.assetId,
          model: result.model,
          provider: result.provider,
          mimeType: operation.image.mimeType,
          imageBytes: operation.image.bytes.byteLength,
          contentTypes: content.map((item) => item.type),
        });
        return {
          content,
          structuredContent: result,
        };
      } catch (error) {
        return toolErrorResponse(context, "imagegen_generate", error);
      }
    },
  );

  registerAppTool(
    server,
    "imagegen_edit",
    {
      title: "Edit Image",
      description: toolDescriptions.edit,
      inputSchema: editImageInputSchema.shape,
      outputSchema: toolResultSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
        },
      },
    },
    async (input: EditImageInput, extra: { signal?: AbortSignal }) => {
      try {
        const operation = await context.editingService.edit(
          {
            prompt: input.prompt,
            base_asset_id: input.base_asset_id,
            ...(input.model ? { model: input.model } : {}),
            ...(input.aspect_ratio ? { aspect_ratio: input.aspect_ratio } : {}),
            ...(input.quality_profile ? { quality_profile: input.quality_profile } : {}),
            ...(input.reference_asset_ids ? { reference_asset_ids: input.reference_asset_ids } : {}),
          },
          extra.signal,
        );
        const result = toToolResult(operation.asset, operation.durationMs, operation.warnings);
        const content = buildImageToolContent("edited", result, operation.image);
        context.logger.info("Edit image tool completed", {
          toolName: "imagegen_edit",
          assetId: result.assetId,
          model: result.model,
          provider: result.provider,
          mimeType: operation.image.mimeType,
          imageBytes: operation.image.bytes.byteLength,
          contentTypes: content.map((item) => item.type),
        });
        return {
          content,
          structuredContent: result,
        };
      } catch (error) {
        return toolErrorResponse(context, "imagegen_edit", error);
      }
    },
  );

  server.registerTool(
    "imagegen_list_models",
    {
      title: "List Image Models",
      description: toolDescriptions.listModels,
      inputSchema: listModelsInputSchema.shape,
      outputSchema: listModelsOutputSchema.shape,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const models = context.config.enabledModels
        .map((modelId) => context.modelSelection.describeModel(modelId))
        .filter((value): value is NonNullable<typeof value> => Boolean(value))
        .map(projectPublicCapability);
      const result = {
        defaultModel: context.config.defaultModel,
        models,
      };
      return {
        content: [{ type: "text", text: `Enabled models: ${models.map((model) => model.id).join(", ")}` }],
        structuredContent: result,
      };
    },
  );

  registerAppTool(
    server,
    "imagegen_list_assets",
    {
      title: "List Assets",
      description: toolDescriptions.listAssets,
      inputSchema: listAssetsInputSchema.shape,
      outputSchema: listAssetsOutputSchema.shape,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
          visibility: ["app"],
        },
      },
    },
    async (input: { limit: number; offset: number }) => {
      const assets = await context.assetService.listAssets(input.limit, input.offset);
      return {
        content: [{ type: "text", text: `Loaded ${assets.items.length} assets.` }],
        structuredContent: assets,
      };
    },
  );

  registerAppTool(
    server,
    "imagegen_read_asset_bytes",
    {
      title: "Read Asset Bytes",
      description: toolDescriptions.readAssetBytes,
      inputSchema: readAssetBytesInputSchema.shape,
      outputSchema: readAssetBytesOutputSchema.shape,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
          visibility: ["app"],
        },
      },
    },
    async (input: ReadAssetBytesInput) => {
      const asset = await context.assetService.getAsset(input.asset_id);
      const chunk = await context.assetService.readAssetChunk(asset, input.offset, input.byte_count);
      const result = {
        assetId: asset.assetId,
        mimeType: asset.mimeType,
        ...chunk,
      };
      return {
        content: [{ type: "text", text: `Read ${chunk.byteCount} bytes from asset ${asset.assetId}.` }],
        structuredContent: result,
      };
    },
  );

  registerAppTool(
    server,
    "imagegen_create_upload",
    {
      title: "Create Upload",
      description: toolDescriptions.createUpload,
      inputSchema: createUploadInputSchema.shape,
      outputSchema: uploadSessionOutputSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
          visibility: ["app"],
        },
      },
    },
    async (input: CreateUploadInput) => {
      const session = await context.assetService.createUpload(input.mime_type, input.total_bytes);
      const result = toUploadSessionResult(session);
      return {
        content: [{ type: "text", text: `Created upload session ${result.uploadId}.` }],
        structuredContent: result,
      };
    },
  );

  registerAppTool(
    server,
    "imagegen_append_upload_chunk",
    {
      title: "Append Upload Chunk",
      description: toolDescriptions.appendUploadChunk,
      inputSchema: appendUploadChunkInputSchema.shape,
      outputSchema: uploadSessionOutputSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
          visibility: ["app"],
        },
      },
    },
    async (input: AppendUploadChunkInput) => {
      const session = await context.assetService.appendUploadChunk(input.upload_id, input.offset, input.bytes);
      const result = toUploadSessionResult(session);
      return {
        content: [{ type: "text", text: `Upload ${result.uploadId}: ${result.receivedBytes}/${result.totalBytes} bytes.` }],
        structuredContent: result,
      };
    },
  );

  registerAppTool(
    server,
    "imagegen_finalize_upload",
    {
      title: "Finalize Upload",
      description: toolDescriptions.finalizeUpload,
      inputSchema: finalizeUploadInputSchema.shape,
      outputSchema: toolResultSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: studioResourceUri,
          visibility: ["app"],
        },
      },
    },
    async (input: FinalizeUploadInput) => {
      const asset = await context.assetService.finalizeUpload(input.upload_id);
      const result = toToolResult(asset, 0, []);
      return {
        content: [{ type: "text", text: `Upload finalized as asset ${asset.assetId}.` }],
        structuredContent: result,
      };
    },
  );

  return server;
}

async function readStudioHtml(): Promise<string> {
  const builtPath = path.resolve(import.meta.dirname, "../../../app/dist/mcp-app.html");
  try {
    return await readFile(builtPath, "utf8");
  } catch {
    return `<!doctype html><html lang="en"><body style="font-family: system-ui; padding: 24px"><h1>imagegen app bundle missing</h1><p>Run <code>pnpm --filter @imagegen/app build</code> before starting the server.</p></body></html>`;
  }
}

function toToolResult(asset: AssetRecord, durationMs: number, warnings: string[]) {
  return {
    assetId: asset.assetId,
    provider: asset.resolvedSettings?.provider ?? asset.provider ?? "openai",
    model: asset.resolvedSettings?.model ?? asset.model ?? "unknown",
    generationKind: asset.generationKind,
    effectiveSettings: {
      aspectRatio: asset.resolvedSettings?.aspectRatio,
      qualityProfile: asset.resolvedSettings?.qualityProfile,
      providerImageSize: asset.resolvedSettings?.providerImageSize,
    },
    warnings,
    durationMs,
    createdAt: asset.createdAt,
    parentAssetIds: asset.parentAssetIds,
  };
}

function toUploadSessionResult(session: {
  uploadId: string;
  mimeType: string;
  totalBytes: number;
  receivedBytes: number;
  expiresAt: string;
}) {
  return {
    uploadId: session.uploadId,
    mimeType: session.mimeType,
    totalBytes: session.totalBytes,
    receivedBytes: session.receivedBytes,
    expiresAt: session.expiresAt,
  };
}

function buildImageToolContent(
  action: "generated" | "edited",
  result: ReturnType<typeof toToolResult>,
  image: { mimeType: string; bytes: Buffer },
): Array<TextContent | ImageContent> {
  const baseMessage = formatToolMessage(action, result);

  if (!supportedInlineImageMimeTypes.has(image.mimeType)) {
    return [
      {
        type: "text",
        text: `${baseMessage} Inline preview omitted because the MIME type '${image.mimeType}' is not supported.`,
      },
    ];
  }

  if (image.bytes.byteLength > maxInlineImageBytes) {
    return [
      {
        type: "text",
        text: `${baseMessage} Inline preview omitted because the image payload exceeds ${Math.round(maxInlineImageBytes / (1024 * 1024))} MB.`,
      },
    ];
  }

  return [
    {
      type: "image",
      data: image.bytes.toString("base64"),
      mimeType: image.mimeType,
    },
    {
      type: "text",
      text: baseMessage,
    },
  ];
}

function formatToolMessage(action: "generated" | "edited", result: ReturnType<typeof toToolResult>): string {
  const warnings = result.warnings.length > 0 ? ` Warnings: ${result.warnings.join("; ")}` : "";
  return `Image ${action} with ${result.model}. Asset id: ${result.assetId}.${warnings}`;
}

function toolErrorResponse(context: ImagegenMcpContext, toolName: string, error: unknown) {
  const normalized = ensureImagegenError(error);
  const structured: ImagegenErrorShape = {
    code: normalized.code,
    message: normalized.message,
    retryable: normalized.retryable,
    ...(normalized.details ? { details: normalized.details } : {}),
  };
  context.logger.error("Tool execution failed", { toolName, ...structured });
  return {
    isError: true,
    content: [{ type: "text" as const, text: `${structured.code}: ${structured.message}` }],
    structuredContent: { error: structured },
  };
}
