export const errorCodes = [
  "auth",
  "rate_limit",
  "invalid_input",
  "content_policy",
  "safety_block",
  "unsupported_option",
  "upstream_unavailable",
  "upload_expired",
  "asset_not_found",
  "storage_failure",
  "cancelled",
] as const;

export type ImagegenErrorCode = (typeof errorCodes)[number];

export interface ImagegenErrorShape {
  code: ImagegenErrorCode;
  message: string;
  retryable: boolean;
  details?: Record<string, string | number | boolean>;
}
