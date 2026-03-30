import type { PublicAspectRatio, PublicQualityProfile } from "@imagegen/contracts";

import type { ProviderGenerateRequest } from "../domain/types.js";
import { ConcurrencyLimiter } from "../infra/limiter.js";
import type { ImageProvider } from "../providers/types.js";
import { AssetService } from "./asset-service.js";
import { ModelSelectionService } from "./model-selection-service.js";

export class GenerationService {
  public constructor(
    private readonly modelSelection: ModelSelectionService,
    private readonly assetService: AssetService,
    private readonly providers: Map<string, ImageProvider>,
    private readonly limiter: ConcurrencyLimiter,
  ) {}

  public async generate(
    input: {
      prompt: string;
      model?: string;
      aspect_ratio?: PublicAspectRatio;
      quality_profile?: PublicQualityProfile;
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
    const started = Date.now();
    const providerRequest: ProviderGenerateRequest = {
      ...selection,
      prompt: input.prompt,
      ...(signal ? { signal } : {}),
    };
    const providerResult = await this.limiter.run(() => provider.generate(providerRequest));
    const asset = await this.assetService.persistGeneratedAsset({
      sourceType: "generated",
      generationKind: "generate",
      provider: selection.provider,
      model: selection.modelId,
      promptPreview: input.prompt.slice(0, 200),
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
