import {
  getModelCapability,
  type PublicAspectRatio,
  type PublicQualityProfile,
} from "@imagegen/contracts";

import { ImagegenError } from "../domain/errors.js";
import type { ResolvedModelSelection } from "../domain/types.js";
import type { AppConfig } from "../infra/config.js";

export class ModelSelectionService {
  public constructor(private readonly config: AppConfig) {}

  public describeModel(modelId: string) {
    return getModelCapability(modelId);
  }

  public resolve(input: {
    model?: string;
    aspectRatio?: PublicAspectRatio;
    qualityProfile?: PublicQualityProfile;
  }): ResolvedModelSelection {
    const modelId = input.model ?? this.config.defaultModel;
    if (!this.config.enabledModels.includes(modelId)) {
      throw new ImagegenError("unsupported_option", `Model '${modelId}' is not enabled.`);
    }

    const capability = getModelCapability(modelId);
    if (!capability) {
      throw new ImagegenError("invalid_input", `Model '${modelId}' is not recognized.`);
    }

    if (input.aspectRatio && !capability.publicAspectRatios.includes(input.aspectRatio)) {
      throw new ImagegenError("unsupported_option", `Aspect ratio '${input.aspectRatio}' is not allowed for model '${modelId}'.`);
    }

    if (input.qualityProfile && !capability.publicQualityProfiles.includes(input.qualityProfile)) {
      throw new ImagegenError("unsupported_option", `Quality profile '${input.qualityProfile}' is not allowed for model '${modelId}'.`);
    }

    const providerImageSize =
      capability.supportsImageSize && input.qualityProfile ? mapQualityToImageSize(input.qualityProfile) : undefined;

    return {
      modelId,
      provider: capability.provider,
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
      ...(input.qualityProfile ? { qualityProfile: input.qualityProfile } : {}),
      ...(providerImageSize ? { providerImageSize } : {}),
    };
  }
}

function mapQualityToImageSize(qualityProfile?: PublicQualityProfile): string | undefined {
  switch (qualityProfile) {
    case "draft":
      return "512";
    case "standard":
      return "1K";
    case "high":
      return "2K";
    default:
      return undefined;
  }
}
