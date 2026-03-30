import { z } from "zod";

import type { ProviderName } from "./asset.js";

export const publicAspectRatios = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;
export const publicQualityProfiles = ["draft", "standard", "high"] as const;

export type PublicAspectRatio = (typeof publicAspectRatios)[number];
export type PublicQualityProfile = (typeof publicQualityProfiles)[number];

export interface ModelCapability {
  id: string;
  label: string;
  provider: ProviderName;
  enabledByDefault: boolean;
  supportsGeneration: boolean;
  supportsEditing: boolean;
  publicAspectRatios: readonly PublicAspectRatio[];
  internalAspectRatios: readonly string[];
  publicQualityProfiles: readonly PublicQualityProfile[];
  internalImageSizes: readonly string[];
  supportsImageSize: boolean;
  supportsThinkingControl: boolean;
  supportsGroundingWebSearch: boolean;
  supportsGroundingImageSearch: boolean;
  requiresGroundingAttributionUi: boolean;
  maxReferenceImages: number;
  maxHighFidelityObjects: number;
  maxCharacterReferences: number;
  maxEffectiveInputImages: number;
  notes: readonly string[];
}

export const modelCapabilityRegistry = {
  "gpt-image-1.5": {
    id: "gpt-image-1.5",
    label: "GPT Image 1.5",
    provider: "openai",
    enabledByDefault: true,
    supportsGeneration: true,
    supportsEditing: true,
    publicAspectRatios,
    internalAspectRatios: ["1:1", "3:4", "4:3", "9:16", "16:9"],
    publicQualityProfiles,
    internalImageSizes: [],
    supportsImageSize: false,
    supportsThinkingControl: false,
    supportsGroundingWebSearch: false,
    supportsGroundingImageSearch: false,
    requiresGroundingAttributionUi: false,
    maxReferenceImages: 16,
    maxHighFidelityObjects: 0,
    maxCharacterReferences: 0,
    maxEffectiveInputImages: 16,
    notes: ["State-of-the-art image generation", "Supports editing"],
  },
  "gpt-image-1-mini": {
    id: "gpt-image-1-mini",
    label: "GPT Image 1 Mini",
    provider: "openai",
    enabledByDefault: false,
    supportsGeneration: true,
    supportsEditing: true,
    publicAspectRatios,
    internalAspectRatios: ["1:1", "3:4", "4:3", "9:16", "16:9"],
    publicQualityProfiles,
    internalImageSizes: [],
    supportsImageSize: false,
    supportsThinkingControl: false,
    supportsGroundingWebSearch: false,
    supportsGroundingImageSearch: false,
    requiresGroundingAttributionUi: false,
    maxReferenceImages: 16,
    maxHighFidelityObjects: 0,
    maxCharacterReferences: 0,
    maxEffectiveInputImages: 16,
    notes: ["Cost-efficient GPT Image variant", "Supports editing"],
  },
  "gemini-3.1-flash-image-preview": {
    id: "gemini-3.1-flash-image-preview",
    label: "Gemini 3.1 Flash Image Preview",
    provider: "google",
    enabledByDefault: true,
    supportsGeneration: true,
    supportsEditing: true,
    publicAspectRatios,
    internalAspectRatios: ["1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"],
    publicQualityProfiles,
    internalImageSizes: ["512", "1K", "2K", "4K"],
    supportsImageSize: true,
    supportsThinkingControl: true,
    supportsGroundingWebSearch: true,
    supportsGroundingImageSearch: true,
    requiresGroundingAttributionUi: true,
    maxReferenceImages: 14,
    maxHighFidelityObjects: 10,
    maxCharacterReferences: 4,
    maxEffectiveInputImages: 14,
    notes: ["Fast image generation and editing", "Supports thinking controls", "Includes SynthID watermark"],
  },
  "gemini-3-pro-image-preview": {
    id: "gemini-3-pro-image-preview",
    label: "Gemini 3 Pro Image Preview",
    provider: "google",
    enabledByDefault: false,
    supportsGeneration: true,
    supportsEditing: true,
    publicAspectRatios,
    internalAspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    publicQualityProfiles,
    internalImageSizes: ["1K", "2K", "4K"],
    supportsImageSize: true,
    supportsThinkingControl: false,
    supportsGroundingWebSearch: true,
    supportsGroundingImageSearch: false,
    requiresGroundingAttributionUi: true,
    maxReferenceImages: 14,
    maxHighFidelityObjects: 6,
    maxCharacterReferences: 5,
    maxEffectiveInputImages: 14,
    notes: ["Optimized for high-fidelity text rendering", "High-quality image generation and editing", "Includes SynthID watermark"],
  },
  "gemini-2.5-flash-image": {
    id: "gemini-2.5-flash-image",
    label: "Gemini 2.5 Flash Image",
    provider: "google",
    enabledByDefault: false,
    supportsGeneration: true,
    supportsEditing: true,
    publicAspectRatios,
    internalAspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    publicQualityProfiles,
    internalImageSizes: ["1K"],
    supportsImageSize: false,
    supportsThinkingControl: false,
    supportsGroundingWebSearch: false,
    supportsGroundingImageSearch: false,
    requiresGroundingAttributionUi: false,
    maxReferenceImages: 3,
    maxHighFidelityObjects: 0,
    maxCharacterReferences: 0,
    maxEffectiveInputImages: 3,
    notes: ["Low-latency image generation and editing", "Optimized for speed and throughput", "Includes SynthID watermark"],
  },
} satisfies Record<string, ModelCapability>;

export type SupportedModelId = keyof typeof modelCapabilityRegistry;

export const modelIdSchema = z.enum(Object.keys(modelCapabilityRegistry) as [SupportedModelId, ...SupportedModelId[]]);

export function getModelCapability(modelId: string): ModelCapability | undefined {
  return modelCapabilityRegistry[modelId as SupportedModelId];
}

export function projectPublicCapability(capability: ModelCapability) {
  return {
    id: capability.id,
    label: capability.label,
    provider: capability.provider,
    supportsGeneration: capability.supportsGeneration,
    supportsEditing: capability.supportsEditing,
    publicAspectRatios: capability.publicAspectRatios,
    publicQualityProfiles: capability.publicQualityProfiles,
    notes: capability.notes,
  };
}
