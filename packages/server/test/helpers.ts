import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { AppConfig } from "../src/infra/config.js";
import { createLogger } from "../src/infra/logger.js";
import { createImagegenServer, type ImagegenMcpContext } from "../src/mcp/server.js";
import type { ImageProvider } from "../src/providers/types.js";
import { AssetService, EditingService, GenerationService, ModelSelectionService } from "../src/services/index.js";
import {
  ensureDataDirectories,
  FileSystemAssetRepository,
  FileSystemBlobStore,
  FileSystemUploadSessionStore,
} from "../src/storage/fs-store.js";
import { ConcurrencyLimiter } from "../src/infra/limiter.js";

class FakeImageProvider implements ImageProvider {
  public constructor(public readonly name: "openai" | "google") {}

  public async generate(request: {
    prompt: string;
    modelId: string;
    aspectRatio?: string;
    providerImageSize?: string;
  }) {
    return {
      image: {
        mimeType: "image/png",
        bytes: Buffer.from(
          JSON.stringify({
            provider: this.name,
            operation: "generate",
            prompt: request.prompt,
            model: request.modelId,
            aspectRatio: request.aspectRatio ?? null,
            providerImageSize: request.providerImageSize ?? null,
          }),
          "utf8",
        ),
      },
      width: 1024,
      height: 1024,
      warnings: [`provider:${this.name}`],
    };
  }

  public async edit(request: {
    prompt: string;
    modelId: string;
    referenceImages: Array<{ mimeType: string; bytes: Buffer }>;
    baseImage: { mimeType: string; bytes: Buffer };
  }) {
    return {
      image: {
        mimeType: "image/png",
        bytes: Buffer.from(
          JSON.stringify({
            provider: this.name,
            operation: "edit",
            prompt: request.prompt,
            model: request.modelId,
            baseBytes: request.baseImage.bytes.byteLength,
            referenceCount: request.referenceImages.length,
          }),
          "utf8",
        ),
      },
      width: 1024,
      height: 1024,
      warnings: [`provider:${this.name}`],
    };
  }
}

export interface TestHarness {
  tempDir: string;
  config: AppConfig;
  context: ImagegenMcpContext;
  server: ReturnType<typeof createImagegenServer>;
  assetService: AssetService;
  cleanup(): Promise<void>;
}

export async function createTestHarness(overrides?: {
  enabledModels?: string[];
  defaultModel?: string;
}): Promise<TestHarness> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "imagegen-server-test-"));
  const directories = await ensureDataDirectories(tempDir);
  const assetRepository = new FileSystemAssetRepository(directories.metaDir);
  const uploadStore = new FileSystemUploadSessionStore(directories.uploadsDir);
  await Promise.all([assetRepository.initialize(), uploadStore.initialize()]);

  const blobStore = new FileSystemBlobStore(directories.blobsDir);
  const assetService = new AssetService(blobStore, assetRepository, uploadStore);
  const config: AppConfig = {
    dataDir: tempDir,
    enabledModels: overrides?.enabledModels ?? ["gpt-image-1.5", "gemini-3.1-flash-image-preview"],
    defaultModel: overrides?.defaultModel ?? "gpt-image-1.5",
    concurrencyLimit: 2,
    httpHost: "127.0.0.1",
    httpPort: 0,
    openAiApiKey: "test-openai-key",
    googleApiKey: "test-google-key",
  };

  const modelSelection = new ModelSelectionService(config);
  const limiter = new ConcurrencyLimiter(config.concurrencyLimit);
  const providers = new Map<string, ImageProvider>([
    ["openai", new FakeImageProvider("openai")],
    ["google", new FakeImageProvider("google")],
  ]);
  const generationService = new GenerationService(modelSelection, assetService, providers, limiter);
  const editingService = new EditingService(modelSelection, assetService, providers, limiter);
  const context: ImagegenMcpContext = {
    config,
    logger: createLogger(),
    modelSelection,
    assetService,
    generationService,
    editingService,
  };

  return {
    tempDir,
    config,
    context,
    server: createImagegenServer(context),
    assetService,
    async cleanup() {
      await rm(tempDir, { recursive: true, force: true });
    },
  };
}
