import { GoogleGenAI, ThinkingLevel } from "@google/genai";

import { ImagegenError } from "../../domain/errors.js";
import type { ProviderEditRequest, ProviderGenerateRequest, ProviderResult } from "../../domain/types.js";
import type { ImageProvider } from "../types.js";

function mapQualityProfile(modelId: string, profile?: string): string | undefined {
  if (modelId === "gemini-2.5-flash-image") {
    return undefined;
  }

  switch (profile) {
    case "draft":
      return "512";
    case "standard":
      return "1K";
    case "high":
      return "2K";
    case undefined:
      return undefined;
    default:
      throw new ImagegenError("unsupported_option", `Quality profile '${profile}' is not supported.`);
  }
}

function buildInlinePart(bytes: Buffer, mimeType: string) {
  return {
    inlineData: {
      mimeType,
      data: bytes.toString("base64"),
    },
  };
}

export class GoogleImageProvider implements ImageProvider {
  public readonly name = "google" as const;

  public constructor(private readonly client: GoogleGenAI) {}

  public async generate(request: ProviderGenerateRequest): Promise<ProviderResult> {
    try {
      const imageSize = mapQualityProfile(request.modelId, request.qualityProfile);
      const response = await this.client.models.generateContent({
        model: request.modelId,
        contents: request.prompt,
        config: {
          responseModalities: ["IMAGE"],
          imageConfig: {
            ...(request.aspectRatio ? { aspectRatio: request.aspectRatio } : {}),
            ...(imageSize ? { imageSize } : {}),
          },
          ...(request.modelId === "gemini-3.1-flash-image-preview"
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL, includeThoughts: false } }
            : {}),
        },
        ...(request.signal ? { signal: request.signal } : {}),
      });

      return parseGeminiResponse(response);
    } catch (error) {
      throw normalizeGoogleError(error);
    }
  }

  public async edit(request: ProviderEditRequest): Promise<ProviderResult> {
    try {
      const imageSize = mapQualityProfile(request.modelId, request.qualityProfile);
      const response = await this.client.models.generateContent({
        model: request.modelId,
        contents: [
          buildInlinePart(request.baseImage.bytes, request.baseImage.mimeType),
          ...request.referenceImages.map((reference) => buildInlinePart(reference.bytes, reference.mimeType)),
          { text: request.prompt },
        ],
        config: {
          responseModalities: ["IMAGE"],
          imageConfig: {
            ...(request.aspectRatio ? { aspectRatio: request.aspectRatio } : {}),
            ...(imageSize ? { imageSize } : {}),
          },
          ...(request.modelId === "gemini-3.1-flash-image-preview"
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL, includeThoughts: false } }
            : {}),
        },
        ...(request.signal ? { signal: request.signal } : {}),
      });

      return parseGeminiResponse(response);
    } catch (error) {
      throw normalizeGoogleError(error);
    }
  }
}

function parseGeminiResponse(response: any): ProviderResult {
  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  const imagePart = parts.find((part: any) => part?.inlineData && !part?.thought);
  if (!imagePart?.inlineData?.data || !imagePart.inlineData.mimeType) {
    throw new ImagegenError("upstream_unavailable", "Gemini image response did not include image data.");
  }

  return {
    image: {
      mimeType: imagePart.inlineData.mimeType,
      bytes: Buffer.from(imagePart.inlineData.data, "base64"),
    },
    warnings: ["SynthID watermark"],
  };
}

function normalizeGoogleError(error: unknown): ImagegenError {
  if (error instanceof ImagegenError) {
    return error;
  }

  if (error instanceof Error && error.name === "AbortError") {
    return new ImagegenError("cancelled", "Image request was cancelled.");
  }

  const status = typeof error === "object" && error && "status" in error ? Reflect.get(error, "status") : undefined;
  const message = error instanceof Error ? error.message : "Google image request failed.";

  if (status === 401 || status === 403) {
    return new ImagegenError("auth", "Google API authentication failed.");
  }
  if (status === 429) {
    return new ImagegenError("rate_limit", "Google API rate limit reached. Try again shortly.", { retryable: true });
  }
  if (/safety|blocked|prohibited|harm/i.test(message)) {
    return new ImagegenError("safety_block", "The prompt was blocked by safety filters. Try rephrasing.");
  }
  if (status === 400) {
    return new ImagegenError("invalid_input", `Google API rejected the request: ${message}`);
  }

  return new ImagegenError("upstream_unavailable", `Google image request failed: ${message}`, { retryable: true, cause: error });
}
