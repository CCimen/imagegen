import { randomUUID } from "node:crypto";

import type { AssetRecord, GenerationKind, SourceType } from "@imagegen/contracts";

import { ImagegenError } from "../domain/errors.js";
import type { ProviderResult } from "../domain/types.js";
import type { AssetRepository, BlobStore, UploadSessionStore } from "../storage/types.js";

export class AssetService {
  public constructor(
    private readonly blobStore: BlobStore,
    private readonly assetRepository: AssetRepository,
    private readonly uploadSessions: UploadSessionStore,
  ) {}

  public async persistGeneratedAsset(input: {
    sourceType: SourceType;
    generationKind: GenerationKind;
    provider?: "openai" | "google";
    model?: string;
    promptPreview?: string;
    parentAssetIds?: string[];
    providerResult: ProviderResult;
    resolvedSettings?: AssetRecord["resolvedSettings"];
  }): Promise<AssetRecord> {
    const blob = await this.blobStore.write(input.providerResult.image.bytes, input.providerResult.image.mimeType);
    const asset: AssetRecord = {
      schemaVersion: 1,
      assetId: randomUUID(),
      contentHash: blob.contentHash,
      sourceType: input.sourceType,
      generationKind: input.generationKind,
      mimeType: input.providerResult.image.mimeType,
      byteSize: blob.byteSize,
      parentAssetIds: input.parentAssetIds ?? [],
      createdAt: new Date().toISOString(),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(typeof input.providerResult.width === "number" ? { width: input.providerResult.width } : {}),
      ...(typeof input.providerResult.height === "number" ? { height: input.providerResult.height } : {}),
      ...(input.promptPreview ? { promptPreview: input.promptPreview } : {}),
      ...(input.resolvedSettings ? { resolvedSettings: input.resolvedSettings } : {}),
    };
    await this.assetRepository.saveAsset(asset);
    return asset;
  }

  public async getAsset(assetId: string): Promise<AssetRecord> {
    const asset = await this.assetRepository.getAsset(assetId);
    if (!asset) {
      throw new ImagegenError("asset_not_found", `Asset '${assetId}' was not found.`);
    }
    return asset;
  }

  public async listAssets(limit: number, offset: number) {
    return this.assetRepository.listAssets(limit, offset);
  }

  public async readAssetChunk(asset: AssetRecord, offset: number, byteCount: number) {
    return this.blobStore.readChunk(asset.contentHash, offset, byteCount);
  }

  public async createUpload(mimeType: string, totalBytes: number) {
    return this.uploadSessions.createUpload(mimeType, totalBytes);
  }

  public async appendUploadChunk(uploadId: string, offset: number, bytesBase64: string) {
    const chunk = Buffer.from(bytesBase64, "base64");
    return this.uploadSessions.appendChunk(uploadId, offset, chunk);
  }

  public async finalizeUpload(uploadId: string): Promise<AssetRecord> {
    const session = await this.uploadSessions.finalizeUpload(uploadId);
    const bytes = await import("node:fs/promises").then((fs) => fs.readFile(session.tempPath));
    if (bytes.byteLength !== session.totalBytes) {
      throw new ImagegenError("invalid_input", "Uploaded file size does not match the declared total.");
    }
    const blob = await this.blobStore.write(bytes, session.mimeType);
    const asset: AssetRecord = {
      schemaVersion: 1,
      assetId: randomUUID(),
      contentHash: blob.contentHash,
      sourceType: "uploaded",
      generationKind: "upload",
      mimeType: session.mimeType,
      byteSize: blob.byteSize,
      parentAssetIds: [],
      createdAt: new Date().toISOString(),
    };
    await this.assetRepository.saveAsset(asset);
    await this.uploadSessions.deleteUpload(uploadId);
    return asset;
  }
}
