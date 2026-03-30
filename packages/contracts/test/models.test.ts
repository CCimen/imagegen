import { describe, expect, it } from "vitest";

import { getModelCapability, modelCapabilityRegistry, projectPublicCapability } from "../src/models.js";
import { generateImageInputSchema, toolResultSchema } from "../src/schemas.js";

describe("model capability registry", () => {
  it("captures the Gemini 3.1 flash image feature set accurately", () => {
    const capability = getModelCapability("gemini-3.1-flash-image-preview");

    expect(capability).toMatchObject({
      provider: "google",
      supportsImageSize: true,
      supportsThinkingControl: true,
      supportsGroundingWebSearch: true,
      supportsGroundingImageSearch: true,
      maxReferenceImages: 14,
      maxHighFidelityObjects: 10,
      maxCharacterReferences: 4,
      maxEffectiveInputImages: 14,
    });
    expect(capability?.internalImageSizes).toEqual(["512", "1K", "2K", "4K"]);
    expect(capability?.internalAspectRatios).toContain("1:4");
    expect(capability?.internalAspectRatios).toContain("8:1");
    expect(capability?.notes).toContain("Includes SynthID watermark");
  });

  it("projects a deliberately constrained public model surface", () => {
    const projected = Object.values(modelCapabilityRegistry).map(projectPublicCapability);

    expect(projected).toMatchInlineSnapshot(`
      [
        {
          "id": "gpt-image-1.5",
          "label": "GPT Image 1.5",
          "notes": [
            "State-of-the-art image generation",
            "Supports editing",
          ],
          "provider": "openai",
          "publicAspectRatios": [
            "1:1",
            "3:4",
            "4:3",
            "9:16",
            "16:9",
          ],
          "publicQualityProfiles": [
            "draft",
            "standard",
            "high",
          ],
          "supportsEditing": true,
          "supportsGeneration": true,
        },
        {
          "id": "gpt-image-1-mini",
          "label": "GPT Image 1 Mini",
          "notes": [
            "Cost-efficient GPT Image variant",
            "Supports editing",
          ],
          "provider": "openai",
          "publicAspectRatios": [
            "1:1",
            "3:4",
            "4:3",
            "9:16",
            "16:9",
          ],
          "publicQualityProfiles": [
            "draft",
            "standard",
            "high",
          ],
          "supportsEditing": true,
          "supportsGeneration": true,
        },
        {
          "id": "gemini-3.1-flash-image-preview",
          "label": "Gemini 3.1 Flash Image Preview",
          "notes": [
            "Fast image generation and editing",
            "Supports thinking controls",
            "Includes SynthID watermark",
          ],
          "provider": "google",
          "publicAspectRatios": [
            "1:1",
            "3:4",
            "4:3",
            "9:16",
            "16:9",
          ],
          "publicQualityProfiles": [
            "draft",
            "standard",
            "high",
          ],
          "supportsEditing": true,
          "supportsGeneration": true,
        },
        {
          "id": "gemini-3-pro-image-preview",
          "label": "Gemini 3 Pro Image Preview",
          "notes": [
            "Optimized for high-fidelity text rendering",
            "High-quality image generation and editing",
            "Includes SynthID watermark",
          ],
          "provider": "google",
          "publicAspectRatios": [
            "1:1",
            "3:4",
            "4:3",
            "9:16",
            "16:9",
          ],
          "publicQualityProfiles": [
            "draft",
            "standard",
            "high",
          ],
          "supportsEditing": true,
          "supportsGeneration": true,
        },
        {
          "id": "gemini-2.5-flash-image",
          "label": "Gemini 2.5 Flash Image",
          "notes": [
            "Low-latency image generation and editing",
            "Optimized for speed and throughput",
            "Includes SynthID watermark",
          ],
          "provider": "google",
          "publicAspectRatios": [
            "1:1",
            "3:4",
            "4:3",
            "9:16",
            "16:9",
          ],
          "publicQualityProfiles": [
            "draft",
            "standard",
            "high",
          ],
          "supportsEditing": true,
          "supportsGeneration": true,
        },
      ]
    `);
  });
});

describe("contracts schemas", () => {
  it("accepts bounded generate inputs and default-free tool results", () => {
    expect(() =>
      generateImageInputSchema.parse({
        prompt: "Editorial product shot of a camera on brushed steel",
        model: "gpt-image-1.5",
        aspect_ratio: "16:9",
        quality_profile: "high",
      }),
    ).not.toThrow();

    expect(() =>
      toolResultSchema.parse({
        assetId: "asset-1",
        provider: "openai",
        model: "gpt-image-1.5",
        generationKind: "generate",
        effectiveSettings: {},
        warnings: [],
        durationMs: 12,
        createdAt: new Date().toISOString(),
        parentAssetIds: [],
      }),
    ).not.toThrow();
  });
});
