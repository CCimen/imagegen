import { GoogleGenAI } from "@google/genai";

import { OpenAiImageProvider } from "./providers/openai/openai-provider.js";
import { createOpenAIClient } from "./providers/openai/client.js";
import { GoogleImageProvider } from "./providers/google/google-provider.js";
import { ConcurrencyLimiter } from "./infra/limiter.js";
import { createLogger, type Logger } from "./infra/logger.js";
import { loadConfig, type AppConfig } from "./infra/config.js";
import { createImagegenServer, type ImagegenMcpContext } from "./mcp/server.js";
import { EditingService, GenerationService, AssetService, ModelSelectionService } from "./services/index.js";
import {
  ensureDataDirectories,
  FileSystemAssetRepository,
  FileSystemBlobStore,
  FileSystemUploadSessionStore,
} from "./storage/fs-store.js";
import { ImagegenError } from "./domain/errors.js";
import type { ImageProvider } from "./providers/types.js";

export interface ImagegenRuntime {
  config: AppConfig;
  logger: Logger;
  context: ImagegenMcpContext;
  server: ReturnType<typeof createImagegenServer>;
}

export async function createRuntime(source: NodeJS.ProcessEnv = process.env): Promise<ImagegenRuntime> {
  const config = loadConfig(source);
  const logger = createLogger();
  const directories = await ensureDataDirectories(config.dataDir).catch((error) => {
    throw new ImagegenError("storage_failure", "Unable to initialize the configured data directory.", {
      cause: error,
    });
  });

  const assetRepository = new FileSystemAssetRepository(directories.metaDir);
  const uploadSessions = new FileSystemUploadSessionStore(directories.uploadsDir);
  await Promise.all([assetRepository.initialize(), uploadSessions.initialize()]);

  const blobStore = new FileSystemBlobStore(directories.blobsDir);
  const assetService = new AssetService(blobStore, assetRepository, uploadSessions);
  const modelSelection = new ModelSelectionService(config);
  const limiter = new ConcurrencyLimiter(config.concurrencyLimit);

  const providers = new Map<string, ImageProvider>();
  if (config.openAiApiKey) {
    providers.set("openai", new OpenAiImageProvider(createOpenAIClient(config.openAiApiKey)));
  }
  if (config.googleApiKey) {
    providers.set("google", new GoogleImageProvider(new GoogleGenAI({ apiKey: config.googleApiKey })));
  }

  const generationService = new GenerationService(modelSelection, assetService, providers, limiter);
  const editingService = new EditingService(modelSelection, assetService, providers, limiter);

  const context: ImagegenMcpContext = {
    config,
    logger,
    modelSelection,
    assetService,
    generationService,
    editingService,
  };

  return {
    config,
    logger,
    context,
    server: createImagegenServer(context),
  };
}
