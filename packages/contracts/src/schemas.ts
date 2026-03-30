import { z } from "zod";

import { modelIdSchema, publicAspectRatios, publicQualityProfiles } from "./models.js";

export const publicAspectRatioSchema = z.enum(publicAspectRatios).describe("Desired output aspect ratio. Use common safe ratios only.");
export const publicQualityProfileSchema = z.enum(publicQualityProfiles).describe("Desired output quality profile balancing speed and fidelity.");
export const providerNameSchema = z.enum(["openai", "google"]);
export const generationKindSchema = z.enum(["generate", "edit", "upload"]);

export const generateImageInputSchema = z.object({
  prompt: z.string().min(1).max(10_000).describe("Detailed image generation prompt."),
  model: modelIdSchema.optional().describe("Optional model id. Omit to use the configured default model."),
  aspect_ratio: publicAspectRatioSchema.optional(),
  quality_profile: publicQualityProfileSchema.optional(),
});

export const editImageInputSchema = z.object({
  prompt: z.string().min(1).max(10_000).describe("Detailed edit instruction for the base image."),
  base_asset_id: z.string().min(1).describe("The existing asset id to edit."),
  reference_asset_ids: z.array(z.string().min(1)).max(2).optional().describe("Optional additional reference image asset ids."),
  model: modelIdSchema.optional().describe("Optional model id. Omit to use the configured default model."),
  aspect_ratio: publicAspectRatioSchema.optional(),
  quality_profile: publicQualityProfileSchema.optional(),
});

export const listModelsInputSchema = z.object({}).strict();

export const listAssetsInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20).describe("Maximum number of assets to return."),
  offset: z.number().int().min(0).default(0).describe("Offset for paginating asset history."),
});

export const readAssetBytesInputSchema = z.object({
  asset_id: z.string().min(1).describe("Asset id to read."),
  offset: z.number().int().min(0).default(0).describe("Byte offset from the start of the asset."),
  byte_count: z.number().int().min(1).max(524288).default(524288).describe("Maximum byte count to return."),
});

export const createUploadInputSchema = z.object({
  mime_type: z.enum(["image/png", "image/jpeg", "image/webp"]).describe("Mime type for the uploaded image."),
  filename: z.string().min(1).max(255).optional().describe("Optional original filename. Used only as metadata."),
  total_bytes: z.number().int().min(1).max(20 * 1024 * 1024).describe("Total number of bytes expected for the upload."),
});

export const appendUploadChunkInputSchema = z.object({
  upload_id: z.string().min(1).describe("Upload session id."),
  offset: z.number().int().min(0).describe("Expected next byte offset."),
  bytes: z.string().min(1).describe("Base64-encoded chunk payload."),
});

export const finalizeUploadInputSchema = z.object({
  upload_id: z.string().min(1).describe("Upload session id to finalize."),
});

export const publicModelCapabilitySchema = z.object({
  id: z.string(),
  label: z.string(),
  provider: providerNameSchema,
  supportsGeneration: z.boolean(),
  supportsEditing: z.boolean(),
  publicAspectRatios: z.array(publicAspectRatioSchema),
  publicQualityProfiles: z.array(publicQualityProfileSchema),
  notes: z.array(z.string()),
});

export const assetListItemSchema = z.object({
  schemaVersion: z.literal(1),
  assetId: z.string(),
  contentHash: z.string(),
  sourceType: z.enum(["generated", "uploaded"]),
  generationKind: generationKindSchema,
  provider: providerNameSchema.optional(),
  model: z.string().optional(),
  mimeType: z.string(),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  promptPreview: z.string().optional(),
  parentAssetIds: z.array(z.string()),
  createdAt: z.string(),
  resolvedSettings: z
    .object({
      model: z.string(),
      provider: providerNameSchema,
      aspectRatio: z.string().optional(),
      qualityProfile: z.string().optional(),
      providerImageSize: z.string().optional(),
      warnings: z.array(z.string()),
    })
    .optional(),
});

export const toolResultSchema = z.object({
  assetId: z.string(),
  provider: providerNameSchema,
  model: z.string(),
  generationKind: generationKindSchema,
  effectiveSettings: z.object({
    aspectRatio: z.string().optional(),
    qualityProfile: z.string().optional(),
    providerImageSize: z.string().optional(),
  }),
  warnings: z.array(z.string()),
  durationMs: z.number().int().nonnegative(),
  createdAt: z.string(),
  parentAssetIds: z.array(z.string()).default([]),
});

export const listModelsOutputSchema = z.object({
  defaultModel: z.string(),
  models: z.array(publicModelCapabilitySchema),
});

export const listAssetsOutputSchema = z.object({
  total: z.number().int().nonnegative(),
  items: z.array(assetListItemSchema),
});

export const readAssetBytesOutputSchema = z.object({
  assetId: z.string(),
  mimeType: z.string(),
  bytes: z.string(),
  offset: z.number().int().nonnegative(),
  byteCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});

export const uploadSessionOutputSchema = z.object({
  uploadId: z.string(),
  mimeType: z.string(),
  totalBytes: z.number().int().positive(),
  receivedBytes: z.number().int().nonnegative(),
  expiresAt: z.string(),
});

export type GenerateImageInput = z.infer<typeof generateImageInputSchema>;
export type EditImageInput = z.infer<typeof editImageInputSchema>;
export type ListAssetsInput = z.infer<typeof listAssetsInputSchema>;
export type ReadAssetBytesInput = z.infer<typeof readAssetBytesInputSchema>;
export type CreateUploadInput = z.infer<typeof createUploadInputSchema>;
export type AppendUploadChunkInput = z.infer<typeof appendUploadChunkInputSchema>;
export type FinalizeUploadInput = z.infer<typeof finalizeUploadInputSchema>;
export type ToolResult = z.infer<typeof toolResultSchema>;
