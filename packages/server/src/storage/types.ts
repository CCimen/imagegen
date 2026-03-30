import type { AssetRecord, UploadSessionRecord } from "@imagegen/contracts";

export interface ReadChunkResult {
  bytes: string;
  offset: number;
  byteCount: number;
  totalBytes: number;
  hasMore: boolean;
}

export interface BlobStore {
  write(bytes: Buffer, mimeType: string): Promise<{ contentHash: string; byteSize: number; path: string }>;
  readChunk(contentHash: string, offset: number, byteCount: number): Promise<ReadChunkResult>;
}

export interface AssetRepository {
  initialize(): Promise<void>;
  saveAsset(record: AssetRecord): Promise<void>;
  getAsset(assetId: string): Promise<AssetRecord | null>;
  listAssets(limit: number, offset: number): Promise<{ items: AssetRecord[]; total: number }>;
}

export interface UploadSessionStore {
  initialize(): Promise<void>;
  createUpload(mimeType: string, totalBytes: number): Promise<UploadSessionRecord>;
  appendChunk(uploadId: string, expectedOffset: number, chunk: Buffer): Promise<UploadSessionRecord>;
  getUpload(uploadId: string): Promise<UploadSessionRecord | null>;
  finalizeUpload(uploadId: string): Promise<UploadSessionRecord>;
  deleteUpload(uploadId: string): Promise<void>;
}
