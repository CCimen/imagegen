import type { ImagegenErrorCode, ImagegenErrorShape } from "@imagegen/contracts";

export class ImagegenError extends Error implements ImagegenErrorShape {
  public readonly code: ImagegenErrorCode;
  public readonly retryable: boolean;
  public readonly details?: Record<string, string | number | boolean>;

  public constructor(
    code: ImagegenErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      details?: Record<string, string | number | boolean>;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = "ImagegenError";
    this.code = code;
    this.retryable = options?.retryable ?? false;
    if (options?.details) {
      this.details = options.details;
    }
  }
}

export function ensureImagegenError(error: unknown): ImagegenError {
  if (error instanceof ImagegenError) {
    return error;
  }

  return new ImagegenError("upstream_unavailable", "Unexpected server error.", {
    retryable: true,
    cause: error,
  });
}
