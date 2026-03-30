import { describe, expect, it } from "vitest";

import { buildStudioModelContext, toggleReferenceAsset } from "../src/studio-state.js";

describe("studio-state", () => {
  it("builds model context with recent asset ids and readable text", () => {
    const payload = buildStudioModelContext({
      mode: "edit",
      selectedAssetId: "asset-selected",
      baseAssetId: "asset-base",
      referenceAssetIds: ["asset-ref-1", "asset-ref-2"],
      assets: Array.from({ length: 14 }, (_, index) => ({ assetId: `asset-${index}` })),
    });

    expect(payload.structuredContent).toEqual({
      selectedAssetId: "asset-selected",
      baseAssetId: "asset-base",
      referenceAssetIds: ["asset-ref-1", "asset-ref-2"],
      recentAssetIds: Array.from({ length: 12 }, (_, index) => `asset-${index}`),
      mode: "edit",
    });
    expect(payload.content[0].text).toContain("Mode: edit");
    expect(payload.content[0].text).toContain("Selected asset: asset-selected");
    expect(payload.content[0].text).toContain("Known asset ids: asset-0, asset-1");
  });

  it("toggles reference asset selection with a hard cap", () => {
    expect(toggleReferenceAsset([], "a")).toEqual(["a"]);
    expect(toggleReferenceAsset(["a"], "a")).toEqual([]);
    expect(toggleReferenceAsset(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleReferenceAsset(["a", "b"], "c")).toEqual(["b", "c"]);
  });
});
