export const studioResourceUri = "ui://imagegen/studio.html";

export const toolDescriptions = {
  generate:
    "Generate a new image from a detailed prompt. Returns the created asset id and effective settings.",
  edit:
    "Edit an existing image asset using a prompt and an optional set of up to two reference assets. Returns a new immutable asset id.",
  listModels:
    "List enabled image models and their public capabilities.",
  listAssets:
    "List recent image assets for the studio app. App-only tool; hidden from the model-visible surface.",
  readAssetBytes:
    "Read a byte range from an existing asset as base64. App-only tool; hidden from the model-visible surface.",
  createUpload:
    "Create a streaming upload session for a new source image. App-only tool; hidden from the model-visible surface.",
  appendUploadChunk:
    "Append a base64-encoded byte chunk to an existing upload session. App-only tool; hidden from the model-visible surface.",
  finalizeUpload:
    "Finalize an upload session into a durable immutable asset. App-only tool; hidden from the model-visible surface.",
} as const;
