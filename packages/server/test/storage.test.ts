import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  ensureDataDirectories,
  FileSystemAssetRepository,
  FileSystemBlobStore,
  FileSystemUploadSessionStore,
} from "../src/storage/fs-store.js";

describe("filesystem storage", () => {
  it("deduplicates blobs by content hash and supports chunked reads", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "imagegen-storage-test-"));

    try {
      const { blobsDir } = await ensureDataDirectories(tempDir);
      const blobStore = new FileSystemBlobStore(blobsDir);
      const payload = Buffer.from("hello-imagegen-storage", "utf8");

      const first = await blobStore.write(payload, "image/png");
      const second = await blobStore.write(payload, "image/png");
      const chunk = await blobStore.readChunk(first.contentHash, 6, 8);

      expect(first.contentHash).toBe(second.contentHash);
      expect(first.byteSize).toBe(payload.byteLength);
      expect((await stat(first.path)).isFile()).toBe(true);
      expect(Buffer.from(chunk.bytes, "base64").toString("utf8")).toBe("imagegen");
      expect(chunk.hasMore).toBe(true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("rebuilds the recent asset index from persisted metadata", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "imagegen-assets-test-"));

    try {
      const { metaDir } = await ensureDataDirectories(tempDir);
      const older = {
        schemaVersion: 1 as const,
        assetId: "asset-older",
        contentHash: "hash-older",
        sourceType: "generated" as const,
        generationKind: "generate" as const,
        mimeType: "image/png",
        byteSize: 128,
        parentAssetIds: [],
        createdAt: "2026-03-28T10:00:00.000Z",
      };
      const newer = {
        ...older,
        assetId: "asset-newer",
        contentHash: "hash-newer",
        createdAt: "2026-03-28T11:00:00.000Z",
      };

      await writeFile(path.join(metaDir, "asset-older.json"), JSON.stringify(older, null, 2));
      await writeFile(path.join(metaDir, "asset-newer.json"), JSON.stringify(newer, null, 2));

      const repository = new FileSystemAssetRepository(metaDir);
      await repository.initialize();
      const listing = await repository.listAssets(10, 0);

      expect(listing.total).toBe(2);
      expect(listing.items.map((asset) => asset.assetId)).toEqual(["asset-newer", "asset-older"]);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("expires stale upload sessions during startup", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "imagegen-uploads-test-"));

    try {
      const { uploadsDir } = await ensureDataDirectories(tempDir);
      const uploadId = "expired-upload";
      const tempPath = path.join(uploadsDir, `${uploadId}.bin`);
      const metaPath = path.join(uploadsDir, `${uploadId}.json`);

      await writeFile(tempPath, Buffer.from("stale", "utf8"));
      await writeFile(
        metaPath,
        JSON.stringify(
          {
            uploadId,
            mimeType: "image/png",
            totalBytes: 5,
            receivedBytes: 5,
            tempPath,
            createdAt: "2026-03-28T10:00:00.000Z",
            expiresAt: "2026-03-28T10:01:00.000Z",
          },
          null,
          2,
        ),
      );

      const uploadStore = new FileSystemUploadSessionStore(uploadsDir);
      await uploadStore.initialize();

      await expect(readFile(metaPath, "utf8")).rejects.toThrow();
      await expect(readFile(tempPath, "utf8")).rejects.toThrow();
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
