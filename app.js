import { analyzeImage } from "./src/engine/analyzeImage.js";
import { generateGeminiSvg } from "./src/engine/geminiSvg.js";

(function () {
  const PAPER_PRESETS = {
    "letter-portrait": { label: "Letter Portrait", widthIn: 8.5, heightIn: 11 },
    "letter-landscape": { label: "Letter Landscape", widthIn: 11, heightIn: 8.5 },
    "a4-portrait": { label: "A4 Portrait", widthIn: 8.27, heightIn: 11.69 },
    "a4-landscape": { label: "A4 Landscape", widthIn: 11.69, heightIn: 8.27 },
    "square-study": { label: "Square Study", widthIn: 10, heightIn: 10 },
  };

  const DEFAULT_STUDY = buildDemoStudy();
  const EMPTY_STUDY = buildEmptyStudy();
  const DEMO_REFERENCE = {
    label: "reflection clouds.jpg",
    width: 341,
    height: 512,
    dataUrl: "/reflection%20clouds.jpg",
  };
  const DEMO_STUDY_URL = "/demo-study.json";
  const DEMO_STRUCTURE_IMAGE = "/demo-output.png";
  const PAINTWISE_PROMPT_PRESET = {
    version: "paintwise-svg-v1",
    label: "PaintWise Raw SVG Pipeline",
    family: "single-stage-svg",
    source: "src/engine/geminiSvg.js",
    notes:
      "Single-call raw SVG pipeline mirrored from PaintWise using the Gemini v1beta endpoint.",
  };

  const state = {
    activeTab: "structure",
    activeLayerId: 4,
    activeSurface: "structure",
    surfaceViewMode: "compare",
    referenceVisible: true,
    currentReferenceAsset: null,
    isAnalyzing: false,
    studyMode: "demo",
    controlsCollapsed: false,
    inspectorCollapsed: false,
    paperPresetKey: "letter-portrait",
    exportFormat: "svg",
    sourceKind: "idle",
    studyTitle: EMPTY_STUDY.title,
    studyDescription: EMPTY_STUDY.summary,
    engineStatus: "Ready for upload",
    canvas: cloneCanvas(EMPTY_STUDY.canvas),
    layers: cloneLayers(EMPTY_STUDY.layers),
    palette: clonePalette(EMPTY_STUDY.palette),
    analysis: cloneAnalysis(EMPTY_STUDY.analysis),
    reference: {
      label: "Upload a reference image",
      width: EMPTY_STUDY.canvas.width,
      height: EMPTY_STUDY.canvas.height,
      dataUrl: "",
    },
    workflowStage: "idle",
    workflowMessage:
      "Upload a reference to build a layered SVG study, or load the sample demo when you want to inspect a finished example.",
    lastError: "",
    serverAvailable: false,
    serverConfigured: false,
    serverModel: "gemini-3-flash-preview",
    serverSource: "",
    promptPreset: {
      version: "",
      label: "",
      family: "",
      source: "",
      notes: "",
    },
    pipeline: {
      draftsmanReady: false,
      painterReady: false,
      painterError: "",
    },
    toolMode: "navigate",
    gridEnabled: false,
    dragState: null,
    surfaces: {
      reference: makeSurfaceState(),
      structure: makeSurfaceState(),
    },
  };

  const els = {};
  let demoStudyCache = null;

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    if (!document.querySelector("#workspaceCanvas")) {
      return;
    }
    cacheElements();
    hydrateStaticIcons();
    bindEvents();
    if (shouldOpenDemoFromRoute()) {
      void loadDemo();
    } else {
      loadEmptyWorkspace();
    }
    syncServerHealth();
  }

  function shouldOpenDemoFromRoute() {
    const params = new URLSearchParams(window.location.search || "");
    const demoValue = (params.get("demo") || "").toLowerCase();
    return demoValue === "1" || demoValue === "true" || demoValue === "yes";
  }

  function cacheElements() {
    Object.assign(els, {
      sourceInput: document.querySelector("#sourceInput"),
      demoButton: document.querySelector("#demoButton"),
      uploadPhotoButton: document.querySelector("#uploadPhotoButton"),
      inspectorCard: document.querySelector("#inspectorCard"),
      inspectorToggleButton: document.querySelector("#inspectorToggleButton"),
      inspectorToggleLabel: document.querySelector("#inspectorToggleLabel"),
      headerToggleButton: document.querySelector("#headerToggleButton"),
      headerToggleLabel: document.querySelector("#headerToggleLabel"),
      workspaceControls: document.querySelector("#workspaceControls"),
      topbarStudyTitle: document.querySelector("#topbarStudyTitle"),
      topbarSummaryMeta: document.querySelector("#topbarSummaryMeta"),
      exportButton: document.querySelector("#exportButton"),
      exportFormat: document.querySelector("#exportFormat"),
      paperPreset: document.querySelector("#paperPreset"),
      studyTitle: document.querySelector("#studyTitle"),
      studyDescription: document.querySelector("#studyDescription"),
      referenceMode: document.querySelector("#referenceMode"),
      engineStatus: document.querySelector("#engineStatus"),
      referenceMeta: document.querySelector("#referenceMeta"),
      workflowHealth: document.querySelector("#workflowHealth"),
      workflowCopy: document.querySelector("#workflowCopy"),
      workflowCommand: document.querySelector("#workflowCommand"),
      workflowStepUpload: document.querySelector("#workflowStepUpload"),
      workflowStepLocal: document.querySelector("#workflowStepLocal"),
      workflowStepGemini: document.querySelector("#workflowStepGemini"),
      workspaceCanvas: document.querySelector("#workspaceCanvas"),
      structurePane: document.querySelector("#structurePane"),
      analysisPane: document.querySelector("#analysisPane"),
      structureTab: document.querySelector("#structureTab"),
      analysisTab: document.querySelector("#analysisTab"),
    });
  }

  function bindEvents() {
    els.demoButton?.addEventListener("click", () => {
      void loadDemo();
    });
    els.uploadPhotoButton?.addEventListener("click", openSourcePicker);
    els.inspectorToggleButton?.addEventListener("click", toggleInspectorCollapsed);
    els.headerToggleButton?.addEventListener("click", toggleControlsCollapsed);
    els.sourceInput?.addEventListener("change", handleSourceUpload);
    els.exportButton?.addEventListener("click", handleExport);
    els.exportFormat?.addEventListener("change", handleExportFormatChange);
    els.paperPreset?.addEventListener("change", handlePaperPresetChange);
    els.structureTab?.addEventListener("click", () => setActiveTab("structure"));
    els.analysisTab?.addEventListener("click", () => setActiveTab("analysis"));
    els.structurePane?.addEventListener("click", handleStructurePaneClick);
    els.workspaceCanvas?.addEventListener("click", handleWorkspaceClick);
    els.workspaceCanvas?.addEventListener("change", handleWorkspaceChange);
    els.workspaceCanvas?.addEventListener("pointerdown", handleWorkspacePointerDown);
    els.workspaceCanvas?.addEventListener("pointermove", handleWorkspaceHoverMove);
    els.workspaceCanvas?.addEventListener("pointerleave", handleWorkspacePointerLeave);
    window.addEventListener("pointermove", handleWorkspacePointerMove);
    window.addEventListener("pointerup", handleWorkspacePointerUp);
  }

  function updateWorkspaceRoute({ demo }) {
    if (!window.history || typeof window.history.replaceState !== "function") {
      return;
    }
    const url = new URL(window.location.href);
    if (demo) {
      url.searchParams.set("demo", "1");
    } else {
      url.searchParams.delete("demo");
    }
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }

  function hydrateStaticIcons() {
    document.querySelectorAll("[data-icon]").forEach((node) => {
      if (!node.innerHTML.trim()) {
        node.innerHTML = icon(node.dataset.icon);
      }
    });
  }

  async function loadDemo() {
    const study = await resolveDemoStudy();
    applyStudy(study);
    updateWorkspaceRoute({ demo: true });
    state.sourceKind = "demo";
    state.engineStatus = "Demo ready";
    state.reference = {
      label: DEMO_REFERENCE.label,
      width: DEMO_REFERENCE.width,
      height: DEMO_REFERENCE.height,
      dataUrl: DEMO_REFERENCE.dataUrl,
    };
    state.workflowStage = "demo";
    state.workflowMessage =
      "The demo pairs the real reflection-clouds reference with the sample study so you can inspect the grid, measurements, and paint-order logic before uploading your own image.";
    state.lastError = "";
    state.referenceVisible = true;
    state.surfaceViewMode = "compare";
    state.currentReferenceAsset = null;
    state.isAnalyzing = false;
    state.studyMode = "demo";
    state.controlsCollapsed = false;
    state.activeSurface = "structure";
    state.activeLayerId = study.layers.find((layer) => layer.id === 4)?.id || study.layers[0]?.id || 1;
    state.pipeline = {
      draftsmanReady: false,
      painterReady: false,
      painterError: "",
    };
    state.toolMode = "navigate";
    resetAllSurfaces();
    render();
  }

  function loadEmptyWorkspace() {
    const study = normalizeStudy(EMPTY_STUDY, DEFAULT_STUDY);
    applyStudy(study);
    updateWorkspaceRoute({ demo: false });
    state.sourceKind = "idle";
    state.engineStatus = "Ready for upload";
    state.reference = {
      label: "Upload a reference image",
      width: study.canvas.width,
      height: study.canvas.height,
      dataUrl: "",
    };
    state.workflowStage = "idle";
    state.workflowMessage =
      "Upload a reference to build a layered SVG study, or load the sample demo when you want to inspect a finished example.";
    state.lastError = "";
    state.referenceVisible = true;
    state.surfaceViewMode = "compare";
    state.currentReferenceAsset = null;
    state.isAnalyzing = false;
    state.studyMode = "pending";
    state.controlsCollapsed = false;
    state.activeSurface = "structure";
    state.activeLayerId = 1;
    state.pipeline = {
      draftsmanReady: false,
      painterReady: false,
      painterError: "",
    };
    state.toolMode = "navigate";
    resetAllSurfaces();
    render();
  }

  async function resolveDemoStudy() {
    if (demoStudyCache) {
      return normalizeStudy(demoStudyCache, DEFAULT_STUDY);
    }

    try {
      const response = await fetch(DEMO_STUDY_URL, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Demo study request failed with ${response.status}`);
      }
      const payload = await response.json();
      demoStudyCache = payload;
      return normalizeStudy(payload, DEFAULT_STUDY);
    } catch (error) {
      console.warn("[Paintscape] demo:load-fallback", cleanText(error?.message));
      return normalizeStudy(DEFAULT_STUDY, DEFAULT_STUDY);
    }
  }

  function handlePaperPresetChange(event) {
    state.paperPresetKey = event.target.value;
    render();
  }

  function openSourcePicker() {
    if (els.sourceInput) {
      els.sourceInput.click();
    }
  }

  function toggleInspectorCollapsed() {
    state.inspectorCollapsed = !state.inspectorCollapsed;
    renderHero();
  }

  function handleExportFormatChange(event) {
    state.exportFormat = event.target.value;
    render();
  }

  async function handleExport() {
    if (!hasRenderableStructure() || state.isAnalyzing) {
      return;
    }

    if (state.exportFormat === "svg") {
      exportSvg();
      return;
    }

    await exportRaster(state.exportFormat);
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    renderTabs();
  }

  function toggleReferenceVisibility() {
    if (!state.reference.dataUrl) {
      return;
    }

    setSurfaceViewMode(state.surfaceViewMode === "structure" ? "compare" : "structure");
  }

  function toggleControlsCollapsed() {
    state.controlsCollapsed = !state.controlsCollapsed;
    renderHero();
  }

  async function handleReanalyze() {
    if (!state.currentReferenceAsset || state.isAnalyzing) {
      return;
    }

    await analyzeReferenceAsset(state.currentReferenceAsset, { requestMode: "reanalyze" });
  }

  async function handleSourceUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const image = await loadImage(dataUrl);
      const analysisMetadata = analyzeUploadedImage(image);
      const palette = buildPaletteFromAnalysisMetadata(analysisMetadata);
      const colorAnalysis = buildLegacyColorAnalysisFromAnalysisMetadata(
        analysisMetadata,
        palette
      );
      updateWorkspaceRoute({ demo: false });
      await analyzeReferenceAsset(
        {
          label: file.name,
          filename: file.name,
          mimeType: file.type || "image/png",
          width: image.naturalWidth || image.width,
          height: image.naturalHeight || image.height,
          dataUrl,
          palette,
          colorAnalysis,
          analysisMetadata,
        },
        { requestMode: "upload" }
      );
    } catch (error) {
      console.error(error);
      state.engineStatus = "Upload failed";
      state.workflowStage = "fallback";
      state.workflowMessage =
        "Paintscape could not prepare the reference for analysis. Check the image and try the upload again.";
      state.lastError = cleanText(error?.message);
      render();
    } finally {
      event.target.value = "";
    }
  }

  async function analyzeReferenceAsset(asset, { requestMode }) {
    const pendingStudy = buildPendingStudy({
      file: { name: asset.filename },
      image: {
        naturalWidth: asset.width,
        naturalHeight: asset.height,
        width: asset.width,
        height: asset.height,
      },
      palette: asset.palette,
      colorAnalysis: asset.colorAnalysis,
    });

    state.isAnalyzing = true;
    state.currentReferenceAsset = { ...asset };
    state.sourceKind = "upload";
    state.reference = {
      label: asset.label,
      width: asset.width,
      height: asset.height,
      dataUrl: asset.dataUrl,
    };
    state.engineStatus =
      requestMode === "reanalyze" ? "Refreshing study" : "Reference captured";
    state.workflowStage = "local-ready";
    state.workflowMessage =
      requestMode === "reanalyze"
        ? "Paintscape is keeping the current structure visible while the raw SVG pipeline reruns on the same photo."
        : "The original image is locked in, the paper guides are aligned, and the right panel will stay in a waiting state until a real layer map arrives.";
    state.lastError = "";
    if (requestMode !== "reanalyze") {
      applyStudy(pendingStudy);
      state.studyMode = "pending";
      state.controlsCollapsed = true;
    }
    if (requestMode !== "reanalyze") {
      state.surfaceViewMode = "compare";
      state.referenceVisible = true;
      state.activeSurface = "reference";
      resetAllSurfaces();
    }
    state.activeLayerId = state.layers[0]?.id || 1;
    render();

    try {
      if (window.location.protocol === "file:") {
        state.engineStatus = "Server required";
        state.workflowStage = "needs-server";
        state.workflowMessage =
          "The reference is ready, but the layer study engine only runs when Paintscape is served through the local Node server.";
        render();
        return;
      }

      await syncServerHealth();
      if (!state.serverAvailable) {
        state.engineStatus = "Server unavailable";
        state.workflowStage = "needs-server";
        state.workflowMessage =
          "The reference is ready, but the local server is offline. Start the server to continue from local readback into the layer study passes.";
        render();
        return;
      }

      if (!state.serverConfigured) {
        state.engineStatus = "API key missing";
        state.workflowStage = "needs-key";
        state.workflowMessage =
          "Paintscape has the reference and local analysis, but the server-side study passes are paused until the server sees GEMINI_API_KEY.";
        render();
        return;
      }

      state.engineStatus =
        requestMode === "reanalyze" ? "Refreshing layer study" : "Layer study running";
      state.workflowStage = "analyzing";
      state.workflowMessage =
        requestMode === "reanalyze"
          ? "Paintscape is sending the photo through the raw SVG pipeline again. The previous structure stays visible until the refresh completes."
          : "Paintscape is preparing a single raw SVG composition from the photo. This panel stays neutral until the grouped layer study is real.";
      render();

      const progressLabel = (progress) => {
        if (!progress?.label) {
          return;
        }
        state.engineStatus = progress.label;
        state.workflowMessage = `PaintWise pipeline · ${progress.label}`;
        renderHero();
      };

      const result = await generateGeminiSvg("server-proxy", asset.dataUrl, asset.analysisMetadata, {
        model: state.serverModel || "gemini-3-flash-preview",
        force: requestMode === "reanalyze",
        onProgress: progressLabel,
      });

      const normalized = compositionToStudy(
        result?.composition,
        pendingStudy,
        asset.analysisMetadata,
        result?.warnings
      );
      applyStudy(normalized);
      state.promptPreset = normalizePromptPreset(PAINTWISE_PROMPT_PRESET, state.promptPreset);
      state.pipeline = normalizePipeline(
        {
          draftsmanReady: false,
          painterReady: true,
          painterError: Array.isArray(result?.warnings) ? result.warnings.join("; ") : "",
        },
        state.pipeline
      );
      state.studyMode = "ready";
      state.sourceKind = "upload";
      state.engineStatus =
        requestMode === "reanalyze" ? "Fresh study ready" : "Layer study ready";
      state.workflowStage = "ready";
      state.workflowMessage =
        requestMode === "reanalyze"
          ? "The current photo has been reprocessed through the PaintWise raw SVG pipeline. Compare the regenerated grouped layers against the reference and keep iterating if needed."
          : "The image has been decomposed into grouped SVG color layers. Use the layer list to walk the painting sequence, and click either panel to measure against your chosen paper size.";
      state.lastError = "";
      state.activeSurface = "structure";
      state.activeLayerId = normalized.layers[0]?.id || 1;
      resetAllSurfaces();
      render();
    } catch (error) {
      console.error(error);
      state.studyMode = requestMode === "reanalyze" ? state.studyMode : "pending";
      state.engineStatus = "Awaiting real study";
      state.workflowStage = "fallback";
      state.workflowMessage =
        "The layer study did not complete. The reference stays pinned, but the structure panel will remain honest about waiting instead of showing a fake SVG.";
      state.lastError = cleanText(error?.message);
      render();
    } finally {
      state.isAnalyzing = false;
      render();
    }
  }

  function applyStudy(study) {
    state.studyTitle = study.title;
    state.studyDescription = study.summary;
    state.canvas = cloneCanvas(study.canvas);
    state.layers = cloneLayers(study.layers);
    state.palette = clonePalette(study.palette);
    state.analysis = cloneAnalysis(study.analysis);
  }

  function debugLog(event, details) {
    if (details === undefined) {
      console.info(`[Paintscape] ${event}`);
      return;
    }
    console.info(`[Paintscape] ${event}`, details);
  }

  function debugWarn(event, details) {
    if (details === undefined) {
      console.warn(`[Paintscape] ${event}`);
      return;
    }
    console.warn(`[Paintscape] ${event}`, details);
  }

  async function requestDeconstruction(payload) {
    debugLog("request:start", {
      requestId: payload.requestId,
      mode: payload.requestMode,
      filename: payload.filename,
      width: payload.width,
      height: payload.height,
    });

    const response = await fetch("/api/deconstruct", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Paintscape-Request": payload.requestId || "",
      },
      body: JSON.stringify(payload),
    });

    let body = null;
    try {
      body = await response.json();
    } catch (error) {
      body = null;
    }

    if (!response.ok) {
      debugWarn("request:error", {
        requestId: payload.requestId,
        status: response.status,
        error: body?.error || "",
      });
      throw new Error(body?.error || `Layer study request failed with ${response.status}`);
    }

    debugLog("request:success", {
      requestId: payload.requestId,
      status: response.status,
      title: body?.title || "",
      painterReady: body?.pipeline?.painterReady,
      layerCount: Array.isArray(body?.layers) ? body.layers.length : 0,
      promptVersion: cleanText(body?.pipeline?.prompt?.version),
    });

    return body;
  }

  function createAnalysisRequestId(requestMode) {
    const mode = cleanText(requestMode) || "upload";
    const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return `${mode}-${globalThis.crypto.randomUUID()}`;
    }
    return `${mode}-${stamp}`;
  }

  async function syncServerHealth() {
    if (window.location.protocol === "file:") {
      state.serverAvailable = false;
      state.serverConfigured = false;
      state.serverSource = "";
      renderHero();
      return null;
    }

    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Health check failed with ${response.status}`);
      }

      const health = await response.json();
      state.serverAvailable = Boolean(health?.ok);
      state.serverConfigured = Boolean(health?.configured);
      state.serverModel = cleanText(health?.model) || state.serverModel;
      state.serverSource = cleanText(health?.source);
      state.promptPreset = normalizePromptPreset(
        {
          version: health?.promptVersion,
          label: health?.promptLabel,
          family: health?.promptFamily,
          source: health?.promptSource,
          notes: health?.promptNotes,
        },
        state.promptPreset
      );
      debugLog("health", {
        ok: state.serverAvailable,
        configured: state.serverConfigured,
        model: state.serverModel,
        source: state.serverSource,
        promptVersion: state.promptPreset.version,
        promptSource: state.promptPreset.source,
      });
      renderHero();
      return health;
    } catch (error) {
      state.serverAvailable = false;
      state.serverConfigured = false;
      state.serverSource = "";
      debugWarn("health:error", cleanText(error?.message) || "Health request failed.");
      renderHero();
      return null;
    }
  }

  function handleStructurePaneClick(event) {
    const action = event.target.closest("[data-structure-action]");
    if (action) {
      const type = action.dataset.structureAction;
      if (type === "show-all") {
        showAllLayers();
      }
      if (type === "hide-all") {
        hideAllLayers();
      }
      render();
      return;
    }

    const row = event.target.closest("[data-layer-id]");
    if (!row) {
      return;
    }

    const layerId = Number(row.dataset.layerId);
    const layerAction = event.target.closest("[data-layer-action]");
    if (!layerAction) {
      state.activeLayerId = layerId;
      render();
      return;
    }

    if (layerAction.dataset.layerAction === "toggle") {
      const layer = getLayer(layerId);
      if (layer) {
        layer.visible = !layer.visible;
      }
    }

    if (layerAction.dataset.layerAction === "isolate") {
      isolateLayer(layerId);
    }

    state.activeLayerId = layerId;
    render();
  }

  function handleWorkspaceChange(event) {
    const exportSelect = event.target.closest("[data-canvas-export-format]");
    if (!exportSelect) {
      return;
    }
    state.exportFormat = exportSelect.value;
    if (els.exportFormat) {
      els.exportFormat.value = state.exportFormat;
    }
  }

  function handleWorkspaceClick(event) {
    const viewToggle = event.target.closest("[data-canvas-view]");
    if (viewToggle) {
      setSurfaceViewMode(viewToggle.dataset.canvasView);
      return;
    }

    const action = event.target.closest("[data-canvas-action]");
    if (action) {
      const type = action.dataset.canvasAction;
      if (type === "browse-reference") {
        openSourcePicker();
        return;
      }
      if (type === "reanalyze-current") {
        handleReanalyze();
        return;
      }
      if (type === "save-current") {
        handleExport();
        return;
      }
      if (type === "navigate") {
        state.toolMode = "navigate";
        clearMeasureHoverPoints();
      }
      if (type === "measure") {
        state.toolMode = state.toolMode === "measure" ? "navigate" : "measure";
        clearMeasureHoverPoints();
      }
      if (type === "grid") {
        state.gridEnabled = !state.gridEnabled;
      }
      if (type === "zoom-in") {
        updateZoom(1.18);
      }
      if (type === "zoom-out") {
        updateZoom(1 / 1.18);
      }
      if (type === "fit") {
        resetSurface(state.activeSurface);
      }
      render();
      return;
    }

    const panel = event.target.closest("[data-surface-panel]");
    if (panel) {
      state.activeSurface = panel.dataset.surfacePanel;
    }

    const layerTarget = event.target.closest("[data-layer-id]");
    if (layerTarget) {
      state.activeLayerId = Number(layerTarget.dataset.layerId);
    }

    render();
  }

  function handleWorkspacePointerDown(event) {
    if (event.target.closest("[data-canvas-action]")) {
      return;
    }

    const surfacePanel = event.target.closest("[data-surface-panel]");
    if (!surfacePanel) {
      return;
    }

    const surfaceName = surfacePanel.dataset.surfacePanel;
    const svg = surfacePanel.querySelector("[data-surface-svg]");
    if (!svg) {
      return;
    }

    state.activeSurface = surfaceName;

    if (state.toolMode === "measure") {
      const point = getSurfacePoint(svg, event, surfaceName);
      if (!point) {
        return;
      }
      const measurementState = state.surfaces[surfaceName];
      measurementState.measurePoints =
        measurementState.measurePoints.length === 2
          ? [point]
          : [...measurementState.measurePoints, point];
      render();
      return;
    }

    const surfaceState = state.surfaces[surfaceName];
    if (surfaceState.zoom <= 1) {
      return;
    }

    const rect = svg.getBoundingClientRect();
    state.dragState = {
      surfaceName,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: surfaceState.panX,
      originPanY: surfaceState.panY,
      width: rect.width,
      height: rect.height,
    };
    renderCanvas();
  }

  function handleWorkspacePointerMove(event) {
    if (!state.dragState) {
      return;
    }

    const surfaceName = state.dragState.surfaceName;
    const viewBox = getSurfaceViewBox(surfaceName);
    const scaleX = viewBox.width / state.dragState.width;
    const scaleY = viewBox.height / state.dragState.height;
    const surfaceState = state.surfaces[surfaceName];
    surfaceState.panX =
      state.dragState.originPanX - (event.clientX - state.dragState.startX) * scaleX;
    surfaceState.panY =
      state.dragState.originPanY - (event.clientY - state.dragState.startY) * scaleY;
    clampSurfaceViewport(surfaceName);
    renderCanvas();
  }

  function handleWorkspaceHoverMove(event) {
    if (state.toolMode !== "measure" || state.dragState) {
      return;
    }

    const surfacePanel = event.target.closest("[data-surface-panel]");
    if (!surfacePanel) {
      if (clearMeasureHoverPoints()) {
        renderCanvas();
      }
      return;
    }

    const surfaceName = surfacePanel.dataset.surfacePanel;
    const svg = surfacePanel.querySelector("[data-surface-svg]");
    if (!svg) {
      return;
    }

    const point = getSurfacePoint(svg, event, surfaceName);
    if (!point) {
      return;
    }

    let changed = false;
    Object.entries(state.surfaces).forEach(([name, surfaceState]) => {
      if (name === surfaceName) {
        if (hasHoverPointChanged(surfaceState.hoverPoint, point)) {
          surfaceState.hoverPoint = point;
          changed = true;
        }
        return;
      }
      if (surfaceState.hoverPoint) {
        surfaceState.hoverPoint = null;
        changed = true;
      }
    });

    if (changed) {
      renderCanvas();
    }
  }

  function handleWorkspacePointerUp() {
    if (!state.dragState) {
      return;
    }
    state.dragState = null;
    renderCanvas();
  }

  function handleWorkspacePointerLeave() {
    if (clearMeasureHoverPoints()) {
      renderCanvas();
    }
  }

  function updateZoom(multiplier) {
    const surfaceName = state.activeSurface;
    const surfaceState = state.surfaces[surfaceName];
    const previousZoom = surfaceState.zoom;
    const nextZoom = clampNumber(previousZoom * multiplier, 1, 4);
    if (nextZoom === previousZoom) {
      return;
    }

    const viewBox = getSurfaceViewBox(surfaceName);
    const centerX = viewBox.x + viewBox.width / 2;
    const centerY = viewBox.y + viewBox.height / 2;
    const dimensions = getSurfaceDimensions(surfaceName);
    surfaceState.zoom = nextZoom;
    surfaceState.panX = centerX - dimensions.width / nextZoom / 2;
    surfaceState.panY = centerY - dimensions.height / nextZoom / 2;
    clampSurfaceViewport(surfaceName);
  }

  function showAllLayers() {
    state.layers = state.layers.map((layer) => ({ ...layer, visible: true }));
  }

  function hideAllLayers() {
    state.layers = state.layers.map((layer) => ({ ...layer, visible: false }));
  }

  function isolateLayer(layerId) {
    state.layers = state.layers.map((layer) => ({
      ...layer,
      visible: layer.id === layerId,
    }));
  }

  function resetAllSurfaces() {
    state.surfaces.reference = makeSurfaceState();
    state.surfaces.structure = makeSurfaceState();
    state.dragState = null;
  }

  function resetSurface(surfaceName) {
    state.surfaces[surfaceName] = makeSurfaceState();
    state.dragState = null;
  }

  function render() {
    renderHero();
    renderTabs();
    renderCanvas();
    renderStructurePane();
    renderAnalysisPane();
  }

  function renderHero() {
    const promptSuffix = state.promptPreset.version ? ` · ${state.promptPreset.version}` : "";
    if (els.studyTitle) {
      els.studyTitle.textContent = state.studyTitle;
    }
    if (els.studyDescription) {
      els.studyDescription.textContent = state.studyDescription;
    }
    if (els.topbarStudyTitle) {
      els.topbarStudyTitle.textContent = state.studyTitle;
    }
    if (els.topbarSummaryMeta) {
      els.topbarSummaryMeta.textContent = `${
        state.sourceKind === "upload" ? "Reference locked" : "Studio demo"
      } · ${state.engineStatus}${promptSuffix}`;
    }
    if (els.referenceMode) {
      els.referenceMode.textContent =
        state.sourceKind === "upload" ? "Reference locked" : "Studio demo";
    }
    if (els.engineStatus) {
      els.engineStatus.textContent = state.engineStatus;
    }
    if (els.referenceMeta) {
      els.referenceMeta.textContent = `${state.reference.label} · ${state.reference.width} × ${state.reference.height}`;
    }
    if (els.paperPreset) {
      els.paperPreset.value = state.paperPresetKey;
    }
    if (els.exportFormat) {
      els.exportFormat.value = state.exportFormat;
    }
    els.workspaceControls?.classList.toggle("is-collapsed", state.controlsCollapsed);
    els.headerToggleButton?.setAttribute("aria-expanded", String(!state.controlsCollapsed));
    if (els.headerToggleLabel) {
      els.headerToggleLabel.textContent = state.controlsCollapsed
        ? "Expand Controls"
        : "Collapse Controls";
    }
    els.inspectorCard?.classList.toggle("is-collapsed", state.inspectorCollapsed);
    els.inspectorToggleButton?.setAttribute("aria-expanded", String(!state.inspectorCollapsed));
    if (els.inspectorToggleLabel) {
      els.inspectorToggleLabel.textContent = state.inspectorCollapsed
        ? "Expand Sidebar"
        : "Collapse Sidebar";
    }
    if (els.uploadPhotoButton) {
      els.uploadPhotoButton.hidden = state.sourceKind === "upload";
    }
    const canExport = hasRenderableStructure() && !state.isAnalyzing;
    if (els.exportButton) {
      els.exportButton.disabled = !canExport;
    }
    if (els.exportFormat) {
      els.exportFormat.disabled = !canExport;
    }
    renderWorkflowCard();
  }

  function renderWorkflowCard() {
    if (
      !els.workflowHealth ||
      !els.workflowCopy ||
      !els.workflowCommand ||
      !els.workflowStepUpload ||
      !els.workflowStepLocal ||
      !els.workflowStepGemini
    ) {
      return;
    }

    const health = getWorkflowHealth();
    els.workflowHealth.textContent = health.label;
    els.workflowHealth.classList.toggle("is-ready", health.tone === "ready");
    els.workflowHealth.classList.toggle("is-warning", health.tone === "warning");
    els.workflowCopy.textContent = state.workflowMessage;

    setWorkflowStepState(
      els.workflowStepUpload,
      state.sourceKind === "upload" ? "complete" : "active"
    );
    setWorkflowStepState(
      els.workflowStepLocal,
      ["local-ready", "needs-server", "needs-key", "analyzing", "ready", "fallback"].includes(
        state.workflowStage
      )
        ? state.workflowStage === "local-ready"
          ? "active"
          : "complete"
        : "pending"
    );
    setWorkflowStepState(
      els.workflowStepGemini,
      ["analyzing", "fallback"].includes(state.workflowStage)
        ? "active"
        : state.workflowStage === "ready"
          ? "complete"
          : "pending"
    );

    const shouldShowCommand =
      window.location.protocol === "file:" ||
      !state.serverAvailable ||
      !state.serverConfigured;
    const shouldShowPromptDetails = Boolean(state.promptPreset.version || state.promptPreset.label);
    const shouldShowDetails =
      Boolean(state.lastError) || shouldShowCommand || shouldShowPromptDetails;
    els.workflowCommand.hidden = !shouldShowDetails;
    if (state.lastError) {
      els.workflowCommand.textContent = `Last engine error:\n${state.lastError}`;
    } else if (shouldShowCommand) {
      els.workflowCommand.textContent = [
        "cd /Users/heelagoren/Desktop/paintscape",
        "source ~/.zshrc",
        "node server.js",
      ].join("\n");
    } else if (shouldShowPromptDetails) {
      const promptLabel = [
        cleanText(state.promptPreset.version),
        cleanText(state.promptPreset.label),
      ]
        .filter(Boolean)
        .join(" · ");
      const promptLines = [
        `Engine: ${state.serverModel}`,
        promptLabel ? `Prompt: ${promptLabel}` : "",
        state.promptPreset.source ? `Source: ${state.promptPreset.source}` : "",
      ].filter(Boolean);
      els.workflowCommand.textContent = promptLines.join("\n");
    }
  }

  function getWorkflowHealth() {
    if (window.location.protocol === "file:") {
      return { label: "Opened as a file. Serve locally for the layer engine.", tone: "warning" };
    }
    if (!state.serverAvailable) {
      return { label: "Node server offline. Uploads stay local.", tone: "warning" };
    }
    if (!state.serverConfigured) {
      return {
        label: `${state.serverModel} is reachable, but the API key is missing.`,
        tone: "warning",
      };
    }
    const sourceSuffix = state.serverSource ? ` via ${state.serverSource}` : "";
    return {
      label: `${state.serverModel} connected${sourceSuffix}.`,
      tone: "ready",
    };
  }

  function setWorkflowStepState(element, status) {
    element.classList.remove("is-active", "is-complete");
    if (status === "active") {
      element.classList.add("is-active");
    }
    if (status === "complete") {
      element.classList.add("is-complete");
    }
  }

  function renderTabs() {
    const isStructure = state.activeTab === "structure";
    els.structureTab.classList.toggle("is-active", isStructure);
    els.analysisTab.classList.toggle("is-active", !isStructure);
    els.structureTab.setAttribute("aria-selected", String(isStructure));
    els.analysisTab.setAttribute("aria-selected", String(!isStructure));
    els.structurePane.classList.toggle("is-active", isStructure);
    els.analysisPane.classList.toggle("is-active", !isStructure);
  }

  function renderCanvas() {
    if (!isReferenceSurfaceVisible() && state.activeSurface === "reference") {
      state.activeSurface = "structure";
    }
    if (!isStructureSurfaceVisible() && state.activeSurface === "structure") {
      state.activeSurface = "reference";
    }

    const paper = PAPER_PRESETS[state.paperPresetKey];
    const layerCount = hasRenderableStructure() ? state.layers.length : 0;
    const zoomReadout = `${Math.round(state.surfaces[state.activeSurface].zoom * 100)}%`;
    const structureStatus = getStructureSurfaceStatus();
    const stackedCompare = shouldStackComparePanels();
    const stageClasses = [
      "canvas-stage",
      stackedCompare ? "has-stacked-compare" : "",
      state.toolMode === "measure" ? "is-measuring" : "",
      state.dragState ? "is-dragging" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const visiblePanels = [
      isReferenceSurfaceVisible() ? buildSurfacePanel("reference") : "",
      isStructureSurfaceVisible() ? buildSurfacePanel("structure") : "",
    ].filter(Boolean);
    const compareStageClasses = [
      "compare-stage",
      stackedCompare ? "is-stacked" : "",
      visiblePanels.length === 1 ? "is-single-panel" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const artboardClasses = [
      "canvas-artboard",
      "is-compare",
      stackedCompare ? "has-stacked-compare" : "",
    ]
      .filter(Boolean)
      .join(" ");

    els.workspaceCanvas.innerHTML = `
      <div class="${stageClasses}">
        <div class="canvas-toolbar">
          <div class="canvas-toolbar-copy">
            <span class="canvas-toolbar-label">Workspace</span>
            <strong>${getWorkspaceViewLabel()}</strong>
            <span>${paper.label} · ${layerCount ? `${layerCount} layers` : structureStatus.label} · ${capitalize(state.activeSurface)} at ${zoomReadout}</span>
          </div>
          <div class="canvas-toolbar-actions">
            <div class="canvas-toolbar-group" aria-label="Workspace view">
              <button class="view-button ${state.surfaceViewMode === "compare" ? "is-active" : ""}" data-canvas-view="compare" type="button">Compare</button>
              <button class="view-button ${state.surfaceViewMode === "reference" ? "is-active" : ""}" data-canvas-view="reference" type="button">Reference</button>
              <button class="view-button ${state.surfaceViewMode === "structure" ? "is-active" : ""}" data-canvas-view="structure" type="button">Structure</button>
            </div>
            <div class="canvas-toolbar-group canvas-toolbar-group--source" aria-label="Source actions">
              <button class="canvas-action-button" data-canvas-action="browse-reference" type="button">${state.sourceKind === "upload" ? "Add New Image" : state.sourceKind === "demo" ? "Upload Your Photo" : "Choose Image"}</button>
              <button class="canvas-action-button" data-canvas-action="reanalyze-current" type="button" ${!state.currentReferenceAsset || state.isAnalyzing ? "disabled" : ""}>${state.isAnalyzing ? "Analyzing..." : "Reanalyze"}</button>
            </div>
            <div class="canvas-toolbar-group canvas-toolbar-group--export" aria-label="Export controls">
              <select class="canvas-export-select" data-canvas-export-format>
                <option value="svg" ${state.exportFormat === "svg" ? "selected" : ""}>SVG</option>
                <option value="png" ${state.exportFormat === "png" ? "selected" : ""}>PNG</option>
                <option value="jpeg" ${state.exportFormat === "jpeg" ? "selected" : ""}>JPEG</option>
              </select>
              <button class="canvas-action-button" data-canvas-action="save-current" type="button" ${!hasRenderableStructure() || state.isAnalyzing ? "disabled" : ""}>Save</button>
            </div>
            <div class="canvas-toolbar-group" aria-label="Surface tools">
              <button class="tool-button ${state.toolMode === "navigate" ? "is-active" : ""}" data-canvas-action="navigate" type="button" title="Navigate">${icon("mousePointer")}</button>
              <button class="tool-button ${state.toolMode === "measure" ? "is-active" : ""}" data-canvas-action="measure" type="button" title="Measure">${icon("ruler")}</button>
              <button class="tool-button ${state.gridEnabled ? "is-active" : ""}" data-canvas-action="grid" type="button" title="Grid">${icon("grid")}</button>
            </div>
            <div class="canvas-toolbar-group" aria-label="Zoom controls">
              <span class="canvas-toolbar-readout">${zoomReadout}</span>
              <button class="zoom-button" data-canvas-action="zoom-out" type="button" title="Zoom out">${icon("zoomOut")}</button>
              <button class="zoom-button" data-canvas-action="zoom-in" type="button" title="Zoom in">${icon("zoomIn")}</button>
              <button class="zoom-button" data-canvas-action="fit" type="button" title="Fit active panel">${icon("maximize")}</button>
            </div>
          </div>
        </div>
        <div class="${artboardClasses}">
          <div class="${compareStageClasses}">
            ${visiblePanels.join("")}
          </div>
        </div>
      </div>
    `;
  }

  function buildSurfacePanel(surfaceName) {
    const isReference = surfaceName === "reference";
    const isActive = state.activeSurface === surfaceName;
    const dims = getSurfaceDimensions(surfaceName);
    const paperFit = getPaperFit(surfaceName);
    const structureStatus = !isReference ? getStructureSurfaceStatus() : null;
    const structureSurfaceReady = !isReference ? hasRenderableStructure() : true;
    const surfaceBody =
      isReference && !state.reference.dataUrl
        ? buildReferenceUploadSurface()
        : isReference || structureSurfaceReady
          ? buildSurfaceMediaShell(
              surfaceName,
              isReference ? buildReferenceSurfaceContent() : buildStructureSurfaceContent()
            )
          : buildStructureSurfaceContent();
    return `
      <section class="compare-panel ${isActive ? "is-active" : ""}" data-surface-panel="${surfaceName}">
        <header class="compare-panel-header">
          <div>
            <span>${isReference ? "Reference Image" : structureSurfaceReady ? "Paint-Order Study" : "Structure Queue"}</span>
            <strong>${escapeHtml(isReference ? state.reference.label : structureSurfaceReady ? state.studyTitle : structureStatus.heading)}</strong>
          </div>
          <span class="compare-panel-meta">${dims.width} × ${dims.height} · fits ${paperFit.renderedWidthIn.toFixed(2)} × ${paperFit.renderedHeightIn.toFixed(2)} in${!isReference && state.studyMode === "fallback" ? " · SVG fallback" : ""}</span>
        </header>
        <div class="compare-surface compare-surface--${surfaceName} ${!isReference && !structureSurfaceReady ? "is-state-surface" : ""}">
          ${surfaceBody}
        </div>
      </section>
    `;
  }

  function buildSurfaceMediaShell(surfaceName, content) {
    const guideMarkup = state.gridEnabled ? buildGridScaleMarkup(surfaceName) : "";
    const dims = getSurfaceDimensions(surfaceName);
    return `
      <div class="surface-media-shell ${state.gridEnabled ? "has-grid-scale" : ""}" style="--surface-width:${dims.width}; --surface-height:${dims.height};">
        ${guideMarkup}
        <div class="surface-media-frame">
          ${content}
        </div>
      </div>
    `;
  }

  function shouldStackComparePanels() {
    if (state.surfaceViewMode !== "compare") {
      return false;
    }

    const referenceDims = getSurfaceDimensions("reference");
    const structureDims = getSurfaceDimensions("structure");
    const referenceLandscape = referenceDims.width > referenceDims.height;
    const structureLandscape = structureDims.width > structureDims.height;
    return referenceLandscape || structureLandscape;
  }

  function buildReferenceUploadSurface() {
    return `
      <button class="reference-upload-card" type="button" data-canvas-action="browse-reference">
        <span class="reference-upload-icon" aria-hidden="true">${icon("image")}</span>
        <strong>Upload reference image</strong>
        <span>Browse for a photo or painting here to start building a layered SVG study.</span>
      </button>
    `;
  }

  function renderStructurePane() {
    if (!hasRenderableStructure()) {
      const status = getStructureSurfaceStatus();
      els.structurePane.innerHTML = `
        <section class="empty-structure-card">
          <p class="empty-structure-label">${escapeHtml(status.label)}</p>
          <h3>${escapeHtml(status.heading)}</h3>
          <p class="empty-structure-copy">${escapeHtml(status.body)}</p>
          <div class="empty-structure-progress">
            ${buildStructureProgressMarkup()}
          </div>
          <p class="empty-structure-note">The layer list will appear here only after Paintscape has a real structural result to show.</p>
        </section>
      `;
      return;
    }

    const activeLayer = getActiveLayer();
    const rows = state.layers
      .map((layer) => {
        const isActive = activeLayer && activeLayer.id === layer.id;
        return `
          <article class="layer-row ${isActive ? "is-active" : ""}" data-layer-id="${layer.id}">
            <span class="layer-index">${String(layer.order).padStart(2, "0")}</span>
            ${buildSwatch(layer)}
            <div class="layer-meta">
              <h4 class="layer-name ${layer.visible ? "" : "is-hidden"}">${escapeHtml(layer.name)}</h4>
              <p class="layer-step">${escapeHtml(layer.paintStep || layer.description || "Paint this pass in sequence.")}</p>
              <span class="layer-pill">${escapeHtml(layer.type)}</span>
            </div>
            <div class="layer-actions">
              <button class="quick-action ${layer.visible ? "is-visible" : ""}" data-layer-action="toggle" data-layer-id="${layer.id}" type="button" title="Toggle visibility">
                ${layer.visible ? icon("eye") : icon("eyeOff")}
              </button>
              <button class="quick-action" data-layer-action="isolate" data-layer-id="${layer.id}" type="button" title="Isolate layer">${icon("sliders")}</button>
            </div>
          </article>
        `;
      })
      .join("");

    els.structurePane.innerHTML = `
      <div class="layer-header-row">
        <span>Paint Order</span>
        <div class="stack-actions">
          <button class="show-all-button" type="button" data-structure-action="show-all">[ SHOW_ALL ]</button>
          <button class="show-all-button" type="button" data-structure-action="hide-all">[ HIDE_ALL ]</button>
        </div>
      </div>
      <div class="layer-list">${rows}</div>
      ${
        activeLayer
          ? `
            <section class="properties-card">
              <h5 class="property-title">Layer // ${String(activeLayer.order).padStart(2, "0")}</h5>
              <div class="property-stack">
                <div>
                  <div class="property-label"><span>PAINT STEP</span><span>${escapeHtml(activeLayer.type)}</span></div>
                  <p class="property-copy">${escapeHtml(activeLayer.paintStep || "No paint-step guidance returned.")}</p>
                </div>
                <div>
                  <div class="property-label"><span>DESCRIPTION</span><span>${Math.round(activeLayer.opacity * 100)}%</span></div>
                  <p class="property-copy">${escapeHtml(activeLayer.description || "No layer description returned.")}</p>
                </div>
                <div class="property-label"><span>BLEND MODE</span><span class="blend-pill">${escapeHtml(activeLayer.blend)}</span></div>
              </div>
            </section>
          `
          : ""
      }
    `;
  }

  function renderAnalysisPane() {
    const paper = PAPER_PRESETS[state.paperPresetKey];
    const referenceFit = getPaperFit("reference");
    const structureFit = getPaperFit("structure");
    const analysis = state.analysis;
    els.analysisPane.innerHTML = `
      <div class="analysis-stack">
        <section class="analysis-card analysis-card--intro">
          <h2 class="analysis-heading">Studio Notes</h2>
          <p class="analysis-copy">${escapeHtml(analysis.intro)}</p>
        </section>
        <section class="analysis-card">
          <h3 class="analysis-title"><span class="analysis-index">S</span><span>Scale Planning</span></h3>
          <p class="analysis-copy">${paper.label} is active. The reference fits at ${referenceFit.renderedWidthIn.toFixed(2)} × ${referenceFit.renderedHeightIn.toFixed(2)} inches, and the SVG study fits at ${structureFit.renderedWidthIn.toFixed(2)} × ${structureFit.renderedHeightIn.toFixed(2)} inches.</p>
        </section>
        <section class="analysis-card reference-panel">
          <h3 class="analysis-title"><span class="analysis-index">R</span><span>Reference Snapshot</span></h3>
          <div class="reference-preview">
            ${
              state.reference.dataUrl
                ? isReferenceSurfaceVisible()
                  ? `<img src="${state.reference.dataUrl}" alt="Uploaded reference image" />`
                  : `<div class="reference-placeholder">The reference is currently hidden from the stage. Switch the workspace view to Compare or Reference to bring it back.</div>`
                : `<div class="reference-placeholder">Upload a painting or photo to compare the source image against Paintscape's layer-by-layer SVG study.</div>`
            }
          </div>
        </section>
        <section class="analysis-card palette-panel">
          <h3 class="analysis-title"><span class="analysis-index">P</span><span>Color Analysis</span></h3>
          <div class="palette-grid">
            ${state.palette
              .map(
                (swatch) => `
                  <div class="palette-chip">
                    <span class="palette-dot" style="background:${swatch.hex}"></span>
                    <div>
                      <p class="palette-name">${escapeHtml(swatch.name)}</p>
                      <span class="palette-meta">${swatch.hex} · ${escapeHtml(swatch.usage)}</span>
                    </div>
                  </div>
                `
              )
              .join("")}
          </div>
        </section>
        ${analysis.sections
          .map(
            (section, index) => `
              <section class="analysis-section">
                <h3 class="analysis-title"><span class="analysis-index">${String(index + 1).padStart(2, "0")}</span><span>${escapeHtml(section.title)}</span></h3>
                <p class="analysis-copy">${escapeHtml(section.body)}</p>
                ${
                  section.note
                    ? `<article class="note-card"><div class="note-label"><span class="pill-icon">${icon("circleDashed")}</span><span>Technical Note</span></div><p class="analysis-copy">${escapeHtml(section.note)}</p></article>`
                    : ""
                }
              </section>
            `
          )
          .join("")}
      </div>
    `;
  }

  function buildReferenceSurfaceContent() {
    return `
      <div class="reference-surface-stack">
        ${
          state.reference.dataUrl && isReferenceSurfaceVisible()
            ? `<img class="compare-reference-image" src="${escapeAttribute(state.reference.dataUrl)}" alt="Reference image" draggable="false" />`
            : ""
        }
        ${buildReferenceSurfaceSvg()}
      </div>
    `;
  }

  function buildReferenceSurfaceSvg() {
    const dims = getSurfaceDimensions("reference");
    const viewBox = getSurfaceViewBox("reference");
    const patternId = "reference-grid";
    const referenceMarkup =
      state.reference.dataUrl && isReferenceSurfaceVisible()
        ? `<rect width="${dims.width}" height="${dims.height}" fill="transparent" />`
        : buildReferencePlaceholder(dims, state.reference.dataUrl && !isReferenceSurfaceVisible());
    return `
      <svg class="study-surface-svg reference-surface-overlay" data-surface-svg="reference" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}" xmlns="http://www.w3.org/2000/svg" aria-label="Reference image workspace">
        <defs>
          ${buildGridPattern(patternId, dims)}
        </defs>
        ${state.reference.dataUrl && isReferenceSurfaceVisible() ? "" : `<rect width="${dims.width}" height="${dims.height}" fill="#F7F1EC" />`}
        ${referenceMarkup}
        ${state.gridEnabled ? `<rect width="${dims.width}" height="${dims.height}" fill="url(#${patternId})" />` : ""}
        ${buildMeasurementMarkup("reference")}
      </svg>
    `;
  }

  function buildReferencePlaceholder(dims, hiddenReference = false) {
    return `
      <g>
        <rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="#FCF9F6" />
        <path d="M0 ${dims.height * 0.62} Q ${dims.width * 0.4} ${dims.height * 0.58} ${dims.width} ${dims.height * 0.68}" fill="none" stroke="#D9C6C2" stroke-width="${Math.max(2, dims.width * 0.002)}" stroke-dasharray="${dims.width * 0.01} ${dims.width * 0.015}" />
        <text x="${dims.width / 2}" y="${dims.height / 2}" fill="#9C8B88" font-size="${Math.max(24, dims.width * 0.03)}" text-anchor="middle" font-family="Manrope, sans-serif">${hiddenReference ? "Reference hidden" : "Upload a reference image"}</text>
        <text x="${dims.width / 2}" y="${dims.height / 2 + 38}" fill="#B88A82" font-size="${Math.max(14, dims.width * 0.017)}" text-anchor="middle" font-family="JetBrains Mono, monospace">${hiddenReference ? "Paper guides and measurements stay aligned when you show it again." : "Paper guides and measurements will appear here."}</text>
      </g>
    `;
  }

  function buildStructureSurfaceSvg() {
    const dims = getSurfaceDimensions("structure");
    const viewBox = getSurfaceViewBox("structure");
    const patternId = "structure-grid";
    return `
      <svg class="study-surface-svg" data-surface-svg="structure" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}" xmlns="http://www.w3.org/2000/svg" aria-label="Generated SVG study">
        <defs>
          ${state.canvas.defs || ""}
          ${buildGridPattern(patternId, dims)}
        </defs>
        <rect width="${dims.width}" height="${dims.height}" fill="${state.canvas.background}" />
        ${state.layers
          .filter((layer) => layer.visible)
          .map(
            (layer) => `
              <g data-layer-id="${layer.id}" opacity="${layer.opacity}" style="mix-blend-mode:${escapeAttribute(layer.blend)}">
                ${layer.markup}
              </g>
            `
          )
          .join("")}
        ${state.gridEnabled ? `<rect width="${dims.width}" height="${dims.height}" fill="url(#${patternId})" />` : ""}
        ${buildMeasurementMarkup("structure")}
      </svg>
    `;
  }

  function buildStructureOverlaySvg() {
    const dims = getSurfaceDimensions("structure");
    const viewBox = getSurfaceViewBox("structure");
    const patternId = "structure-grid";
    return `
      <svg class="study-surface-svg structure-surface-overlay" data-surface-svg="structure" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}" xmlns="http://www.w3.org/2000/svg" aria-label="Demo study workspace">
        <defs>
          ${buildGridPattern(patternId, dims)}
        </defs>
        <rect width="${dims.width}" height="${dims.height}" fill="transparent" />
        ${state.gridEnabled ? `<rect width="${dims.width}" height="${dims.height}" fill="url(#${patternId})" />` : ""}
        ${buildMeasurementMarkup("structure")}
      </svg>
    `;
  }

  function buildStructureSurfaceContent() {
    if (!hasRenderableStructure()) {
      return buildStructureWaitingMarkup();
    }

    if (state.studyMode === "demo") {
      return `
        <div class="structure-surface-stack">
          <img class="demo-structure-image" src="${DEMO_STRUCTURE_IMAGE}" alt="Demo layer study" draggable="false" />
          ${buildStructureOverlaySvg()}
        </div>
      `;
    }

    return `
      <div class="structure-surface-stack">
        ${buildStructureSurfaceSvg()}
        ${
          state.isAnalyzing
            ? `
              <div class="structure-overlay" aria-live="polite">
                <div class="structure-overlay-pill">
                  <span class="analysis-loader analysis-loader--compact" aria-hidden="true">
                    <span></span><span></span><span></span>
                  </span>
                  <span>Reanalyzing the current photo. The existing study stays visible until the refresh finishes.</span>
                </div>
              </div>
            `
            : ""
        }
      </div>
    `;
  }

  function buildStructureWaitingMarkup() {
    const status = getStructureSurfaceStatus();
    const showLoader = status.tone === "active";
    return `
      <div class="structure-waiting-card tone-${escapeAttribute(status.tone)}" aria-live="polite">
        <div class="structure-waiting-hero">
          <span class="structure-waiting-label">${escapeHtml(status.label)}</span>
          <h3>${escapeHtml(status.heading)}</h3>
          <p>${escapeHtml(status.body)}</p>
        </div>
        ${
          showLoader
            ? `
              <div class="structure-waiting-loader">
                <div class="brush-track" aria-hidden="true"><span></span></div>
                <div class="analysis-loader" aria-hidden="true"><span></span><span></span><span></span></div>
              </div>
            `
            : ""
        }
        <div class="structure-waiting-progress">
          ${buildStructureProgressMarkup()}
        </div>
        ${
          state.palette.length
            ? `
              <div class="structure-waiting-swatches">
                ${state.palette
                  .slice(0, 4)
                  .map(
                    (swatch) => `
                      <div class="structure-waiting-swatch">
                        <span style="background:${swatch.hex}"></span>
                        <div>
                          <strong>${escapeHtml(swatch.name)}</strong>
                          <em>${escapeHtml(swatch.usage)}</em>
                        </div>
                      </div>
                    `
                  )
                  .join("")}
              </div>
            `
            : ""
        }
      </div>
    `;
  }

  function buildStructureProgressMarkup() {
    const steps = [
      {
        label: "Reference locked",
        status: state.sourceKind === "upload" ? "complete" : "pending",
      },
      {
        label: "Local readback",
        status: ["local-ready", "needs-server", "needs-key", "analyzing", "ready", "fallback"].includes(
          state.workflowStage
        )
          ? state.workflowStage === "local-ready"
            ? "active"
            : "complete"
          : "pending",
      },
      {
        label: "SVG composition",
        status: state.workflowStage === "analyzing" ? "active" : "pending",
      },
      {
        label: "Parsed layer study",
        status: hasRenderableStructure() ? "complete" : "pending",
      },
    ];

    return steps
      .map(
        (step) => `
          <div class="structure-progress-row is-${step.status}">
            <span class="structure-progress-dot" aria-hidden="true"></span>
            <span>${escapeHtml(step.label)}</span>
          </div>
        `
      )
      .join("");
  }

  function hasRenderableStructure() {
    return Array.isArray(state.layers) && state.layers.length > 0 && state.studyMode !== "pending";
  }

  function getStructureSurfaceStatus() {
    if (state.isAnalyzing && hasRenderableStructure()) {
      return {
        tone: "active",
        label: "Reanalysis in progress",
        heading: "Refreshing the layer map",
        body: "The raw SVG pipeline is rerunning on the current photo. The previous structure remains visible until the new pass is ready.",
      };
    }

    switch (state.workflowStage) {
      case "local-ready":
        return {
          tone: "active",
          label: "Reference captured",
          heading: "Local readback is ready",
          body: "Paintscape has the source image, paper scale, and palette analysis. The layer panel will stay blank until the generated study is real.",
        };
      case "analyzing":
        return {
          tone: "active",
          label: "Analysis in progress",
          heading: "Gemini is building grouped SVG layers",
          body: "Palette, perspective, and proportions are being translated into a real SVG composition. This panel intentionally avoids showing placeholder SVG.",
        };
      case "needs-server":
        return {
          tone: "warning",
          label: "Server required",
          heading: "Waiting for the local engine",
          body: "The workspace has the reference, but the layer study engine can only continue when Paintscape is served through `node server.js`.",
        };
      case "needs-key":
        return {
          tone: "warning",
          label: "API key missing",
          heading: "Waiting for API access",
          body: "Local readback is finished, but the raw SVG generation step is paused until the server can read GEMINI_API_KEY.",
        };
      case "fallback":
        return {
          tone: "warning",
          label: "Analysis incomplete",
          heading: "No usable layer study returned",
          body: "The reference and local readback are still in place, but the generated structure was not trustworthy enough to show as a real study.",
        };
      default:
        if (state.sourceKind === "demo") {
          return {
            tone: "neutral",
            label: "Demo study",
            heading: "Studio demo is loaded",
            body: "Upload a reference to replace the demo and start a real analysis pass.",
          };
        }
        return {
          tone: "neutral",
          label: "Awaiting structure",
          heading: "No layer study yet",
          body: "The right panel will populate once Paintscape has something structural enough to trust.",
        };
    }
  }

  function setSurfaceViewMode(mode) {
    const normalizedMode = ["compare", "reference", "structure"].includes(mode)
      ? mode
      : "compare";
    state.surfaceViewMode = normalizedMode;
    state.referenceVisible = normalizedMode !== "structure";
    if (normalizedMode === "reference") {
      state.activeSurface = "reference";
    }
    if (normalizedMode === "structure") {
      state.activeSurface = "structure";
    }
    render();
  }

  function isReferenceSurfaceVisible() {
    return state.surfaceViewMode !== "structure";
  }

  function isStructureSurfaceVisible() {
    return state.surfaceViewMode !== "reference";
  }

  function getWorkspaceViewLabel() {
    if (state.surfaceViewMode === "reference") {
      return "Reference image focus";
    }
    if (state.surfaceViewMode === "structure") {
      return "Paint-order study focus";
    }
    return "Reference and paint-order study";
  }

  function buildGridPattern(patternId, dims) {
    const spacing = getPaperFitForDimensions(dims).pixelsPerIn;
    const safeSpacing = Math.max(32, spacing);
    return `
      <pattern id="${patternId}" width="${safeSpacing}" height="${safeSpacing}" patternUnits="userSpaceOnUse">
        <path d="M ${safeSpacing} 0 L 0 0 0 ${safeSpacing}" fill="none" stroke="rgba(184,138,130,0.22)" stroke-width="1" />
      </pattern>
    `;
  }

  function buildGridScaleMarkup(surfaceName) {
    const dims = getSurfaceDimensions(surfaceName);
    const fit = getPaperFit(surfaceName);
    const pixelsPerCm = fit.pixelsPerIn / 2.54;
    const marks = [5, 10, 15]
      .map((centimeters) => ({
        centimeters,
        xPercent: (centimeters * pixelsPerCm * 100) / dims.width,
        yPercent: (centimeters * pixelsPerCm * 100) / dims.height,
      }))
      .filter((mark) => mark.xPercent <= 100 || mark.yPercent <= 100);

    const topMarks = marks
      .filter((mark) => mark.xPercent <= 100)
      .map(
        (mark) => `
          <span class="grid-scale-mark grid-scale-mark--top" style="left:${mark.xPercent.toFixed(3)}%">
            <span class="grid-scale-tick" aria-hidden="true"></span>
            <span class="grid-scale-label">${mark.centimeters} cm</span>
          </span>
        `
      )
      .join("");

    const leftMarks = marks
      .filter((mark) => mark.yPercent <= 100)
      .map(
        (mark) => `
          <span class="grid-scale-mark grid-scale-mark--left" style="top:${mark.yPercent.toFixed(3)}%">
            <span class="grid-scale-tick" aria-hidden="true"></span>
            <span class="grid-scale-label">${mark.centimeters} cm</span>
          </span>
        `
      )
      .join("");

    if (!topMarks && !leftMarks) {
      return "";
    }

    return `
      <div class="grid-scale-rail grid-scale-rail--top" aria-hidden="true">
        ${topMarks}
      </div>
      <div class="grid-scale-rail grid-scale-rail--left" aria-hidden="true">
        ${leftMarks}
      </div>
    `;
  }

  function buildMeasurementMarkup(surfaceName) {
    const points = state.surfaces[surfaceName].measurePoints;
    const hoverPoint = state.toolMode === "measure" ? state.surfaces[surfaceName].hoverPoint : null;
    const dims = getSurfaceDimensions(surfaceName);
    if (!points.length && !hoverPoint) {
      return "";
    }

    const markers = points
      .map(
        (point) => `
          <g>
            <circle cx="${point.x}" cy="${point.y}" r="6.5" fill="rgba(252,249,246,0.95)" stroke="#B88A82" stroke-width="2" />
            <circle cx="${point.x}" cy="${point.y}" r="2.25" fill="#4A3C39" />
          </g>
        `
      )
      .join("");

    if (points.length < 2) {
      const previewLine =
        points.length === 1 && hoverPoint
          ? `
            <line x1="${points[0].x}" y1="${points[0].y}" x2="${hoverPoint.x}" y2="${hoverPoint.y}" stroke="#B88A82" stroke-width="2" stroke-dasharray="8 6" opacity="0.75" />
            ${buildDistanceBadgeMarkup(points[0], hoverPoint, surfaceName)}
          `
          : "";
      return `
        <g>
          ${previewLine}
          ${markers}
          ${hoverPoint ? buildHoverCoordinateMarkup(hoverPoint, surfaceName, dims) : ""}
        </g>
      `;
    }

    const [start, end] = points;
    return `
      <g>
        <line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="#B88A82" stroke-width="2" stroke-dasharray="8 6" />
        ${markers}
        ${buildDistanceBadgeMarkup(start, end, surfaceName)}
      </g>
    `;
  }

  function buildHoverCoordinateMarkup(point, surfaceName, dims) {
    const fit = getPaperFit(surfaceName);
    const pixelsPerCm = fit.pixelsPerIn / 2.54;
    const label = `x ${formatDecimal(point.x / pixelsPerCm)} cm · y ${formatDecimal(
      point.y / pixelsPerCm
    )} cm`;
    const badgeWidth = 178;
    const x = clampNumber(point.x + 18, badgeWidth / 2 + 8, dims.width - badgeWidth / 2 - 8);
    const y = clampNumber(point.y - 22, 22, dims.height - 18);
    return `
      <g opacity="0.96">
        <circle cx="${point.x}" cy="${point.y}" r="5.5" fill="rgba(252,249,246,0.98)" stroke="#B88A82" stroke-width="1.75" />
        <g transform="translate(${x}, ${y})">
          <rect x="-${badgeWidth / 2}" y="-16" width="${badgeWidth}" height="30" rx="15" fill="rgba(252,249,246,0.96)" stroke="rgba(184,138,130,0.28)" />
          <text x="0" y="4" text-anchor="middle" fill="#4A3C39" font-size="11.5" font-family="JetBrains Mono, monospace">${escapeHtml(label)}</text>
        </g>
      </g>
    `;
  }

  function buildDistanceBadgeMarkup(start, end, surfaceName) {
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const label = formatDistance(distance, surfaceName);
    return `
      <g transform="translate(${midpoint.x}, ${midpoint.y})">
        <rect x="-86" y="-18" width="172" height="34" rx="17" fill="rgba(252,249,246,0.96)" stroke="rgba(184,138,130,0.3)" />
        <text x="0" y="5" text-anchor="middle" fill="#4A3C39" font-size="12" font-family="JetBrains Mono, monospace">${escapeHtml(label)}</text>
      </g>
    `;
  }

  function getSurfaceDimensions(surfaceName) {
    if (surfaceName === "reference") {
      return {
        width: state.reference.width || state.canvas.width,
        height: state.reference.height || state.canvas.height,
      };
    }
    return { width: state.canvas.width, height: state.canvas.height };
  }

  function getSurfaceViewBox(surfaceName) {
    const dims = getSurfaceDimensions(surfaceName);
    const surface = state.surfaces[surfaceName];
    const width = dims.width / surface.zoom;
    const height = dims.height / surface.zoom;
    return {
      x: clampNumber(surface.panX, 0, Math.max(0, dims.width - width)),
      y: clampNumber(surface.panY, 0, Math.max(0, dims.height - height)),
      width,
      height,
    };
  }

  function clampSurfaceViewport(surfaceName) {
    const dims = getSurfaceDimensions(surfaceName);
    const viewBox = getSurfaceViewBox(surfaceName);
    state.surfaces[surfaceName].panX = clampNumber(viewBox.x, 0, Math.max(0, dims.width - viewBox.width));
    state.surfaces[surfaceName].panY = clampNumber(viewBox.y, 0, Math.max(0, dims.height - viewBox.height));
  }

  function getSurfacePoint(svg, event, surfaceName) {
    if (typeof svg.createSVGPoint !== "function") {
      return null;
    }
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    if (!matrix) {
      return null;
    }
    const transformed = point.matrixTransform(matrix.inverse());
    const dims = getSurfaceDimensions(surfaceName);
    return {
      x: clampNumber(transformed.x, 0, dims.width),
      y: clampNumber(transformed.y, 0, dims.height),
    };
  }

  function getPaperFit(surfaceName) {
    return getPaperFitForDimensions(getSurfaceDimensions(surfaceName));
  }

  function getPaperFitForDimensions(dims) {
    const paper = PAPER_PRESETS[state.paperPresetKey];
    const pixelsPerIn = Math.max(1, Math.min(dims.width / paper.widthIn, dims.height / paper.heightIn));
    return {
      pixelsPerIn,
      renderedWidthIn: dims.width / pixelsPerIn,
      renderedHeightIn: dims.height / pixelsPerIn,
    };
  }

  function formatDistance(distancePx, surfaceName) {
    const fit = getPaperFit(surfaceName);
    const inches = distancePx / fit.pixelsPerIn;
    const cm = inches * 2.54;
    return `${distancePx.toFixed(0)} px · ${inches.toFixed(2)} in · ${cm.toFixed(1)} cm`;
  }

  function clearMeasureHoverPoints() {
    let cleared = false;
    Object.values(state.surfaces).forEach((surfaceState) => {
      if (surfaceState.hoverPoint) {
        surfaceState.hoverPoint = null;
        cleared = true;
      }
    });
    return cleared;
  }

  function hasHoverPointChanged(currentPoint, nextPoint) {
    if (!currentPoint && !nextPoint) {
      return false;
    }
    if (!currentPoint || !nextPoint) {
      return true;
    }
    return (
      Math.abs(currentPoint.x - nextPoint.x) > 0.25 ||
      Math.abs(currentPoint.y - nextPoint.y) > 0.25
    );
  }

  function formatDecimal(value) {
    return Number(value || 0).toFixed(1);
  }

  function exportSvg() {
    if (!hasRenderableStructure()) {
      return;
    }
    downloadBlob(
      `<?xml version="1.0" encoding="UTF-8"?>\n${buildExportSvgMarkup()}`,
      `${slugify(state.studyTitle)}.svg`,
      "image/svg+xml"
    );
  }

  async function exportRaster(format) {
    const svgMarkup = buildExportSvgMarkup();
    const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      const image = await loadImage(svgUrl);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(state.canvas.width));
      canvas.height = Math.max(1, Math.round(state.canvas.height));
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Unable to initialize raster export canvas.");
      }

      if (format === "jpeg") {
        context.fillStyle = state.canvas.background || "#FCF9F6";
        context.fillRect(0, 0, canvas.width, canvas.height);
      }

      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const mimeType = format === "png" ? "image/png" : "image/jpeg";
      const blob = await canvasToBlob(canvas, mimeType, format === "jpeg" ? 0.92 : 1);
      downloadBinaryBlob(blob, `${slugify(state.studyTitle)}.${format}`);
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  function exportJson() {
    if (!hasRenderableStructure()) {
      return;
    }
    const payload = {
      title: state.studyTitle,
      summary: state.studyDescription,
      sourceKind: state.sourceKind,
      paperPreset: PAPER_PRESETS[state.paperPresetKey],
      reference: state.reference,
      canvas: state.canvas,
      palette: state.palette,
      layers: state.layers,
      analysis: state.analysis,
      promptPreset: state.promptPreset,
      pipeline: state.pipeline,
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `${slugify(state.studyTitle)}.json`,
      "application/json"
    );
  }

  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    downloadBinaryBlob(blob, filename);
  }

  function downloadBinaryBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function buildExportSvgMarkup() {
    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${state.canvas.width} ${state.canvas.height}" aria-label="${escapeAttribute(state.studyTitle)}">
        <defs>${state.canvas.defs || ""}</defs>
        <rect width="${state.canvas.width}" height="${state.canvas.height}" fill="${escapeAttribute(
          state.canvas.background || "#FCF9F6"
        )}" />
        ${state.layers
          .filter((layer) => layer.visible)
          .map(
            (layer) => `
              <g data-layer-id="${layer.id}" opacity="${layer.opacity}" style="mix-blend-mode:${escapeAttribute(layer.blend)}">
                ${layer.markup}
              </g>
            `
          )
          .join("")}
      </svg>
    `.trim();
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Export failed while encoding the raster file."));
            return;
          }
          resolve(blob);
        },
        type,
        quality
      );
    });
  }

  function compositionToStudy(composition, fallbackStudy, analysisMetadata, warnings) {
    if (!composition || typeof composition !== "object" || !Array.isArray(composition.layers)) {
      return normalizeStudy(fallbackStudy, fallbackStudy || DEFAULT_STUDY);
    }

    const fallback = fallbackStudy || DEFAULT_STUDY;
    const parsedCanvas = parseCompositionViewBox(composition.viewBox);
    const defsSegments = [];
    const palette = buildPaletteFromAnalysisMetadata(analysisMetadata);

    const layers = composition.layers
      .map((layer, index) => {
        const elements = Array.isArray(layer?.elements) ? layer.elements : [];
        const markupParts = [];
        elements.forEach((element) => {
          if (element?.type === "defs" && typeof element?.content === "string") {
            defsSegments.push(sanitizeSvgFragment(element.content));
            return;
          }
          const markup = serializeCompositionElement(element);
          if (markup) {
            markupParts.push(markup);
          }
        });

        const markup = markupParts.join("");
        if (!markup) {
          return null;
        }

        const name = cleanText(layer?.name) || `Layer ${index + 1}`;
        const type = inferStudyLayerType(name);
        const color =
          findCompositionLayerColor(elements) ||
          palette[index % palette.length]?.hex ||
          fallback.layers[index % fallback.layers.length]?.color ||
          "#C9B3AA";

        return {
          id: index + 1,
          order: index + 1,
          name,
          type,
          paintStep:
            cleanText(layer?.paintingTip) ||
            buildCompositionPaintStep(name, type, color),
          description:
            cleanText(layer?.description) ||
            `SVG layer for ${name.toLowerCase()}.`,
          color,
          opacity: 1,
          blend: "normal",
          visible: true,
          markup,
        };
      })
      .filter(Boolean);

    return {
      title: fallback.title,
      summary:
        "Single-call PaintWise SVG composition parsed into grouped color layers for step-by-step study.",
      canvas: {
        width: parsedCanvas?.width || fallback.canvas.width,
        height: parsedCanvas?.height || fallback.canvas.height,
        background: fallback.canvas.background,
        defs: defsSegments.filter(Boolean).join(""),
      },
      palette,
      layers: layers.length ? layers : cloneLayers(fallback.layers),
      analysis: buildCompositionAnalysis(layers, warnings, analysisMetadata),
    };
  }

  function parseCompositionViewBox(viewBox) {
    const match = cleanText(viewBox).match(
      /^(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/
    );
    if (!match) {
      return null;
    }
    return {
      width: clampNumber(Number(match[3]) || 0, 320, 2400),
      height: clampNumber(Number(match[4]) || 0, 320, 2400),
    };
  }

  function buildCompositionAnalysis(layers, warnings, analysisMetadata) {
    const warningText =
      Array.isArray(warnings) && warnings.length ? warnings.join(" · ") : "";
    const reflectionNote = analysisMetadata?.hasReflection
      ? "Reflection was detected in local analysis, so mirrored passages should be checked carefully."
      : "";

    return {
      intro:
        "Paintscape parsed the raw SVG response into grouped layers so the source photo and the generated structure can still be compared side by side.",
      sections: [
        {
          title: "Composition",
          body: `The SVG response resolved into ${layers.length || 0} grouped color layers ordered back to front.`,
          note: reflectionNote,
        },
        {
          title: "Rendering",
          body: "Each <g id=\"...\"> layer was translated into the existing Paintscape study cards and canvas controls.",
          note: "",
        },
        {
          title: "Verification",
          body: warningText || "The composition passed the PaintWise verification checks without blocking errors.",
          note: "",
        },
      ],
    };
  }

  function serializeCompositionElement(element) {
    if (!element || typeof element !== "object") {
      return "";
    }

    const type = cleanText(element.type).toLowerCase();
    if (!type || type === "defs") {
      return "";
    }

    const attrs = stringifyCompositionAttributes(element.attrs);
    const attrsPrefix = attrs ? ` ${attrs}` : "";

    if (type === "g") {
      const children = Array.isArray(element.children)
        ? element.children.map((child) => serializeCompositionElement(child)).join("")
        : "";
      return children ? `<g${attrsPrefix}>${children}</g>` : "";
    }

    if (type === "text") {
      const text =
        element?.attrs?.children ??
        element?.text ??
        element?.content ??
        "";
      return `<text${attrsPrefix}>${escapeHtml(text)}</text>`;
    }

    if (
      ["rect", "circle", "ellipse", "path", "line", "polygon", "polyline", "use"].includes(type)
    ) {
      return `<${type}${attrsPrefix} />`;
    }

    return "";
  }

  function stringifyCompositionAttributes(attrs) {
    if (!attrs || typeof attrs !== "object") {
      return "";
    }

    return Object.entries(attrs)
      .map(([key, value]) => {
        if (value === null || value === undefined || value === false) {
          return "";
        }
        if (typeof value === "object") {
          return "";
        }
        const name = key === "viewBox" ? "viewBox" : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
        return `${name}="${escapeAttribute(String(value))}"`;
      })
      .filter(Boolean)
      .join(" ");
  }

  function findCompositionLayerColor(elements) {
    if (!Array.isArray(elements)) {
      return "";
    }

    for (const element of elements) {
      const fill = normalizeHex(extractFirstHexFromValue(element?.attrs?.fill));
      if (fill) {
        return fill;
      }
      const stroke = normalizeHex(extractFirstHexFromValue(element?.attrs?.stroke));
      if (stroke) {
        return stroke;
      }
      if (Array.isArray(element?.children)) {
        const childColor = findCompositionLayerColor(element.children);
        if (childColor) {
          return childColor;
        }
      }
    }

    return "";
  }

  function extractFirstHexFromValue(value) {
    const match = String(value || "").match(/#(?:[0-9a-fA-F]{6})/);
    return match ? match[0] : "";
  }

  function inferStudyLayerType(name) {
    const normalized = cleanText(name).toLowerCase();
    if (/sky|base|wash|background/.test(normalized)) return "wash";
    if (/cloud|reflection|shadow|volume/.test(normalized)) return "volume";
    if (/building|pole|horizon|geometry|shape/.test(normalized)) return "geometry";
    if (/bird|detail|accent|texture/.test(normalized)) {
      return /texture/.test(normalized) ? "texture" : "detail";
    }
    return "wash";
  }

  function buildCompositionPaintStep(name, type, color) {
    const layerLabel = cleanText(name) || "this layer";
    const colorLabel = normalizeHex(color) || color || "the layer color";
    if (type === "detail") {
      return `Use a small detail brush to place ${layerLabel.toLowerCase()} with ${colorLabel}.`;
    }
    if (type === "geometry") {
      return `Lock in ${layerLabel.toLowerCase()} with a controlled edge and ${colorLabel}.`;
    }
    if (type === "volume") {
      return `Build ${layerLabel.toLowerCase()} with a softer pass using ${colorLabel}.`;
    }
    return `Lay in ${layerLabel.toLowerCase()} as a broad wash using ${colorLabel}.`;
  }

  function normalizeStudy(payload, fallbackStudy) {
    const fallback = fallbackStudy || DEFAULT_STUDY;
    const canvas = normalizeCanvas(payload?.canvas, fallback.canvas);
    const palette = normalizePalette(payload?.palette, fallback.palette);
    const layers = normalizeLayers(payload?.layers, fallback.layers);
    return {
      title: cleanText(payload?.title) || fallback.title,
      summary: cleanText(payload?.summary) || fallback.summary,
      canvas,
      palette,
      layers,
      analysis: normalizeAnalysis(payload?.analysis, fallback.analysis),
    };
  }

  function normalizeCanvas(canvas, fallback) {
    return {
      width: clampNumber(Number(canvas?.width) || fallback.width, 320, 2400),
      height: clampNumber(Number(canvas?.height) || fallback.height, 320, 2400),
      background: normalizeHex(canvas?.background) || fallback.background,
      defs: sanitizeSvgFragment(canvas?.defs) || fallback.defs,
    };
  }

  function normalizePalette(palette, fallbackPalette) {
    if (!Array.isArray(palette) || !palette.length) {
      return clonePalette(fallbackPalette);
    }
    return palette.slice(0, 8).map((swatch, index) => ({
      hex:
        normalizeHex(swatch?.hex) ||
        fallbackPalette[index % fallbackPalette.length]?.hex ||
        "#C9B3AA",
      name: cleanText(swatch?.name) || fallbackPalette[index % fallbackPalette.length]?.name || `Swatch ${index + 1}`,
      usage:
        cleanText(swatch?.usage) ||
        fallbackPalette[index % fallbackPalette.length]?.usage ||
        "Support wash",
    }));
  }

  function normalizeLayers(layers, fallbackLayers) {
    if (!Array.isArray(layers) || !layers.length) {
      return cloneLayers(fallbackLayers);
    }

    const normalized = layers
      .slice(0, 12)
      .map((layer, index) => ({
        id: Number(layer?.id) || index + 1,
        order: Number(layer?.order) || index + 1,
        name: cleanText(layer?.name) || fallbackLayers[index]?.name || `Layer ${index + 1}`,
        type: cleanText(layer?.type) || fallbackLayers[index]?.type || "wash",
        paintStep:
          cleanText(layer?.paintStep) ||
          cleanText(layer?.paint_step) ||
          fallbackLayers[index]?.paintStep ||
          "Paint this pass in sequence.",
        description:
          cleanText(layer?.description) ||
          fallbackLayers[index]?.description ||
          "The study engine returned no description for this layer.",
        color:
          normalizeHex(layer?.color) ||
          fallbackLayers[index]?.color ||
          "#C9B3AA",
        opacity: clampNumber(Number(layer?.opacity) || fallbackLayers[index]?.opacity || 0.8, 0.05, 1),
        blend: cleanBlend(layer?.blend) || fallbackLayers[index]?.blend || "normal",
        visible:
          typeof layer?.visible === "boolean"
            ? layer.visible
            : fallbackLayers[index]?.visible ?? true,
        markup:
          sanitizeSvgFragment(layer?.markup) ||
          sanitizeSvgFragment(layer?.svg) ||
          fallbackLayers[index]?.markup ||
          "",
      }))
      .filter((layer) => layer.markup);

    return normalized.length
      ? normalized
          .sort((left, right) => left.order - right.order)
          .map((layer, index) => ({
            ...layer,
            order: index + 1,
          }))
      : cloneLayers(fallbackLayers);
  }

  function normalizeAnalysis(analysis, fallbackAnalysis) {
    return {
      intro: cleanText(analysis?.intro) || fallbackAnalysis.intro,
      sections:
        Array.isArray(analysis?.sections) && analysis.sections.length
          ? analysis.sections.slice(0, 5).map((section, index) => ({
              title:
                cleanText(section?.title) ||
                fallbackAnalysis.sections[index]?.title ||
                `Section ${index + 1}`,
              body:
                cleanText(section?.body) ||
                fallbackAnalysis.sections[index]?.body ||
                "The study engine returned no body copy for this section.",
              note:
                cleanText(section?.note) ||
                fallbackAnalysis.sections[index]?.note ||
                "",
            }))
        : cloneAnalysis(fallbackAnalysis).sections,
    };
  }

  function normalizePromptPreset(promptPreset, fallbackPreset) {
    const fallback = fallbackPreset || {
      version: "",
      label: "",
      family: "",
      source: "",
      notes: "",
    };
    return {
      version: cleanText(promptPreset?.version) || fallback.version,
      label: cleanText(promptPreset?.label) || fallback.label,
      family: cleanText(promptPreset?.family) || fallback.family,
      source: cleanText(promptPreset?.source) || fallback.source,
      notes: cleanText(promptPreset?.notes) || fallback.notes,
    };
  }

  function normalizePipeline(pipeline, fallbackPipeline) {
    const fallback = fallbackPipeline || {
      draftsmanReady: false,
      painterReady: false,
      painterError: "",
    };
    return {
      draftsmanReady:
        typeof pipeline?.draftsmanReady === "boolean"
          ? pipeline.draftsmanReady
          : fallback.draftsmanReady,
      painterReady:
        typeof pipeline?.painterReady === "boolean"
          ? pipeline.painterReady
          : fallback.painterReady,
      painterError: cleanText(pipeline?.painterError) || fallback.painterError,
    };
  }

  function buildPendingStudy({ file, image, palette, colorAnalysis }) {
    const width = clampNumber(image.naturalWidth || image.width, 600, 1600);
    const height = clampNumber(image.naturalHeight || image.height, 600, 2000);
    const light = palette[0]?.hex || "#F2E8E1";
    const wash = palette[1]?.hex || "#D7C0B1";
    const secondary = palette[2]?.hex || lightenHex(wash, 4);
    const reflectionDetected = Boolean(colorAnalysis?.reflectionHint?.detected);

    return {
      title: formatTitleFromFilename(file.name),
      summary:
        "Reference captured. Paintscape is reading the image now, and the structure panel will wait until the layer study is real.",
      canvas: {
        width,
        height,
        background: lightenHex(light, 8),
        defs: [
          `<linearGradient id="pending-wash" x1="0%" y1="0%" x2="0%" y2="100%">`,
          `<stop offset="0%" stop-color="${lightenHex(light, 12)}" />`,
          `<stop offset="100%" stop-color="${secondary}" />`,
          `</linearGradient>`,
        ].join(""),
      },
      palette,
      layers: [],
      analysis: {
        intro:
          "Paintscape has the reference, dimensions, and local color readback. The layer list remains empty until the raw SVG pipeline returns something structural enough to trust.",
        sections: [
          {
            title: "Reference Locked",
            body: "The source image is pinned to the workspace so scale, measurement, and visual comparison remain stable while analysis runs.",
            note: "",
          },
          {
            title: "Palette Readback",
            body: "Local analysis has already extracted the broad palette and value flow, which helps the later structural pass stay anchored to the real image.",
            note: reflectionDetected
              ? "A reflection pattern was detected locally, so mirrored forms will be checked separately during structure analysis."
              : "",
          },
          {
            title: "Waiting for Structure",
            body: "No provisional SVG is shown here. The right panel will stay neutral until Paintscape has a real layer study to inspect or export.",
            note: "",
          },
        ],
      },
    };
  }

  function getActiveLayer() {
    return getLayer(state.activeLayerId) || state.layers[0] || null;
  }

  function getLayer(id) {
    return state.layers.find((layer) => layer.id === id);
  }

  function buildSwatch(layer) {
    return `
      <div class="swatch" style="background:${layer.color}">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <filter id="swatch-blur-${layer.id}" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="6" />
            </filter>
          </defs>
          <path d="M-10,30 Q 40,-20 90,40 T 120,90 Q 50,130 -10,80 Z" fill="#4A3C39" filter="url(#swatch-blur-${layer.id})" opacity="0.1" />
          <path d="M10,-10 Q 70,20 80,70 T 20,120 Q -30,70 10,-10 Z" fill="#B88A82" filter="url(#swatch-blur-${layer.id})" opacity="0.15" />
        </svg>
      </div>
    `;
  }

  function buildEmptyStudy() {
    return {
      title: "Paintscape Workspace",
      summary:
        "Build a simplified SVG study from any reference image, then compare the source and the generated layers side by side.",
      canvas: {
        width: 1000,
        height: 1500,
        background: "#FFFEFE",
        defs: "",
      },
      palette: [
        { hex: "#F5EBE9", name: "Paper Base", usage: "Background" },
        { hex: "#EADFDD", name: "Soft Grid", usage: "Measurement overlay" },
        { hex: "#B88A82", name: "Warm Accent", usage: "UI scaffolding" },
      ],
      layers: [],
      analysis: {
        intro:
          "Upload a reference to generate a structured SVG study, or use the sample demo when you want to inspect a completed example.",
        sections: [
          {
            title: "Reference First",
            body: "Start with any image you want to study. Paintscape will keep the source visible beside the generated SVG layers.",
            note: "",
          },
          {
            title: "Layered Output",
            body: "The generated study is organized back to front so you can follow the painting sequence clearly.",
            note: "",
          },
          {
            title: "Measurement Tools",
            body: "Use grid and measure mode to translate proportions onto your selected paper size.",
            note: "",
          },
        ],
      },
    };
  }

  function buildDemoStudy() {
    return {
      title: "Sample Layer Study",
      summary:
        "A sample paint-order SVG guide showing how Paintscape breaks an image into back-to-front color layers, structural masses, and finishing details for step-by-step study.",
      canvas: {
        width: 800,
        height: 1200,
        background: "#FFFFFF",
        defs: [
          `<linearGradient id="realSkyGrad" x1="0%" y1="100%" x2="0%" y2="0%">`,
          `<stop offset="0%" stop-color="#5d85a6" />`,
          `<stop offset="50%" stop-color="#8ba5b8" />`,
          `<stop offset="85%" stop-color="#e3bca5" />`,
          `<stop offset="100%" stop-color="#d69c7a" />`,
          `</linearGradient>`,
          `<linearGradient id="puddleSkyGrad" x1="0%" y1="0%" x2="0%" y2="100%">`,
          `<stop offset="0%" stop-color="#303b47" />`,
          `<stop offset="50%" stop-color="#4c5e6e" />`,
          `<stop offset="85%" stop-color="#a38270" />`,
          `<stop offset="100%" stop-color="#8c644d" />`,
          `</linearGradient>`,
          `<filter id="reflection-soften" x="-20%" y="-20%" width="140%" height="140%">`,
          `<feGaussianBlur stdDeviation="1.8" />`,
          `</filter>`,
        ].join(""),
      },
      palette: [
        { hex: "#8BA5B8", name: "Cerulean Grey", usage: "Real sky wash" },
        { hex: "#4C5E6E", name: "Payne's Reflection", usage: "Reflected sky wash" },
        { hex: "#D4AA8C", name: "Warm Cloud Peach", usage: "Cloud midtones" },
        { hex: "#C99871", name: "Golden Concrete", usage: "Building planes" },
        { hex: "#192026", name: "Dry Brush Asphalt", usage: "Puddle texture and deep accents" },
        { hex: "#FCF0E1", name: "Lifted Light", usage: "Cloud highlights" },
      ],
      layers: [
        {
          id: 1,
          order: 1,
          name: "Real Sky Base",
          type: "wash",
          paintStep: "Wet the lower half and lay in the clear sky gradient first.",
          description: "The cleanest sky wash sits below the horizon so the reflection has a brighter counterpart to answer.",
          color: "#8BA5B8",
          opacity: 1,
          blend: "normal",
          visible: true,
          markup: `<rect x="0" y="580" width="800" height="620" fill="url(#realSkyGrad)" />`,
        },
        {
          id: 2,
          order: 2,
          name: "Reflected Sky Base",
          type: "wash",
          paintStep: "Paint the puddle sky as a second base wash, slightly darker and muddier than the real sky.",
          description: "This establishes the reflected half before any cloud or building geometry is painted.",
          color: "#4C5E6E",
          opacity: 1,
          blend: "normal",
          visible: true,
          markup: `<rect x="0" y="0" width="800" height="580" fill="url(#puddleSkyGrad)" />`,
        },
        {
          id: 3,
          order: 3,
          name: "Cloud Volumes",
          type: "volume",
          paintStep: "Build the cloud bodies as soft, irregular masses with transparent overlaps.",
          description: "The cloud volumes are painted as two mirrored atmospheres: brighter below, cooler and more muted above.",
          color: "#D4AA8C",
          opacity: 0.88,
          blend: "multiply",
          visible: true,
          markup: [
            `<g style="mix-blend-mode:multiply">`,
            `<path d="M-50,780 Q100,730 200,830 T400,780 T600,860 T850,800 L850,1200 L-50,1200 Z" fill="#8ca0b3" opacity="0.58"/>`,
            `<path d="M400,830 Q550,780 650,880 T850,830 L850,1200 L400,1200 Z" fill="#7d7b85" opacity="0.7"/>`,
            `<path d="M-20,830 Q80,800 150,880 T300,900 T450,980 L-20,980 Z" fill="#d4aa8c" opacity="0.84"/>`,
            `<path d="M500,930 C600,860 700,900 750,980 S850,1030 850,1130 L500,1130 Z" fill="#cf9c78" opacity="0.9"/>`,
            `<path d="M0,900 Q60,860 120,930 T220,960 L0,960 Z" fill="#fcf0e1" opacity="0.94"/>`,
            `<path d="M550,1000 C620,960 680,1000 720,1060 S820,1080 850,1130 L550,1130 Z" fill="#f5e1cc" opacity="0.92"/>`,
            `<circle cx="100" cy="1030" r="80" fill="#fcf0e1" opacity="0.9" />`,
            `<circle cx="200" cy="1080" r="110" fill="#fcf0e1" opacity="0.82" />`,
            `<circle cx="650" cy="1100" r="100" fill="#fcf0e1" opacity="0.9" />`,
            `<path d="M-50,350 Q100,400 200,300 T400,350 T600,270 T850,330 L850,0 L-50,0 Z" fill="#586775" opacity="0.6" filter="url(#reflection-soften)"/>`,
            `<path d="M350,300 Q500,350 600,250 T850,300 L850,0 L350,0 Z" fill="#5b5763" opacity="0.7" filter="url(#reflection-soften)"/>`,
            `<path d="M-20,300 Q80,330 150,250 T300,230 T450,150 L-20,150 Z" fill="#a6846c" opacity="0.8" filter="url(#reflection-soften)"/>`,
            `<path d="M450,200 C550,270 650,230 700,150 S800,100 850,0 L450,0 Z" fill="#a1775a" opacity="0.9" filter="url(#reflection-soften)"/>`,
            `<path d="M0,230 Q60,270 120,200 T220,170 L0,170 Z" fill="#d1beab" opacity="0.84" />`,
            `<path d="M500,130 C570,170 630,130 670,70 S770,50 800,0 L500,0 Z" fill="#c4b09d" opacity="0.8" />`,
            `<circle cx="100" cy="100" r="80" fill="#d1beab" opacity="0.78" />`,
            `<circle cx="200" cy="50" r="110" fill="#d1beab" opacity="0.72" />`,
            `<circle cx="650" cy="30" r="100" fill="#d1beab" opacity="0.78" />`,
            `</g>`,
          ].join(""),
        },
        {
          id: 4,
          order: 4,
          name: "Building Geometry",
          type: "geometry",
          paintStep: "Drop in the architectural blocks once the washes are dry and the horizon cut is decided.",
          description: "These crisp planes are the hard-edge backbone of the reflection study and should be painted as flat, controlled shapes.",
          color: "#C99871",
          opacity: 0.96,
          blend: "normal",
          visible: true,
          markup: [
            `<g>`,
            `<path d="M-10,480 L810,480 L810,680 L-10,680 Z" fill="#4d4743" />`,
            `<rect x="-10" y="520" width="180" height="60" fill="#a67b58" />`,
            `<rect x="180" y="500" width="120" height="80" fill="#b88a65" />`,
            `<rect x="310" y="470" width="300" height="110" fill="#c4946e" />`,
            `<rect x="620" y="500" width="100" height="80" fill="#9c7250" />`,
            `<rect x="-10" y="580" width="180" height="70" fill="#c99871" />`,
            `<rect x="180" y="580" width="120" height="90" fill="#dea97e" />`,
            `<rect x="310" y="580" width="300" height="120" fill="#ebaa78" />`,
            `<rect x="620" y="580" width="100" height="90" fill="#b58259" />`,
            `<g fill="#2b2826">`,
            `<rect x="20" y="530" width="40" height="15" />`,
            `<rect x="80" y="530" width="40" height="15" />`,
            `<rect x="20" y="600" width="40" height="15" />`,
            `<rect x="80" y="600" width="40" height="15" />`,
            `<rect x="190" y="510" width="30" height="20" />`,
            `<rect x="240" y="510" width="30" height="20" />`,
            `<rect x="190" y="610" width="30" height="20" />`,
            `<rect x="240" y="610" width="30" height="20" />`,
            `<rect x="330" y="490" width="60" height="25" />`,
            `<rect x="420" y="490" width="60" height="25" />`,
            `<rect x="330" y="620" width="60" height="25" />`,
            `<rect x="420" y="620" width="60" height="25" />`,
            `<rect x="520" y="480" width="80" height="100" opacity="0.6"/>`,
            `<rect x="520" y="580" width="80" height="110" opacity="0.6"/>`,
            `<rect x="610" y="660" width="190" height="40" fill="#1f1d1b" />`,
            `<rect x="610" y="450" width="190" height="50" fill="#1f1d1b" />`,
            `</g>`,
            `<path d="M-10,578 L810,578 L810,582 L-10,582 Z" fill="#202b36" opacity="0.8"/>`,
            `</g>`,
          ].join(""),
        },
        {
          id: 5,
          order: 5,
          name: "Puddle Texture",
          type: "texture",
          paintStep: "Use dry-brush texture and broken marks over the reflected half once the structural blocks are set.",
          description: "These gritty sweeps sell the puddle surface and keep the reflection from reading as a perfect mirror.",
          color: "#192026",
          opacity: 0.7,
          blend: "multiply",
          visible: true,
          markup: [
            `<g style="mix-blend-mode:multiply">`,
            `<path d="M0,0 L800,0 L800,250 Q600,100 400,180 T0,200 Z" fill="#192026" opacity="0.72" />`,
            `<path d="M-50,80 Q200,10 450,150 T850,250" fill="none" stroke="#68737a" stroke-width="40" stroke-dasharray="10, 20" opacity="0.3" />`,
            `<path d="M-50,60 Q200,-10 450,130 T850,230" fill="none" stroke="#48545e" stroke-width="60" stroke-dasharray="5, 15, 20, 10" opacity="0.42" />`,
            `<path d="M100,0 Q300,50 600,150 T850,180" fill="none" stroke="#87959e" stroke-width="15" stroke-dasharray="40, 60" opacity="0.24" />`,
            `<circle cx="200" cy="50" r="2" fill="#ffffff" opacity="0.3"/>`,
            `<circle cx="250" cy="80" r="1.5" fill="#ffffff" opacity="0.2"/>`,
            `<circle cx="180" cy="120" r="3" fill="#000000" opacity="0.4"/>`,
            `<circle cx="400" cy="150" r="2" fill="#000000" opacity="0.5"/>`,
            `<circle cx="550" cy="220" r="1" fill="#ffffff" opacity="0.3"/>`,
            `<circle cx="650" cy="180" r="2" fill="#000000" opacity="0.4"/>`,
            `<circle cx="750" cy="250" r="1.5" fill="#ffffff" opacity="0.2"/>`,
            `</g>`,
          ].join(""),
        },
        {
          id: 6,
          order: 6,
          name: "Pole, Birds, and Calligraphy",
          type: "detail",
          paintStep: "Finish with the straight pole, tiny birds, and the smallest calligraphic marks last.",
          description: "These final dark details are the smallest shape family in the study, so they stay isolated in the final pass.",
          color: "#141312",
          opacity: 1,
          blend: "normal",
          visible: true,
          markup: [
            `<g fill="#141312">`,
            `<rect x="160" y="250" width="3" height="700" />`,
            `<path d="M145,260 L178,260 L175,250 L148,250 Z" />`,
            `<rect x="150" y="260" width="5" height="6" />`,
            `<rect x="160" y="260" width="3" height="6" />`,
            `<rect x="168" y="260" width="5" height="6" />`,
            `<path d="M145,940 L178,940 L175,950 L148,950 Z" />`,
            `<rect x="150" y="934" width="5" height="6" />`,
            `<rect x="160" y="934" width="3" height="6" />`,
            `<rect x="168" y="934" width="5" height="6" />`,
            `<path d="M220,250 Q225,255 230,250 Q225,252 220,250 Z" />`,
            `<path d="M350,260 Q355,265 360,260 Q355,262 350,260 Z" />`,
            `<path d="M500,320 Q505,325 510,320 Q505,322 500,320 Z" />`,
            `<path d="M680,240 Q685,245 690,240 Q685,242 680,240 Z" />`,
            `<path d="M140,840 Q145,845 150,840 Q145,842 140,840 Z" />`,
            `<path d="M210,870 Q215,875 220,870 Q215,872 210,870 Z" />`,
            `<path d="M320,880 Q325,885 330,880 Q325,882 320,880 Z" />`,
            `<path d="M550,890 Q555,895 560,890 Q555,892 550,890 Z" />`,
            `<path d="M700,880 Q705,885 710,880 Q705,882 700,880 Z" />`,
            `<path d="M480,480 C485,470 495,470 495,480 L480,480 Z" />`,
            `<path d="M480,580 C485,590 495,590 495,580 L480,580 Z" />`,
            `</g>`,
          ].join(""),
        },
      ],
      analysis: {
        intro:
          "This sample shows the kind of output Paintscape is built to generate: real SVG layers in paint order, grouped so the source image and the simplified study can be compared side by side.",
        sections: [
          {
            title: "Dual Wash Foundation",
            body: "The study begins with two separate sky washes because the reflected half needs its own darker, murkier base before any mirrored cloud forms are painted.",
            note: "The horizon cut should stay sharp, even if the cloud edges remain soft and uneven.",
          },
          {
            title: "Cloud Massing",
            body: "The cloud families are treated as large transparent volumes that overlap, multiply, and shift in temperature between the real sky and the reflected sky.",
            note: "",
          },
          {
            title: "Architectural Scaffold",
            body: "The building geometry is isolated into one controlled pass so the hard-edged forms can be painted after the washes dry, using flatter value blocks and dark inserts.",
            note: "",
          },
          {
            title: "Surface Interference",
            body: "The puddle texture sits on top of the reflection rather than inside it, which is why the gritty dry-brush marks are separated from both the clouds and the building masses.",
            note: "",
          },
        ],
      },
    };
  }

  function makeSurfaceState() {
    return { zoom: 1, panX: 0, panY: 0, measurePoints: [], hoverPoint: null };
  }

  function cloneCanvas(canvas) {
    return { ...canvas };
  }

  function cloneLayers(layers) {
    return layers.map((layer) => ({ ...layer }));
  }

  function clonePalette(palette) {
    return palette.map((swatch) => ({ ...swatch }));
  }

  function cloneAnalysis(analysis) {
    return {
      intro: analysis.intro,
      sections: analysis.sections.map((section) => ({ ...section })),
    };
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
      reader.readAsDataURL(file);
    });
  }

  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Failed to decode image"));
      image.src = dataUrl;
    });
  }

  function analyzeUploadedImage(image) {
    const maxDimension = 2000;
    let width = image.naturalWidth || image.width;
    let height = image.naturalHeight || image.height;
    if (width > maxDimension || height > maxDimension) {
      const scale = maxDimension / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = width;
    canvas.height = height;
    context.drawImage(image, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);
    return analyzeImage(imageData, width, height);
  }

  function buildPaletteFromAnalysisMetadata(analysisMetadata) {
    const centroids = Array.isArray(analysisMetadata?.centroids)
      ? analysisMetadata.centroids
      : [];

    const palette = centroids
      .slice(0, 8)
      .map((centroid) => ({
        rgb: centroid,
        hex: rgbToHex(centroid[0], centroid[1], centroid[2]),
        luminance: relativeLuminance(centroid[0], centroid[1], centroid[2]),
      }))
      .sort((left, right) => right.luminance - left.luminance)
      .filter((swatch, index, items) =>
        items.findIndex((candidate) => colorDistance(candidate.hex, swatch.hex) < 24) === index
      )
      .slice(0, 6);

    const normalized = palette.length
      ? palette
      : [
          { hex: "#F5EBE9" },
          { hex: "#F0E3E0" },
          { hex: "#EADFDD" },
          { hex: "#B88A82" },
          { hex: "#4A3C39" },
        ];

    return normalized.map((swatch, index) => {
      const [r, g, b] = hexToRgb(swatch.hex);
      const hsl = rgbToHsl(r, g, b);
      return {
        hex: swatch.hex,
        name: describeColor(hsl, index),
        usage:
          [
            "Paper base",
            "Primary wash",
            "Secondary wash",
            "Structural mass",
            "Texture pass",
            "Final accents",
          ][index] || "Support pass",
      };
    });
  }

  function buildLegacyColorAnalysisFromAnalysisMetadata(analysisMetadata, palette) {
    return {
      palette: palette.map((swatch, index) => ({
        role:
          [
            "paper-base",
            "primary-wash",
            "secondary-wash",
            "structural-mass",
            "texture-pass",
            "final-accents",
          ][index] || `support-${index + 1}`,
        hex: swatch.hex,
        name: swatch.name,
        usage: swatch.usage,
      })),
      reflectionHint: {
        detected: Boolean(analysisMetadata?.hasReflection),
        axisYPercent:
          Number.isFinite(Number(analysisMetadata?.horizonY)) && Number(analysisMetadata?.height)
            ? Number(((analysisMetadata.horizonY / analysisMetadata.height) * 100).toFixed(1))
            : null,
        confidence: analysisMetadata?.hasReflection ? 0.82 : 0.18,
      },
    };
  }

  function extractPaletteFromImage(image) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const width = 72;
    const height = Math.max(72, Math.round((image.height / image.width) * width));
    canvas.width = width;
    canvas.height = height;
    context.drawImage(image, 0, 0, width, height);

    const pixels = context.getImageData(0, 0, width, height).data;
    const buckets = new Map();
    for (let index = 0; index < pixels.length; index += 16) {
      const alpha = pixels[index + 3];
      if (alpha < 180) {
        continue;
      }
      const r = pixels[index];
      const g = pixels[index + 1];
      const b = pixels[index + 2];
      const key = `${quantize(r)}-${quantize(g)}-${quantize(b)}`;
      const bucket = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      buckets.set(key, bucket);
    }

    const swatches = Array.from(buckets.values())
      .map((bucket) => ({
        count: bucket.count,
        r: bucket.r / bucket.count,
        g: bucket.g / bucket.count,
        b: bucket.b / bucket.count,
      }))
      .sort((left, right) => right.count - left.count);

    const palette = [];
    swatches.forEach((swatch) => {
      const hex = rgbToHex(swatch.r, swatch.g, swatch.b);
      const distinct = palette.every((existing) => colorDistance(existing.hex, hex) > 42);
      if (distinct && palette.length < 6) {
        palette.push({ hex, ...rgbToHsl(swatch.r, swatch.g, swatch.b) });
      }
    });

    while (palette.length < 6) {
      const base = palette[palette.length - 1] || { h: 18, s: 20, l: 76 };
      const derived = {
        h: (base.h + 22) % 360,
        s: clampNumber(base.s + (palette.length % 2 === 0 ? 10 : -6), 8, 65),
        l: clampNumber(base.l + (palette.length < 2 ? 10 : -12), 18, 90),
      };
      palette.push({ ...derived, hex: hslToHex(derived.h, derived.s, derived.l) });
    }

    return palette
      .sort((left, right) => right.l - left.l)
      .map((swatch, index) => ({
        hex: swatch.hex,
        name: describeColor(swatch, index),
        usage:
          [
            "Paper base",
            "Primary wash",
            "Secondary wash",
            "Structural mass",
            "Texture pass",
            "Final accents",
          ][index] || "Support pass",
      }));
  }

  function buildPixelAnalysis(image, palette) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const width = 96;
    const height = Math.max(72, Math.round((image.height / image.width) * width));
    canvas.width = width;
    canvas.height = height;
    context.drawImage(image, 0, 0, width, height);

    const pixels = context.getImageData(0, 0, width, height).data;
    const verticalBands = buildDirectionalBands(pixels, width, height, "vertical", 4);
    const horizontalBands = buildDirectionalBands(pixels, width, height, "horizontal", 3);
    const contrastRows = detectContrastRows(pixels, width, height);
    const darkAnchors = detectDarkAnchors(pixels, width, height);
    const reflectionHint = detectReflectionHint(verticalBands, contrastRows);

    return {
      sampleSize: { width, height },
      averageColor: buildRegionStats(pixels, width, height, 0, 0, width, height),
      palette: palette.map((swatch, index) => ({
        role:
          [
            "paper-base",
            "primary-wash",
            "secondary-wash",
            "structural-mass",
            "texture-pass",
            "final-accents",
          ][index] || `support-${index + 1}`,
        hex: swatch.hex,
        name: swatch.name,
        usage: swatch.usage,
      })),
      verticalBands,
      horizontalBands,
      contrastRows,
      darkAnchors,
      reflectionHint,
    };
  }

  function detectReflectionHint(verticalBands, contrastRows) {
    if (!Array.isArray(verticalBands) || verticalBands.length < 4) {
      return { detected: false, axisYPercent: null, confidence: 0 };
    }

    const top = verticalBands[0];
    const upperMid = verticalBands[1];
    const lowerMid = verticalBands[2];
    const bottom = verticalBands[3];
    const outerSimilarity = Math.max(0, 140 - colorDistance(top.hex, bottom.hex)) / 140;
    const innerSimilarity =
      Math.max(0, 140 - colorDistance(upperMid.hex, lowerMid.hex)) / 140;
    const strongestAxis = Array.isArray(contrastRows)
      ? contrastRows
          .filter((row) => row.yPercent >= 30 && row.yPercent <= 70)
          .sort((left, right) => right.strength - left.strength)[0]
      : null;
    const axisStrength = strongestAxis
      ? clampNumber(strongestAxis.strength / 160, 0, 1)
      : 0;
    const confidence = Number(
      clampNumber(outerSimilarity * 0.38 + innerSimilarity * 0.37 + axisStrength * 0.25, 0, 1).toFixed(3)
    );

    return {
      detected: confidence >= 0.46,
      axisYPercent: strongestAxis && confidence >= 0.46 ? strongestAxis.yPercent : null,
      confidence,
    };
  }

  function buildDirectionalBands(pixels, width, height, direction, count) {
    return Array.from({ length: count }, (_, index) => {
      if (direction === "vertical") {
        const startY = Math.floor((height / count) * index);
        const endY = Math.floor((height / count) * (index + 1));
        return {
          label: ["top", "upper-mid", "lower-mid", "bottom"][index] || `band-${index + 1}`,
          startPercent: Number(((startY / height) * 100).toFixed(1)),
          endPercent: Number(((endY / height) * 100).toFixed(1)),
          ...buildRegionStats(pixels, width, height, 0, startY, width, Math.max(1, endY - startY)),
        };
      }

      const startX = Math.floor((width / count) * index);
      const endX = Math.floor((width / count) * (index + 1));
      return {
        label: ["left", "center", "right"][index] || `band-${index + 1}`,
        startPercent: Number(((startX / width) * 100).toFixed(1)),
        endPercent: Number(((endX / width) * 100).toFixed(1)),
        ...buildRegionStats(pixels, width, height, startX, 0, Math.max(1, endX - startX), height),
      };
    });
  }

  function buildRegionStats(pixels, width, height, startX, startY, regionWidth, regionHeight) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumLuma = 0;
    let count = 0;

    for (let y = startY; y < startY + regionHeight; y += 1) {
      for (let x = startX; x < startX + regionWidth; x += 1) {
        const offset = (y * width + x) * 4;
        const alpha = pixels[offset + 3];
        if (alpha < 180) {
          continue;
        }
        const r = pixels[offset];
        const g = pixels[offset + 1];
        const b = pixels[offset + 2];
        sumR += r;
        sumG += g;
        sumB += b;
        sumLuma += relativeLuminance(r, g, b);
        count += 1;
      }
    }

    if (!count) {
      return { hex: "#C9B3AA", lightness: 70, saturation: 18, averageLuminance: 0 };
    }

    const r = sumR / count;
    const g = sumG / count;
    const b = sumB / count;
    const hsl = rgbToHsl(r, g, b);
    return {
      hex: rgbToHex(r, g, b),
      lightness: Number(hsl.l.toFixed(1)),
      saturation: Number(hsl.s.toFixed(1)),
      averageLuminance: Number((sumLuma / count).toFixed(3)),
    };
  }

  function detectContrastRows(pixels, width, height) {
    const rows = [];

    for (let y = 0; y < height; y += 1) {
      rows.push(buildRegionStats(pixels, width, height, 0, y, width, 1));
    }

    const candidates = [];
    for (let y = 1; y < rows.length; y += 1) {
      const prev = rows[y - 1];
      const current = rows[y];
      const strength =
        Math.abs(current.averageLuminance - prev.averageLuminance) * 280 +
        colorDistance(current.hex, prev.hex) / 2;
      candidates.push({
        yPercent: Number(((y / height) * 100).toFixed(1)),
        strength: Number(strength.toFixed(2)),
        hexAbove: prev.hex,
        hexBelow: current.hex,
      });
    }

    const selected = [];
    candidates
      .sort((left, right) => right.strength - left.strength)
      .forEach((candidate) => {
        const separated = selected.every(
          (entry) => Math.abs(entry.yPercent - candidate.yPercent) >= 7
        );
        if (separated && selected.length < 5) {
          selected.push(candidate);
        }
      });

    return selected.sort((left, right) => left.yPercent - right.yPercent);
  }

  function detectDarkAnchors(pixels, width, height) {
    const cols = 6;
    const rows = 6;
    const cellWidth = Math.max(1, Math.floor(width / cols));
    const cellHeight = Math.max(1, Math.floor(height / rows));
    const anchors = [];

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const startX = col * cellWidth;
        const startY = row * cellHeight;
        let weightedDarkness = 0;
        let weightedX = 0;
        let weightedY = 0;
        let hits = 0;

        for (let y = startY; y < Math.min(height, startY + cellHeight); y += 1) {
          for (let x = startX; x < Math.min(width, startX + cellWidth); x += 1) {
            const offset = (y * width + x) * 4;
            const alpha = pixels[offset + 3];
            if (alpha < 180) {
              continue;
            }
            const r = pixels[offset];
            const g = pixels[offset + 1];
            const b = pixels[offset + 2];
            const luminance = relativeLuminance(r, g, b);
            const darkness = Math.max(0, 1 - luminance / 255);
            if (darkness < 0.42) {
              continue;
            }
            weightedDarkness += darkness;
            weightedX += x * darkness;
            weightedY += y * darkness;
            hits += 1;
          }
        }

        if (!hits || !weightedDarkness) {
          continue;
        }

        anchors.push({
          xPercent: Number((((weightedX / weightedDarkness) / width) * 100).toFixed(1)),
          yPercent: Number((((weightedY / weightedDarkness) / height) * 100).toFixed(1)),
          strength: Number((weightedDarkness / hits).toFixed(3)),
          cell: `${col + 1}-${row + 1}`,
        });
      }
    }

    return anchors
      .sort((left, right) => right.strength - left.strength)
      .slice(0, 5)
      .sort((left, right) => left.yPercent - right.yPercent);
  }

  function relativeLuminance(r, g, b) {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function sanitizeSvgFragment(value) {
    if (typeof value !== "string") {
      return "";
    }
    return value
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/\son[a-z-]+\s*=\s*(['"]).*?\1/gi, "")
      .replace(/^<svg[^>]*>/i, "")
      .replace(/<\/svg>\s*$/i, "")
      .trim();
  }

  function cleanBlend(value) {
    const candidate = cleanText(value).toLowerCase();
    const allowed = new Set([
      "normal",
      "multiply",
      "screen",
      "overlay",
      "soft-light",
      "lighten",
      "darken",
    ]);
    return allowed.has(candidate) ? candidate : "";
  }

  function describeColor(swatch, index) {
    if (index === 0 && swatch.l > 82) return "Paper Bloom";
    if (swatch.l < 22) return "Lamp Black";
    if (swatch.h < 18) return swatch.l > 60 ? "Rose Clay" : "Burnt Sienna";
    if (swatch.h < 58) return swatch.l > 65 ? "Ocher Veil" : "Raw Umber";
    if (swatch.h < 180) return "Muted Moss";
    if (swatch.h < 260) return swatch.l > 60 ? "Cerulean Grey" : "Payne's Grey";
    return "Mulberry Ash";
  }

  function icon(name) {
    const base = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    const map = {
      layoutDashboard: '<path d="M3 3h7v7H3z"/><path d="M14 3h7v4h-7z"/><path d="M14 10h7v11h-7z"/><path d="M3 14h7v7H3z"/>',
      folderOpen: '<path d="M3 7h5l2 2h11v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/>',
      bookText: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 0 4 24V4.5A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7"/><path d="M9 11h7"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.12a1.7 1.7 0 0 0-1.4-1.68 1.7 1.7 0 0 0-1 .2 1.7 1.7 0 0 0-.6.48l-.06.06A2 2 0 1 1 3.7 17l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H2.8a2 2 0 1 1 0-4H3a1.7 1.7 0 0 0 1.6-1.08 1.7 1.7 0 0 0-.34-1.87L4.2 6.6A2 2 0 1 1 7 3.78l.06.06A1.7 1.7 0 0 0 9 4.6c.38 0 .74-.13 1-.36A1.7 1.7 0 0 0 10.4 3V2.8a2 2 0 1 1 4 0V3a1.7 1.7 0 0 0 1.4 1.68c.37.07.75-.01 1.06-.22a1.7 1.7 0 0 0 .54-.46l.06-.06A2 2 0 1 1 20.3 7l-.06.06A1.7 1.7 0 0 0 19.4 9c0 .38.13.74.36 1 .23.27.56.4.9.4h.2a2 2 0 1 1 0 4h-.12A1.7 1.7 0 0 0 19.4 15z"/>',
      image: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 13l2.5-3 3.5 4.5 2.5-3 3 4"/><circle cx="9" cy="9" r="1.5"/>',
      download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>',
      bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
      layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 16l9 5 9-5"/>',
      bookOpen: '<path d="M2 6.5C2 5.1 3.1 4 4.5 4H10v16H4.5A2.5 2.5 0 0 0 2 22.5z"/><path d="M22 6.5C22 5.1 20.9 4 19.5 4H14v16h5.5a2.5 2.5 0 0 1 2.5 2.5z"/>',
      mousePointer: '<path d="M4 3l7 16 2.2-6.2L20 10z"/><path d="M13.2 12.8L17 21"/>',
      ruler: '<path d="M4 20L20 4"/><path d="M14 6l4 4"/><path d="M11 9l2 2"/><path d="M8 12l2 2"/><path d="M5 15l2 2"/>',
      grid: '<path d="M3 3h18v18H3z"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
      circleDashed: '<circle cx="12" cy="12" r="8" stroke-dasharray="2.5 3"/>',
      zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/><path d="M11 8v6"/><path d="M8 11h6"/>',
      zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/><path d="M8 11h6"/>',
      maximize: '<path d="M8 3H3v5"/><path d="M16 3h5v5"/><path d="M21 16v5h-5"/><path d="M8 21H3v-5"/>',
      sliders: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
      eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
      eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 10.6A3 3 0 0 0 13.4 13.4"/><path d="M9.9 5.1A11 11 0 0 1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-4.4 5.1"/><path d="M6.6 6.6A18 18 0 0 0 2 12s3.5 7 10 7c1.6 0 3-.3 4.3-.8"/>',
    };
    return `<svg ${base}>${map[name] || ""}</svg>`;
  }

  function formatTitleFromFilename(filename) {
    return filename
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ")
      .trim()
      .split(/\s+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  function quantize(channel) {
    return Math.round(channel / 24) * 24;
  }

  function cleanText(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function normalizeHex(value) {
    if (typeof value !== "string") {
      return "";
    }
    const match = value.trim().match(/^#?[0-9a-fA-F]{6}$/);
    return match ? `#${match[0].replace("#", "").toUpperCase()}` : "";
  }

  function rgbToHex(r, g, b) {
    return `#${[r, g, b]
      .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
      .join("")}`.toUpperCase();
  }

  function hexToRgb(hex) {
    const cleaned = hex.replace("#", "");
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }

  function rgbToHsl(r, g, b) {
    const red = r / 255;
    const green = g / 255;
    const blue = b / 255;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const lightness = (max + min) / 2;
    const delta = max - min;
    let hue = 0;
    let saturation = 0;

    if (delta !== 0) {
      saturation = delta / (1 - Math.abs(2 * lightness - 1));
      switch (max) {
        case red:
          hue = 60 * (((green - blue) / delta) % 6);
          break;
        case green:
          hue = 60 * ((blue - red) / delta + 2);
          break;
        default:
          hue = 60 * ((red - green) / delta + 4);
          break;
      }
    }

    return { h: hue < 0 ? hue + 360 : hue, s: saturation * 100, l: lightness * 100 };
  }

  function hslToHex(h, s, l) {
    const saturation = s / 100;
    const lightness = l / 100;
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lightness - chroma / 2;
    let rgb = [0, 0, 0];

    if (h < 60) rgb = [chroma, x, 0];
    else if (h < 120) rgb = [x, chroma, 0];
    else if (h < 180) rgb = [0, chroma, x];
    else if (h < 240) rgb = [0, x, chroma];
    else if (h < 300) rgb = [x, 0, chroma];
    else rgb = [chroma, 0, x];

    return rgbToHex((rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255);
  }

  function lightenHex(hex, amount) {
    const hsl = rgbToHsl(...hexToRgb(hex));
    return hslToHex(hsl.h, hsl.s, clampNumber(hsl.l + amount, 0, 100));
  }

  function darkenHex(hex, amount) {
    const hsl = rgbToHsl(...hexToRgb(hex));
    return hslToHex(hsl.h, hsl.s, clampNumber(hsl.l - amount, 0, 100));
  }

  function colorDistance(leftHex, rightHex) {
    const [lr, lg, lb] = hexToRgb(leftHex);
    const [rr, rg, rb] = hexToRgb(rightHex);
    return Math.hypot(lr - rr, lg - rg, lb - rb);
  }

  function slugify(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function escapeAttribute(value) {
    return escapeHtml(String(value));
  }

  function capitalize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function clampNumber(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
})();
