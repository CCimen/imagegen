import type {
  AssetRecord,
  ProviderName,
  PublicAspectRatio,
  PublicQualityProfile,
} from "@imagegen/contracts";

export interface ResolvedModelSelection {
  modelId: string;
  provider: ProviderName;
  aspectRatio?: PublicAspectRatio;
  qualityProfile?: PublicQualityProfile;
  providerImageSize?: string;
}

export interface ProviderImageInput {
  mimeType: string;
  bytes: Buffer;
}

export interface ProviderGenerateRequest extends ResolvedModelSelection {
  prompt: string;
  signal?: AbortSignal;
}

export interface ProviderEditRequest extends ProviderGenerateRequest {
  baseImage: ProviderImageInput;
  referenceImages: ProviderImageInput[];
}

export interface ProviderResult {
  image: ProviderImageInput;
  width?: number;
  height?: number;
  warnings: string[];
}

export interface OperationResult {
  asset: AssetRecord;
  image: ProviderImageInput;
  durationMs: number;
  warnings: string[];
}
