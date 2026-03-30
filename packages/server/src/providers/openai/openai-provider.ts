import type OpenAI from "openai";

import { ImagegenError } from "../../domain/errors.js";
import type { ProviderEditRequest, ProviderGenerateRequest, ProviderResult } from "../../domain/types.js";
import type { ImageProvider } from "../types.js";

function mapAspectRatioToSize(
  aspectRatio?: string,
): "1024x1024" | "1024x1536" | "1536x1024" | "1024x1792" | "1792x1024" | undefined {
  switch (aspectRatio) {
    case "1:1":
      return "1024x1024";
    case "3:4":
      return "1024x1536";
    case "4:3":
      return "1536x1024";
    case "9:16":
      return "1024x1792";
    case "16:9":
      return "1792x1024";
    case undefined:
      return undefined;
    default:
      throw new ImagegenError("unsupported_option", `Aspect ratio '${aspectRatio}' is not supported by OpenAI image models.`);
  }
}

function mapAspectRatioToEditSize(aspectRatio?: string): "1024x1024" | "1024x1536" | "1536x1024" | undefined {
  switch (aspectRatio) {
    case "1:1":
      return "1024x1024";
    case "3:4":
    case "9:16":
      return "1024x1536";
    case "4:3":
    case "16:9":
      return "1536x1024";
    case undefined:
      return undefined;
    default:
      throw new ImagegenError("unsupported_option", `Aspect ratio '${aspectRatio}' is not supported by OpenAI image edits.`);
  }
}

function mapQualityProfile(profile?: string): "low" | "medium" | "high" | undefined {
  switch (profile) {
    case "draft":
      return "low";
    case "standard":
      return "medium";
    case "high":
      return "high";
    case undefined:
      return undefined;
    default:
      throw new ImagegenError("unsupported_option", `Quality profile '${profile}' is not supported.`);
  }
}

export class OpenAiImageProvider implements ImageProvider {
  public readonly name = "openai" as const;

  public constructor(private readonly client: OpenAI) {}

  public async generate(request: ProviderGenerateRequest): Promise<ProviderResult> {
    try {
      const size = mapAspectRatioToSize(request.aspectRatio);
      const quality = mapQualityProfile(request.qualityProfile);
      const response = await this.client.images.generate({
        model: request.modelId,
        prompt: request.prompt,
        ...(size ? { size } : {}),
        ...(quality ? { quality } : {}),
      }, request.signal ? { signal: request.signal } : undefined);

      const encoded = response.data?.[0]?.b64_json;
      if (!encoded) {
        throw new ImagegenError("upstream_unavailable", "OpenAI image response did not include image data.");
      }

      return {
        image: {
          mimeType: "image/png",
          bytes: Buffer.from(encoded, "base64"),
        },
        warnings: [],
      };
    } catch (error) {
      throw normalizeOpenAiError(error);
    }
  }

  public async edit(request: ProviderEditRequest): Promise<ProviderResult> {
    try {
      const size = mapAspectRatioToEditSize(request.aspectRatio);
      const quality = mapQualityProfile(request.qualityProfile);
      const files = [
        new File([Uint8Array.from(request.baseImage.bytes)], "base.png", { type: request.baseImage.mimeType }),
        ...request.referenceImages.map(
          (reference, index) =>
            new File([Uint8Array.from(reference.bytes)], `reference-${index}.png`, { type: reference.mimeType }),
        ),
      ];
      const response = await this.client.images.edit({
        model: request.modelId,
        prompt: request.prompt,
        image: files,
        ...(size ? { size } : {}),
        ...(quality ? { quality } : {}),
      }, request.signal ? { signal: request.signal } : undefined);

      const encoded = response.data?.[0]?.b64_json;
      if (!encoded) {
        throw new ImagegenError("upstream_unavailable", "OpenAI image edit response did not include image data.");
      }

      return {
        image: {
          mimeType: "image/png",
          bytes: Buffer.from(encoded, "base64"),
        },
        warnings: [],
      };
    } catch (error) {
      throw normalizeOpenAiError(error);
    }
  }
}

function normalizeOpenAiError(error: unknown): ImagegenError {
  if (error instanceof ImagegenError) {
    return error;
  }

  if (error instanceof Error && error.name === "AbortError") {
    return new ImagegenError("cancelled", "Image request was cancelled.");
  }

  const status = typeof error === "object" && error && "status" in error ? Reflect.get(error, "status") : undefined;
  const code = typeof error === "object" && error && "code" in error ? Reflect.get(error, "code") : undefined;
  const message = error instanceof Error ? error.message : "OpenAI request failed.";

  if (status === 401) {
    return new ImagegenError("auth", "OpenAI authentication failed.");
  }
  if (status === 429) {
    return new ImagegenError("rate_limit", "OpenAI rate limit reached. Try again shortly.", { retryable: true });
  }
  if (code === "content_policy_violation" || (status === 400 && /content.?policy|safety|moderation/i.test(message))) {
    return new ImagegenError("content_policy", "The prompt was blocked by content policy. Try rephrasing.");
  }
  if (status === 400) {
    return new ImagegenError("invalid_input", `OpenAI rejected the request: ${message}`);
  }

  return new ImagegenError("upstream_unavailable", `OpenAI request failed: ${message}`, { retryable: true, cause: error });
}
