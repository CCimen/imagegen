import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import type { AssetRecord, UploadSessionRecord } from "@imagegen/contracts";

import { ImagegenError } from "../domain/errors.js";
import type { AssetRepository, BlobStore, ReadChunkResult, UploadSessionStore } from "./types.js";

const uploadTtlMs = 10 * 60 * 1000;

export class FileSystemBlobStore implements BlobStore {
  public constructor(private readonly blobsDir: string) {}

  public async write(bytes: Buffer, _mimeType: string): Promise<{ contentHash: string; byteSize: number; path: string }> {
    const contentHash = createHash("sha256").update(bytes).digest("hex");
    const finalPath = path.join(this.blobsDir, `${contentHash}.bin`);
    const tempPath = path.join(this.blobsDir, `${contentHash}.${randomUUID()}.tmp`);
    await fs.writeFile(tempPath, bytes);
    await fs.rename(tempPath, finalPath).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code === "EEXIST") {
        await fs.unlink(tempPath).catch(() => undefined);
        return;
      }
      throw error;
    });

    return { contentHash, byteSize: bytes.byteLength, path: finalPath };
  }

  public async readChunk(contentHash: string, offset: number, byteCount: number): Promise<ReadChunkResult> {
    const finalPath = path.join(this.blobsDir, `${contentHash}.bin`);
    const stats = await fs.stat(finalPath).catch(() => {
      throw new ImagegenError("asset_not_found", "Asset blob not found.");
    });
    const handle = await fs.open(finalPath, "r");
    try {
      const buffer = Buffer.alloc(Math.min(byteCount, stats.size - offset));
      const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, offset);
      const data = buffer.subarray(0, bytesRead).toString("base64");
      return {
        bytes: data,
        offset,
        byteCount: bytesRead,
        totalBytes: stats.size,
        hasMore: offset + bytesRead < stats.size,
      };
    } finally {
      await handle.close();
    }
  }
}

export class FileSystemAssetRepository implements AssetRepository {
  private assets: AssetRecord[] = [];

  public constructor(private readonly metaDir: string) {}

  public async initialize(): Promise<void> {
    await fs.mkdir(this.metaDir, { recursive: true });
    const files = await fs.readdir(this.metaDir);
    const items: AssetRecord[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const content = await fs.readFile(path.join(this.metaDir, file), "utf8");
      items.push(JSON.parse(content) as AssetRecord);
    }
    this.assets = items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async saveAsset(record: AssetRecord): Promise<void> {
    const tempPath = path.join(this.metaDir, `${record.assetId}.${randomUUID()}.tmp`);
    const finalPath = path.join(this.metaDir, `${record.assetId}.json`);
    await fs.writeFile(tempPath, JSON.stringify(record, null, 2));
    await fs.rename(tempPath, finalPath);
    this.assets = [record, ...this.assets.filter((item) => item.assetId !== record.assetId)];
  }

  public async getAsset(assetId: string): Promise<AssetRecord | null> {
    return this.assets.find((item) => item.assetId === assetId) ?? null;
  }

  public async listAssets(limit: number, offset: number): Promise<{ items: AssetRecord[]; total: number }> {
    return {
      items: this.assets.slice(offset, offset + limit),
      total: this.assets.length,
    };
  }
}

export class FileSystemUploadSessionStore implements UploadSessionStore {
  public constructor(private readonly uploadsDir: string) {}

  public async initialize(): Promise<void> {
    await fs.mkdir(this.uploadsDir, { recursive: true });
    const files = await fs.readdir(this.uploadsDir);
    const now = Date.now();
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const filePath = path.join(this.uploadsDir, file);
      const raw = await fs.readFile(filePath, "utf8");
      const session = JSON.parse(raw) as UploadSessionRecord;
      if (new Date(session.expiresAt).getTime() <= now) {
        await this.deleteUpload(session.uploadId);
      }
    }
  }

  public async createUpload(mimeType: string, totalBytes: number): Promise<UploadSessionRecord> {
    const uploadId = randomUUID();
    const record: UploadSessionRecord = {
      uploadId,
      mimeType,
      totalBytes,
      receivedBytes: 0,
      tempPath: path.join(this.uploadsDir, `${uploadId}.bin`),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + uploadTtlMs).toISOString(),
    };
    await fs.writeFile(record.tempPath, Buffer.alloc(0));
    await this.writeMeta(record);
    return record;
  }

  public async appendChunk(uploadId: string, expectedOffset: number, chunk: Buffer): Promise<UploadSessionRecord> {
    const upload = await this.getUpload(uploadId);
    if (!upload) {
      throw new ImagegenError("upload_expired", "Upload session not found or expired.");
    }
    if (upload.receivedBytes !== expectedOffset) {
      throw new ImagegenError("invalid_input", "Upload chunk offset does not match the expected next offset.");
    }
    await fs.appendFile(upload.tempPath, chunk);
    const updated = { ...upload, receivedBytes: upload.receivedBytes + chunk.byteLength };
    await this.writeMeta(updated);
    return updated;
  }

  public async getUpload(uploadId: string): Promise<UploadSessionRecord | null> {
    const metaPath = this.metaPath(uploadId);
    const content = await fs.readFile(metaPath, "utf8").catch(() => null);
    if (!content) return null;
    const record = JSON.parse(content) as UploadSessionRecord;
    if (new Date(record.expiresAt).getTime() <= Date.now()) {
      await this.deleteUpload(uploadId);
      return null;
    }
    return record;
  }

  public async finalizeUpload(uploadId: string): Promise<UploadSessionRecord> {
    const upload = await this.getUpload(uploadId);
    if (!upload) {
      throw new ImagegenError("upload_expired", "Upload session not found or expired.");
    }
    if (upload.receivedBytes !== upload.totalBytes) {
      throw new ImagegenError("invalid_input", "Cannot finalize an incomplete upload.");
    }
    return upload;
  }

  public async deleteUpload(uploadId: string): Promise<void> {
    await fs.unlink(path.join(this.uploadsDir, `${uploadId}.bin`)).catch(() => undefined);
    await fs.unlink(this.metaPath(uploadId)).catch(() => undefined);
  }

  private metaPath(uploadId: string): string {
    return path.join(this.uploadsDir, `${uploadId}.json`);
  }

  private async writeMeta(record: UploadSessionRecord): Promise<void> {
    await fs.writeFile(this.metaPath(record.uploadId), JSON.stringify(record, null, 2));
  }
}

export async function ensureDataDirectories(baseDir: string): Promise<{
  blobsDir: string;
  metaDir: string;
  uploadsDir: string;
}> {
  const blobsDir = path.join(baseDir, "blobs");
  const metaDir = path.join(baseDir, "assets");
  const uploadsDir = path.join(baseDir, "uploads");
  await Promise.all([
    fs.mkdir(blobsDir, { recursive: true }),
    fs.mkdir(metaDir, { recursive: true }),
    fs.mkdir(uploadsDir, { recursive: true }),
  ]);
  return { blobsDir, metaDir, uploadsDir };
}
