export interface AssetIdentifier {
  assetId: string;
}

export interface StudioModelContextPayload {
  content: [{ type: "text"; text: string }];
  structuredContent: {
    selectedAssetId: string | null;
    baseAssetId: string | null;
    referenceAssetIds: string[];
    recentAssetIds: string[];
    mode: "generate" | "edit";
  };
}

export function buildStudioModelContext(input: {
  mode: "generate" | "edit";
  selectedAssetId: string | null;
  baseAssetId: string | null;
  referenceAssetIds: string[];
  assets: AssetIdentifier[];
}): StudioModelContextPayload {
  const recentAssetIds = input.assets.slice(0, 12).map((asset) => asset.assetId);
  const contextLines = [
    "imagegen studio",
    `Mode: ${input.mode}`,
    `Selected asset: ${input.selectedAssetId ?? "none"}`,
    `Base asset: ${input.baseAssetId ?? "none"}`,
    `Reference assets: ${input.referenceAssetIds.length > 0 ? input.referenceAssetIds.join(", ") : "none"}`,
    `Known asset ids: ${recentAssetIds.join(", ") || "none"}`,
  ];

  return {
    content: [{ type: "text", text: contextLines.join("\n") }],
    structuredContent: {
      selectedAssetId: input.selectedAssetId,
      baseAssetId: input.baseAssetId,
      referenceAssetIds: input.referenceAssetIds,
      recentAssetIds,
      mode: input.mode,
    },
  };
}

export function toggleReferenceAsset(current: string[], assetId: string, limit = 2): string[] {
  if (limit < 1) {
    return [];
  }

  if (current.includes(assetId)) {
    return current.filter((value) => value !== assetId);
  }

  if (current.length >= limit) {
    return [...current.slice(current.length - limit + 1), assetId];
  }

  return [...current, assetId];
}
