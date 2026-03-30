import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import {
  publicAspectRatios,
  publicQualityProfiles,
  type PublicAspectRatio,
  type PublicQualityProfile,
} from "@imagegen/contracts";
import { useApp, useDocumentTheme, useHostStyles, type App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps/react";

import "./styles/app.css";
import { buildStudioModelContext, toggleReferenceAsset } from "./studio-state.js";

type ProviderName = "openai" | "google";
type GenerationKind = "generate" | "edit" | "upload";

interface PublicModelCapability {
  id: string;
  label: string;
  provider: ProviderName;
  supportsGeneration: boolean;
  supportsEditing: boolean;
  publicAspectRatios: PublicAspectRatio[];
  publicQualityProfiles: PublicQualityProfile[];
  notes: string[];
}

interface AssetListItem {
  schemaVersion: 1;
  assetId: string;
  contentHash: string;
  sourceType: "generated" | "uploaded";
  generationKind: GenerationKind;
  provider?: ProviderName;
  model?: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  promptPreview?: string;
  parentAssetIds: string[];
  createdAt: string;
  resolvedSettings?: {
    model: string;
    provider: ProviderName;
    aspectRatio?: string;
    qualityProfile?: string;
    providerImageSize?: string;
    warnings: string[];
  };
}

interface ToolResult {
  assetId: string;
  provider: ProviderName;
  model: string;
  generationKind: GenerationKind;
  effectiveSettings: {
    aspectRatio?: string;
    qualityProfile?: string;
    providerImageSize?: string;
  };
  warnings: string[];
  durationMs: number;
  createdAt: string;
  parentAssetIds: string[];
}

interface UploadSessionResult {
  uploadId: string;
  mimeType: string;
  totalBytes: number;
  receivedBytes: number;
  expiresAt: string;
}

interface ListModelsOutput {
  defaultModel: string;
  models: PublicModelCapability[];
}

interface ListAssetsOutput {
  total: number;
  items: AssetListItem[];
}

interface ReadAssetBytesOutput {
  assetId: string;
  mimeType: string;
  bytes: string;
  offset: number;
  byteCount: number;
  totalBytes: number;
  hasMore: boolean;
}

function ImagegenStudio() {
  const [hostContext, setHostContext] = useState<McpUiHostContext | null>(null);
  const [models, setModels] = useState<PublicModelCapability[]>([]);
  const [defaultModel, setDefaultModel] = useState<string>("");
  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [baseAssetId, setBaseAssetId] = useState<string | null>(null);
  const [referenceAssetIds, setReferenceAssetIds] = useState<string[]>([]);
  const [mode, setMode] = useState<"generate" | "edit">("generate");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<PublicAspectRatio>("1:1");
  const [qualityProfile, setQualityProfile] = useState<PublicQualityProfile>("standard");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMimeType, setPreviewMimeType] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("Studio ready");
  const [lastResult, setLastResult] = useState<ToolResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { app, isConnected, error } = useApp({
    appInfo: { name: "imagegen-studio", version: "0.1.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      setHostContext(createdApp.getHostContext() ?? null);
      createdApp.onhostcontextchanged = (context) => {
        setHostContext((previous) => ({ ...(previous ?? {}), ...context }));
      };
      createdApp.ontoolinput = (params) => {
        const args = params.arguments as Record<string, unknown> | undefined;
        if (!args) return;
        if (typeof args.prompt === "string" && args.prompt) setPrompt(args.prompt);
        if (typeof args.model === "string" && args.model) setModel(args.model);
        if (typeof args.aspect_ratio === "string") setAspectRatio(args.aspect_ratio as PublicAspectRatio);
        if (typeof args.quality_profile === "string") setQualityProfile(args.quality_profile as PublicQualityProfile);
        setStatusMessage("Tool input received — settings applied");
      };
      createdApp.ontoolresult = (result) => {
        const structured = result.structuredContent as Partial<ToolResult> | undefined;
        if (structured?.assetId) {
          setLastResult(structured as ToolResult);
          setSelectedAssetId(structured.assetId);
          setStatusMessage(`Asset ${structured.assetId} ready`);
          void refreshAssets(createdApp, structured.assetId);
        } else {
          setStatusMessage("Tool result received — refreshing assets");
          void refreshAssets(createdApp);
        }
        setBusy(null);
      };
      createdApp.ontoolcancelled = (params) => {
        setBusy(null);
        setStatusMessage(params.reason ? `Cancelled: ${params.reason}` : "Cancelled");
      };
    },
  });

  useHostStyles(app, app?.getHostContext());
  const theme = useDocumentTheme();

  useEffect(() => {
    if (!isConnected || !app) return;

    void (async () => {
      await refreshModels(app);
      await refreshAssets(app);
    })();
  }, [app, isConnected]);

  useEffect(() => {
    if (!app || !selectedAssetId) {
      setPreviewUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      setPreviewMimeType(null);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;

    void (async () => {
      try {
        const { url, mimeType } = await readAssetObjectUrl(app, selectedAssetId);
        objectUrl = url;
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        setPreviewUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return url;
        });
        setPreviewMimeType(mimeType);
      } catch (readError) {
        if (!active) return;
        setErrorMessage(toErrorMessage(readError));
      }
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [app, selectedAssetId]);

  useEffect(() => {
    if (!app || !isConnected) return;
    void app.updateModelContext(
      buildStudioModelContext({
        mode,
        selectedAssetId,
        baseAssetId,
        referenceAssetIds,
        assets,
      }),
    );
  }, [app, assets, baseAssetId, isConnected, mode, referenceAssetIds, selectedAssetId]);

  const selectedAsset = useMemo(
    () => assets.find((asset) => asset.assetId === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  const canEdit = mode === "edit" && Boolean(baseAssetId) && prompt.trim().length > 0;
  const canGenerate = mode === "generate" && prompt.trim().length > 0;

  const viewMode = useMemo(() => {
    if (assets.length === 0 && !previewUrl && !busy) return "empty" as const;
    return "hero" as const;
  }, [assets.length, previewUrl, busy]);

  const hasMultipleModels = models.length > 1;
  const alternateProvider = useMemo(() => {
    const currentModel = models.find((m) => m.id === model) ?? models.find((m) => m.id === defaultModel);
    if (!currentModel) return null;
    const alt = models.find((m) => m.provider !== currentModel.provider && m.supportsGeneration);
    return alt ?? null;
  }, [models, model, defaultModel]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const thumbnailCache = useRef<Map<string, string>>(new Map());

  async function refreshModels(activeApp: App) {
    try {
      const result = await callWithRetry(activeApp, "imagegen_list_models", {});
      if (result.isError) throw new Error(extractToolError(result));
      const structured = result.structuredContent as unknown as ListModelsOutput | undefined;
      if (!structured?.models) return;
      setModels(structured.models);
      setDefaultModel(structured.defaultModel);
      setModel((current) => current || structured.defaultModel);
    } catch (loadError) {
      setErrorMessage(toErrorMessage(loadError));
    }
  }

  async function refreshAssets(activeApp: App, preferredAssetId?: string) {
    try {
      const result = await callWithRetry(activeApp, "imagegen_list_assets", { limit: 30, offset: 0 });
      if (result.isError) throw new Error(extractToolError(result));
      const structured = result.structuredContent as unknown as ListAssetsOutput | undefined;
      if (!structured?.items) return;
      setAssets(structured.items);
      setSelectedAssetId((current) => preferredAssetId ?? current ?? structured.items[0]?.assetId ?? null);
      setBaseAssetId((current) => current ?? structured.items[0]?.assetId ?? null);
    } catch (loadError) {
      setErrorMessage(toErrorMessage(loadError));
    }
  }

  async function handleGenerateOrEdit() {
    if (!app) return;
    setErrorMessage(null);

    try {
      if (mode === "generate") {
        if (!canGenerate) return;
        setBusy("Generating image");
        const result = await app.callServerTool({
          name: "imagegen_generate",
          arguments: {
            prompt,
            model: model || undefined,
            aspect_ratio: aspectRatio,
            quality_profile: qualityProfile,
          },
        });
        if (result.isError) throw new Error(extractToolError(result));
        const structured = result.structuredContent as unknown as ToolResult | undefined;
        if (structured?.assetId) {
          setLastResult(structured as ToolResult);
          setStatusMessage(`Generated asset ${structured.assetId}`);
          await refreshAssets(app, structured.assetId);
        } else {
          setStatusMessage("Image generated — refreshing assets");
          await refreshAssets(app);
        }
      } else {
        if (!canEdit || !baseAssetId) return;
        setBusy("Editing image");
        const result = await app.callServerTool({
          name: "imagegen_edit",
          arguments: {
            prompt,
            base_asset_id: baseAssetId,
            reference_asset_ids: referenceAssetIds,
            model: model || undefined,
            aspect_ratio: aspectRatio,
            quality_profile: qualityProfile,
          },
        });
        if (result.isError) throw new Error(extractToolError(result));
        const structured = result.structuredContent as unknown as ToolResult | undefined;
        if (structured?.assetId) {
          setLastResult(structured as ToolResult);
          setStatusMessage(`Edited asset ${structured.assetId}`);
          await refreshAssets(app, structured.assetId);
        } else {
          setStatusMessage("Image edited — refreshing assets");
          await refreshAssets(app);
        }
      }
    } catch (submitError) {
      setErrorMessage(toErrorMessage(submitError));
    } finally {
      setBusy(null);
    }
  }

  async function handleUploadFile(file: File) {
    if (!app) return;
    setBusy(`Uploading ${file.name}`);
    setErrorMessage(null);

    try {
      const created = await app.callServerTool({
        name: "imagegen_create_upload",
        arguments: {
          mime_type: file.type,
          filename: file.name,
          total_bytes: file.size,
        },
      });
      if (created.isError) throw new Error(extractToolError(created));
      const uploadSession = created.structuredContent as unknown as UploadSessionResult | undefined;
      if (!uploadSession?.uploadId) throw new Error("Upload session could not be created. The host may not support structuredContent forwarding.");

      const chunkSize = 256 * 1024;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let offset = 0;
      let currentUpload = uploadSession;

      while (offset < bytes.byteLength) {
        const next = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.byteLength));
        const chunk = toBase64(next);
        const appended = await app.callServerTool({
          name: "imagegen_append_upload_chunk",
          arguments: {
            upload_id: currentUpload.uploadId,
            offset,
            bytes: chunk,
          },
        });
        if (appended.isError) throw new Error(extractToolError(appended));
        const appendResult = appended.structuredContent as unknown as UploadSessionResult | undefined;
        if (appendResult) currentUpload = appendResult;
        offset += next.byteLength;
        setStatusMessage(`Upload ${offset}/${bytes.byteLength} bytes`);
      }

      const finalized = await app.callServerTool({
        name: "imagegen_finalize_upload",
        arguments: {
          upload_id: currentUpload.uploadId,
        },
      });
      if (finalized.isError) throw new Error(extractToolError(finalized));
      const structured = finalized.structuredContent as unknown as ToolResult | undefined;
      if (structured?.assetId) {
        setLastResult(structured as ToolResult);
        setStatusMessage(`Uploaded asset ${structured.assetId}`);
        await refreshAssets(app, structured.assetId);
      } else {
        setStatusMessage("Upload completed — refreshing assets");
        await refreshAssets(app);
      }
    } catch (uploadError) {
      setErrorMessage(toErrorMessage(uploadError));
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleDisplayMode() {
    if (!app || !hostContext?.availableDisplayModes) return;
    const nextMode = hostContext.displayMode === "fullscreen" ? "inline" : "fullscreen";
    if (!hostContext.availableDisplayModes.includes(nextMode)) return;

    try {
      const result = await app.requestDisplayMode({ mode: nextMode });
      setHostContext((previous) => (previous ? { ...previous, displayMode: result.mode } : previous));
    } catch (displayError) {
      setErrorMessage(toErrorMessage(displayError));
    }
  }

  function toggleReference(assetId: string) {
    setReferenceAssetIds((current) => toggleReferenceAsset(current, assetId));
  }

  function handleEditClick() {
    if (!selectedAssetId) return;
    setMode("edit");
    setBaseAssetId(selectedAssetId);
    promptRef.current?.focus();
  }

  async function handleCopyToClipboard() {
    if (!previewUrl) return;
    try {
      const response = await fetch(previewUrl);
      const blob = await response.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      setStatusMessage("Copied to clipboard");
    } catch {
      setErrorMessage("Failed to copy image to clipboard");
    }
  }

  async function handleDownload() {
    if (!previewUrl || !selectedAsset) return;
    try {
      const a = document.createElement("a");
      a.href = previewUrl;
      a.download = `${selectedAsset.assetId}.${selectedAsset.mimeType.split("/")[1] ?? "png"}`;
      a.click();
      setStatusMessage("Download started");
    } catch {
      setErrorMessage("Failed to download image");
    }
  }

  function handlePromptKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void handleGenerateOrEdit();
    }
  }

  async function handleTryWithModel(altModelId: string) {
    if (!app || !prompt.trim()) return;
    setErrorMessage(null);
    setBusy(`Trying with ${altModelId}`);
    try {
      const result = await app.callServerTool({
        name: "imagegen_generate",
        arguments: { prompt, model: altModelId, aspect_ratio: aspectRatio, quality_profile: qualityProfile },
      });
      if (result.isError) throw new Error(extractToolError(result));
      const structured = result.structuredContent as unknown as ToolResult | undefined;
      if (structured?.assetId) {
        setLastResult(structured as ToolResult);
        setStatusMessage(`Generated with ${altModelId}`);
        await refreshAssets(app, structured.assetId);
      } else {
        await refreshAssets(app);
      }
    } catch (err) {
      setErrorMessage(toErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (error) {
    return <FatalState message={error.message} />;
  }

  if (!isConnected || !app) {
    return <LoadingState />;
  }

  return (
    <div className={`studio studio--${theme} studio--${viewMode}`}>
      {/* Hidden file input for uploads */}
      <input
        ref={fileInputRef}
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void handleUploadFile(file);
            event.currentTarget.value = "";
          }
        }}
        type="file"
      />

      {viewMode === "empty" ? (
        /* ── EMPTY STATE: centered prompt ──────────────────── */
        <main className="empty-state">
          <h1 className="wordmark">imagegen</h1>
          <div className="empty-state__form">
            <textarea
              ref={promptRef}
              className="prompt-input"
              placeholder="Describe the image you want to create..."
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={handlePromptKeyDown}
              rows={3}
            />
            <div className="aspect-chips">
              {publicAspectRatios.map((ratio: PublicAspectRatio) => (
                <button
                  key={ratio}
                  className={`aspect-chip${aspectRatio === ratio ? " is-active" : ""}`}
                  onClick={() => setAspectRatio(ratio)}
                  type="button"
                >
                  {ratio}
                </button>
              ))}
            </div>
            <button
              className={`primary-button${busy ? " is-busy" : ""}`}
              disabled={Boolean(busy) || !prompt.trim()}
              onClick={() => { setMode("generate"); void handleGenerateOrEdit(); }}
              type="button"
            >
              {busy ?? "Generate image"}
            </button>
            <details className="advanced-disclosure">
              <summary>Advanced options</summary>
              <div className="advanced-fields">
                {hasMultipleModels ? (
                  <label className="field">
                    <span>Model</span>
                    <select onChange={(event) => setModel(event.target.value)} value={model}>
                      {models.map((item) => (
                        <option key={item.id} value={item.id}>{item.label}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="field">
                  <span>Quality</span>
                  <select onChange={(event) => setQualityProfile(event.target.value as PublicQualityProfile)} value={qualityProfile}>
                    {publicQualityProfiles.map((q: PublicQualityProfile) => (
                      <option key={q} value={q}>{q}</option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
          </div>
          {errorMessage ? <p className="inspector__error" aria-live="assertive">{errorMessage}</p> : null}
        </main>
      ) : (
        /* ── HERO STATE: image + actions + prompt ──────────── */
        <main className="hero-state">
          <header className="masthead">
            <h1 className="wordmark">imagegen</h1>
            <div className="masthead__actions">
              {hostContext?.availableDisplayModes?.includes("fullscreen") ? (
                <button className="icon-button" onClick={handleToggleDisplayMode} type="button" title={hostContext.displayMode === "fullscreen" ? "Inline" : "Fullscreen"}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
              ) : null}
              <button className="icon-button" onClick={() => setSettingsOpen((s) => !s)} type="button" title="Settings">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.5"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
              </button>
            </div>
          </header>

          {/* Canvas */}
          <div className="canvas__frame">
            {busy && !previewUrl ? (
              <div className="canvas__generating">
                <div className={`generating-placeholder generating-placeholder--${aspectRatio.replace(":", "x")}`} />
                <p>{busy}</p>
              </div>
            ) : previewUrl ? (
              <img
                key={previewUrl}
                alt={`AI Generated: ${selectedAsset?.promptPreview ?? "image"}`}
                className="canvas__image"
                src={previewUrl}
              />
            ) : (
              <div className="canvas__empty">
                <p className="muted">No preview</p>
              </div>
            )}
          </div>

          {/* Asset strip */}
          {assets.length > 1 ? (
            <div className="asset-strip">
              {assets.map((asset) => (
                <AssetThumb
                  key={asset.assetId}
                  asset={asset}
                  isSelected={asset.assetId === selectedAssetId}
                  app={app}
                  cache={thumbnailCache}
                  onClick={() => setSelectedAssetId(asset.assetId)}
                />
              ))}
            </div>
          ) : null}

          {/* Action bar */}
          <div className="action-bar">
            <button className="action-button" onClick={() => { setMode("generate"); void handleGenerateOrEdit(); }} disabled={Boolean(busy) || !prompt.trim()} type="button" title="Regenerate">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M1 8a7 7 0 0 1 13-3.5M15 8a7 7 0 0 1-13 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M14 1v4h-4M2 15v-4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span>Regen</span>
            </button>
            <button className="action-button" onClick={() => void handleCopyToClipboard()} disabled={!previewUrl} type="button" title="Copy to clipboard">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" stroke="currentColor" strokeWidth="1.5"/></svg>
              <span>Copy</span>
            </button>
            <button className="action-button" onClick={handleEditClick} disabled={!selectedAssetId} type="button" title="Edit this image">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M11.5 1.5l3 3L5 14H2v-3L11.5 1.5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg>
              <span>Edit</span>
            </button>
            <button className="action-button" onClick={() => void handleDownload()} disabled={!previewUrl} type="button" title="Download">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 2v9M4 8l4 4 4-4M2 14h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span>Save</span>
            </button>
            {hasMultipleModels ? (
              <div className="model-picker-wrap">
                <button className="model-chip" onClick={() => setModelPickerOpen((o) => !o)} type="button" title="Switch model">
                  {(models.find((m) => m.id === model) ?? models.find((m) => m.id === defaultModel))?.label ?? (model || defaultModel)}
                </button>
                {modelPickerOpen ? (
                  <div className="model-picker">
                    {models.map((m) => (
                      <button
                        key={m.id}
                        className={`model-picker__option${m.id === (model || defaultModel) ? " is-active" : ""}`}
                        onClick={() => { setModel(m.id); setModelPickerOpen(false); }}
                        type="button"
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {alternateProvider ? (
              <button
                className="action-button action-button--try"
                onClick={() => void handleTryWithModel(alternateProvider.id)}
                disabled={Boolean(busy) || !prompt.trim()}
                type="button"
                title={`Generate with ${alternateProvider.label}`}
              >
                <span>Try {alternateProvider.provider === "google" ? "Gemini" : "GPT"}</span>
              </button>
            ) : null}
            <button className="action-button action-button--ghost" onClick={() => fileInputRef.current?.click()} type="button" title="Upload source">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 10V2M4 6l4-4 4 4M2 14h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span>Upload</span>
            </button>
          </div>

          {/* Settings panel (collapsible) */}
          {settingsOpen ? (
            <div className="settings-panel">
              {hasMultipleModels ? (
                <label className="field">
                  <span>Model</span>
                  <select onChange={(event) => setModel(event.target.value)} value={model}>
                    {models.map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="field-row">
                <label className="field">
                  <span>Aspect</span>
                  <select onChange={(event) => setAspectRatio(event.target.value as PublicAspectRatio)} value={aspectRatio}>
                    {publicAspectRatios.map((ratio: PublicAspectRatio) => (
                      <option key={ratio} value={ratio}>{ratio}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Quality</span>
                  <select onChange={(event) => setQualityProfile(event.target.value as PublicQualityProfile)} value={qualityProfile}>
                    {publicQualityProfiles.map((q: PublicQualityProfile) => (
                      <option key={q} value={q}>{q}</option>
                    ))}
                  </select>
                </label>
              </div>
              {mode === "edit" && baseAssetId ? (
                <div className="edit-summary">
                  <span className="field-label">Editing asset {baseAssetId.slice(0, 8)}...</span>
                  <button className="ghost-button" onClick={() => { setMode("generate"); setBaseAssetId(null); }} type="button">Clear</button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Prompt bar */}
          <div className="prompt-bar">
            <textarea
              ref={promptRef}
              className="prompt-bar__input"
              placeholder={mode === "edit" ? "Describe what to change..." : "Refine prompt or describe a new image..."}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={handlePromptKeyDown}
              rows={1}
              onFocus={(event) => { event.currentTarget.rows = 3; }}
              onBlur={(event) => { if (!event.currentTarget.value.trim()) event.currentTarget.rows = 1; }}
            />
            <button
              className="prompt-bar__submit"
              disabled={Boolean(busy) || !prompt.trim()}
              onClick={() => void handleGenerateOrEdit()}
              type="button"
              title="Submit (Cmd+Enter)"
            >
              {busy ? (
                <span className="loading-dots"><span /><span /><span /></span>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 8h12M10 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
              )}
            </button>
          </div>

          {/* Status */}
          <div className="status-bar">
            <p className="inspector__status" aria-live="polite">{statusMessage}</p>
            {errorMessage ? <p className="inspector__error" aria-live="assertive">{errorMessage}</p> : null}
          </div>
        </main>
      )}
    </div>
  );
}

/**
 * Throttled thumbnail loading queue.
 * Only loads 2 thumbnails at a time to avoid flooding the host with requests.
 * Prioritizes the most recently requested (visible) thumbnails.
 */
const thumbQueue = {
  pending: new Set<string>(),
  active: 0,
  maxConcurrent: 2,
  callbacks: new Map<string, (url: string | null) => void>(),

  enqueue(assetId: string, app: App, cache: Map<string, string>, onLoaded: (url: string | null) => void) {
    const cached = cache.get(assetId);
    if (cached) { onLoaded(cached); return; }
    if (this.pending.has(assetId)) { this.callbacks.set(assetId, onLoaded); return; }
    this.pending.add(assetId);
    this.callbacks.set(assetId, onLoaded);
    this.drain(app, cache);
  },

  cancel(assetId: string) {
    this.pending.delete(assetId);
    this.callbacks.delete(assetId);
  },

  async drain(app: App, cache: Map<string, string>) {
    if (this.active >= this.maxConcurrent) return;
    const next = [...this.pending].find((id) => !cache.has(id));
    if (!next) return;
    this.pending.delete(next);
    this.active++;
    try {
      const { url } = await readAssetObjectUrl(app, next);
      cache.set(next, url);
      this.callbacks.get(next)?.(url);
    } catch {
      this.callbacks.get(next)?.(null);
    } finally {
      this.callbacks.delete(next);
      this.active--;
      this.drain(app, cache);
    }
  },
};

function AssetThumb(props: {
  asset: AssetListItem;
  isSelected: boolean;
  app: App;
  cache: React.RefObject<Map<string, string>>;
  onClick: () => void;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(
    () => props.cache.current.get(props.asset.assetId) ?? null,
  );
  const ref = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (thumbUrl) return;
    const el = ref.current;
    if (!el) return;
    const assetId = props.asset.assetId;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        observer.disconnect();
        thumbQueue.enqueue(assetId, props.app, props.cache.current, (url) => {
          if (url) setThumbUrl(url);
        });
      },
      { threshold: 0.1 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      thumbQueue.cancel(assetId);
    };
  }, [props.app, props.asset.assetId, props.cache, thumbUrl]);

  return (
    <button
      ref={ref}
      className={`asset-thumb${props.isSelected ? " is-selected" : ""}`}
      onClick={props.onClick}
      type="button"
      title={props.asset.promptPreview ?? props.asset.generationKind}
    >
      {thumbUrl ? (
        <img src={thumbUrl} alt="" className="asset-thumb__img" />
      ) : (
        <span className="asset-thumb__label">{props.asset.generationKind.charAt(0).toUpperCase()}</span>
      )}
    </button>
  );
}

function MetaRow(props: { label: string; value: string }) {
  return (
    <>
      <dt>{props.label}</dt>
      <dd>{props.value}</dd>
    </>
  );
}

function LoadingState() {
  return (
    <div className="state-screen">
      <p className="eyebrow">imagegen</p>
      <h1>Connecting studio</h1>
      <p>Waiting for the host handshake and current tool context.</p>
      <div className="loading-dots">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function FatalState(props: { message: string }) {
  return (
    <div className="state-screen">
      <p className="eyebrow">imagegen</p>
      <h1>Connection failed</h1>
      <p>{props.message}</p>
    </div>
  );
}

async function readAssetObjectUrl(app: App, assetId: string): Promise<{ url: string; mimeType: string }> {
  const chunks: Uint8Array[] = [];
  let mimeType = "image/png";
  let offset = 0;

  while (true) {
    const response = await callWithRetry(app, "imagegen_read_asset_bytes", {
      asset_id: assetId,
      offset,
      byte_count: 524288,
    });
    if (response.isError) throw new Error(extractToolError(response));
    const structured = response.structuredContent as unknown as ReadAssetBytesOutput | undefined;
    if (!structured?.bytes) throw new Error("Asset byte read returned no data");
    mimeType = structured.mimeType;
    const chunk = base64ToBytes(structured.bytes);
    chunks.push(chunk);
    offset += structured.byteCount;
    if (!structured.hasMore) break;
  }

  const blobParts = chunks.map((chunk) => new Uint8Array(chunk));
  const blob = new Blob(blobParts, { type: mimeType });
  return {
    url: URL.createObjectURL(blob),
    mimeType,
  };
}

function extractToolError(result: { content?: Array<{ type?: string; text?: string }> }): string {
  return result.content?.find((item) => item.type === "text")?.text ?? "Unknown tool error";
}

async function callWithRetry(
  app: App,
  name: string,
  args: Record<string, unknown>,
  retries = 2,
  delayMs = 1000,
): Promise<ReturnType<App["callServerTool"]> extends Promise<infer R> ? R : never> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const result = await app.callServerTool({ name, arguments: args });
    const errorText = result.isError ? extractToolError(result) : "";
    if (result.isError && /rate.?limit|429|too many/i.test(errorText) && attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
      continue;
    }
    return result;
  }
  return app.callServerTool({ name, arguments: args });
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    const text = JSON.stringify(error);
    if (text.includes("structuredContent")) return "The host did not return structured data. Some studio features may be unavailable.";
    return text;
  } catch {
    return String(error);
  }
}

function base64ToBytes(input: string): Uint8Array {
  const binary = window.atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return window.btoa(binary);
}

function formatDate(isoString: string): string {
  return new Date(isoString).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing root element.");
}

createRoot(root).render(<ImagegenStudio />);
