export type ProviderName = "openai" | "google";
export type SourceType = "generated" | "uploaded";
export type GenerationKind = "generate" | "edit" | "upload";

export interface ResolvedSettingsSnapshot {
  model: string;
  provider: ProviderName;
  aspectRatio?: string;
  qualityProfile?: string;
  providerImageSize?: string;
  warnings: string[];
}

export interface AssetRecord {
  schemaVersion: 1;
  assetId: string;
  contentHash: string;
  sourceType: SourceType;
  generationKind: GenerationKind;
  provider?: ProviderName;
  model?: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  promptPreview?: string;
  parentAssetIds: string[];
  createdAt: string;
  resolvedSettings?: ResolvedSettingsSnapshot;
}

export interface BlobRecord {
  contentHash: string;
  mimeType: string;
  byteSize: number;
  path: string;
}

export interface UploadSessionRecord {
  uploadId: string;
  mimeType: string;
  totalBytes: number;
  receivedBytes: number;
  tempPath: string;
  createdAt: string;
  expiresAt: string;
}
