import type { AssetRecord } from "@imagegen/contracts";

import type { ProviderEditRequest } from "../domain/types.js";
import { ConcurrencyLimiter } from "../infra/limiter.js";
import type { ImageProvider } from "../providers/types.js";
import { AssetService } from "./asset-service.js";
import { ModelSelectionService } from "./model-selection-service.js";

export class EditingService {
  public constructor(
    private readonly modelSelection: ModelSelectionService,
    private readonly assetService: AssetService,
    private readonly providers: Map<string, ImageProvider>,
    private readonly limiter: ConcurrencyLimiter,
  ) {}

  public async edit(
    input: {
      prompt: string;
      base_asset_id: string;
      reference_asset_ids?: string[];
      model?: string;
      aspect_ratio?: "1:1" | "3:4" | "4:3" | "9:16" | "16:9";
      quality_profile?: "draft" | "standard" | "high";
    },
    signal?: AbortSignal,
  ) {
    const selection = this.modelSelection.resolve({
      ...(input.model ? { model: input.model } : {}),
      ...(input.aspect_ratio ? { aspectRatio: input.aspect_ratio } : {}),
      ...(input.quality_profile ? { qualityProfile: input.quality_profile } : {}),
    });
    const provider = this.providers.get(selection.provider);
    if (!provider) {
      throw new Error(`Provider '${selection.provider}' is not configured.`);
    }

    const baseAsset = await this.assetService.getAsset(input.base_asset_id);
    const referenceAssets = await Promise.all((input.reference_asset_ids ?? []).map((assetId) => this.assetService.getAsset(assetId)));

    const baseChunk = await this.assetService.readAssetChunk(baseAsset, 0, baseAsset.byteSize);
    const referenceChunks = await Promise.all(referenceAssets.map((asset: AssetRecord) => this.assetService.readAssetChunk(asset, 0, asset.byteSize)));

    const started = Date.now();
    const providerRequest: ProviderEditRequest = {
      ...selection,
      prompt: input.prompt,
      baseImage: {
        mimeType: baseAsset.mimeType,
        bytes: Buffer.from(baseChunk.bytes, "base64"),
      },
      referenceImages: referenceAssets.map((asset: AssetRecord, index: number) => ({
        mimeType: asset.mimeType,
        bytes: Buffer.from(referenceChunks[index]?.bytes ?? "", "base64"),
      })),
      ...(signal ? { signal } : {}),
    };

    const providerResult = await this.limiter.run(() => provider.edit(providerRequest));
    const asset = await this.assetService.persistGeneratedAsset({
      sourceType: "generated",
      generationKind: "edit",
      provider: selection.provider,
      model: selection.modelId,
      promptPreview: input.prompt.slice(0, 200),
      parentAssetIds: [input.base_asset_id, ...(input.reference_asset_ids ?? [])],
      providerResult,
      resolvedSettings: {
        model: selection.modelId,
        provider: selection.provider,
        warnings: providerResult.warnings,
        ...(selection.aspectRatio ? { aspectRatio: selection.aspectRatio } : {}),
        ...(selection.qualityProfile ? { qualityProfile: selection.qualityProfile } : {}),
        ...(selection.providerImageSize ? { providerImageSize: selection.providerImageSize } : {}),
      },
    });

    return {
      asset,
      image: providerResult.image,
      durationMs: Date.now() - started,
      warnings: providerResult.warnings,
    };
  }
}
