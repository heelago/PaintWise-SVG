(function () {
  const PAPER_PRESETS = {
    "letter-portrait": { label: "Letter Portrait", widthIn: 8.5, heightIn: 11 },
    "letter-landscape": { label: "Letter Landscape", widthIn: 11, heightIn: 8.5 },
    "a4-portrait": { label: "A4 Portrait", widthIn: 8.27, heightIn: 11.69 },
    "a4-landscape": { label: "A4 Landscape", widthIn: 11.69, heightIn: 8.27 },
    "square-study": { label: "Square Study", widthIn: 10, heightIn: 10 },
  };

  const DEFAULT_STUDY = buildDemoStudy();

  const state = {
    activeTab: "structure",
    activeLayerId: 4,
    activeSurface: "structure",
    referenceVisible: true,
    paperPresetKey: "letter-portrait",
    sourceKind: "demo",
    studyTitle: DEFAULT_STUDY.title,
    studyDescription: DEFAULT_STUDY.summary,
    engineStatus: "Ready for upload",
    canvas: cloneCanvas(DEFAULT_STUDY.canvas),
    layers: cloneLayers(DEFAULT_STUDY.layers),
    palette: clonePalette(DEFAULT_STUDY.palette),
    analysis: cloneAnalysis(DEFAULT_STUDY.analysis),
    reference: {
      label: "Upload a reference image",
      width: DEFAULT_STUDY.canvas.width,
      height: DEFAULT_STUDY.canvas.height,
      dataUrl: "",
    },
    workflowStage: "demo",
    workflowMessage:
      "Upload a reference to create a paint-order SVG study. The original image and the generated structure will stay side by side so the grid and measurements can be used on both.",
    lastError: "",
    serverAvailable: false,
    serverConfigured: false,
    serverModel: "gemini-2.5-flash",
    serverSource: "",
    toolMode: "navigate",
    gridEnabled: false,
    dragState: null,
    surfaces: {
      reference: makeSurfaceState(),
      structure: makeSurfaceState(),
    },
  };

  const els = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    cacheElements();
    hydrateStaticIcons();
    bindEvents();
    loadDemo();
    syncServerHealth();
  }

  function cacheElements() {
    Object.assign(els, {
      sourceInput: document.querySelector("#sourceInput"),
      demoButton: document.querySelector("#demoButton"),
      exportSvgButton: document.querySelector("#exportSvgButton"),
      exportJsonButton: document.querySelector("#exportJsonButton"),
      toggleReferenceButton: document.querySelector("#toggleReferenceButton"),
      toggleReferenceLabel: document.querySelector("#toggleReferenceLabel"),
      toggleReferenceIcon: document.querySelector("#toggleReferenceIcon"),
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
    els.demoButton.addEventListener("click", loadDemo);
    els.sourceInput.addEventListener("change", handleSourceUpload);
    els.exportSvgButton.addEventListener("click", exportSvg);
    els.exportJsonButton.addEventListener("click", exportJson);
    els.toggleReferenceButton.addEventListener("click", toggleReferenceVisibility);
    els.paperPreset.addEventListener("change", handlePaperPresetChange);
    els.structureTab.addEventListener("click", () => setActiveTab("structure"));
    els.analysisTab.addEventListener("click", () => setActiveTab("analysis"));
    els.structurePane.addEventListener("click", handleStructurePaneClick);
    els.workspaceCanvas.addEventListener("click", handleWorkspaceClick);
    els.workspaceCanvas.addEventListener("pointerdown", handleWorkspacePointerDown);
    window.addEventListener("pointermove", handleWorkspacePointerMove);
    window.addEventListener("pointerup", handleWorkspacePointerUp);
  }

  function hydrateStaticIcons() {
    document.querySelectorAll("[data-icon]").forEach((node) => {
      if (!node.innerHTML.trim()) {
        node.innerHTML = icon(node.dataset.icon);
      }
    });
  }

  function loadDemo() {
    const study = normalizeStudy(DEFAULT_STUDY, DEFAULT_STUDY);
    applyStudy(study);
    state.sourceKind = "demo";
    state.engineStatus = "Ready for upload";
    state.reference = {
      label: "Upload a reference image",
      width: study.canvas.width,
      height: study.canvas.height,
      dataUrl: "",
    };
    state.workflowStage = "demo";
    state.workflowMessage =
      "Upload a reference to build a real paint-order SVG study. Gemini will first map structure, then return a painterly SVG stack you can toggle layer by layer.";
    state.lastError = "";
    state.referenceVisible = true;
    state.activeSurface = "structure";
    state.activeLayerId = study.layers.find((layer) => layer.id === 4)?.id || study.layers[0]?.id || 1;
    state.toolMode = "navigate";
    resetAllSurfaces();
    render();
  }

  function handlePaperPresetChange(event) {
    state.paperPresetKey = event.target.value;
    render();
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    renderTabs();
  }

  function toggleReferenceVisibility() {
    if (!state.reference.dataUrl) {
      return;
    }

    state.referenceVisible = !state.referenceVisible;
    if (!state.referenceVisible && state.activeSurface === "reference") {
      state.activeSurface = "structure";
      state.toolMode = "navigate";
    }

    render();
  }

  async function handleSourceUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const image = await loadImage(dataUrl);
      const palette = extractPaletteFromImage(image);
      const fallbackStudy = buildLocalPlaceholderStudy({
        file,
        image,
        palette,
      });

      applyStudy(fallbackStudy);
      state.sourceKind = "upload";
      state.engineStatus = "Local scaffold ready";
      state.reference = {
        label: file.name,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        dataUrl,
      };
      state.workflowStage = "local-ready";
      state.workflowMessage =
        "The original image is now pinned on the left with paper-scaled guides. The SVG study on the right is a provisional scaffold while Gemini generates the real layer stack.";
      state.lastError = "";
      state.referenceVisible = true;
      state.activeSurface = "reference";
      state.activeLayerId = fallbackStudy.layers[0]?.id || 1;
      resetAllSurfaces();
      render();

      if (window.location.protocol === "file:") {
        state.engineStatus = "Server required";
        state.workflowStage = "needs-server";
        state.workflowMessage =
          "The local scaffold is ready, but Gemini can only run when the app is served through the Node server.";
        render();
        return;
      }

      await syncServerHealth();
      if (!state.serverAvailable) {
        state.engineStatus = "Server unavailable";
        state.workflowStage = "needs-server";
        state.workflowMessage =
          "The study scaffold is ready, but the local server is offline. Start the server and upload again for the Gemini SVG pass.";
        render();
        return;
      }

      if (!state.serverConfigured) {
        state.engineStatus = "Gemini key missing";
        state.workflowStage = "needs-key";
        state.workflowMessage =
          "The app can build the local scaffold, but the Gemini pipeline is paused until the server sees GEMINI_API_KEY.";
        render();
        return;
      }

      state.engineStatus = "Draftsman + Painter running";
      state.workflowStage = "analyzing";
      state.workflowMessage =
        "Gemini is first mapping geometry and color, then translating that map into a layered watercolor SVG study.";
      state.lastError = "";
      render();

      const result = await requestDeconstruction({
        filename: file.name,
        mimeType: file.type || "image/png",
        dataUrl,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
      });

      const normalized = normalizeStudy(result, fallbackStudy);
      applyStudy(normalized);
      state.sourceKind = "upload";
      state.referenceVisible = true;
      if (result?.pipeline?.painterReady === false) {
        state.engineStatus = "Draftsman study ready";
        state.workflowStage = "fallback";
        state.workflowMessage =
          "Gemini completed the structural Draftsman pass and Paintscape translated that map into a schematic SVG study. The right panel is usable, but it is still a fallback until the Painter pass completes cleanly.";
        state.lastError = cleanText(result?.pipeline?.painterError);
      } else {
        state.engineStatus = "Gemini SVG ready";
        state.workflowStage = "ready";
        state.workflowMessage =
          "The image has been decomposed into a paint-order SVG study. Use the layer list to walk the painting sequence, and click either panel to measure against your chosen paper size.";
        state.lastError = "";
      }
      state.activeSurface = "structure";
      state.activeLayerId = normalized.layers[0]?.id || 1;
      resetAllSurfaces();
      render();
    } catch (error) {
      console.error(error);
      state.engineStatus = "Local scaffold only";
      state.workflowStage = "fallback";
      state.workflowMessage =
        "Gemini did not complete, but the app kept the original image, the paper-scale overlays, and a provisional SVG scaffold so you can keep working.";
      state.lastError = cleanText(error?.message);
      render();
    } finally {
      event.target.value = "";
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

  async function requestDeconstruction(payload) {
    const response = await fetch("/api/deconstruct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    let body = null;
    try {
      body = await response.json();
    } catch (error) {
      body = null;
    }

    if (!response.ok) {
      throw new Error(body?.error || `Gemini request failed with ${response.status}`);
    }

    return body;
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
      renderHero();
      return health;
    } catch (error) {
      state.serverAvailable = false;
      state.serverConfigured = false;
      state.serverSource = "";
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

  function handleWorkspaceClick(event) {
    const action = event.target.closest("[data-canvas-action]");
    if (action) {
      const type = action.dataset.canvasAction;
      if (type === "navigate") {
        state.toolMode = "navigate";
      }
      if (type === "measure") {
        state.toolMode = state.toolMode === "measure" ? "navigate" : "measure";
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

  function handleWorkspacePointerUp() {
    if (!state.dragState) {
      return;
    }
    state.dragState = null;
    renderCanvas();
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
    els.studyTitle.textContent = state.studyTitle;
    els.studyDescription.textContent = state.studyDescription;
    els.referenceMode.textContent =
      state.sourceKind === "upload" ? "Uploaded reference" : "Studio demo";
    els.engineStatus.textContent = state.engineStatus;
    els.referenceMeta.textContent = `${state.reference.label} · ${state.reference.width} × ${state.reference.height}`;
    els.paperPreset.value = state.paperPresetKey;
    const canToggleReference = Boolean(state.reference.dataUrl);
    els.toggleReferenceButton.disabled = !canToggleReference;
    els.toggleReferenceLabel.textContent = state.referenceVisible
      ? "Hide Reference"
      : "Show Reference";
    els.toggleReferenceIcon.innerHTML = icon(state.referenceVisible ? "eyeOff" : "eye");
    renderWorkflowCard();
  }

  function renderWorkflowCard() {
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
      ["needs-server", "needs-key", "analyzing", "fallback"].includes(state.workflowStage)
        ? "active"
        : state.workflowStage === "ready"
          ? "complete"
          : "pending"
    );

    const shouldShowCommand =
      window.location.protocol === "file:" ||
      !state.serverAvailable ||
      !state.serverConfigured;
    const shouldShowDetails = Boolean(state.lastError) || shouldShowCommand;
    els.workflowCommand.hidden = !shouldShowDetails;
    if (state.lastError) {
      els.workflowCommand.textContent = `Last Gemini error:\n${state.lastError}`;
    } else if (shouldShowCommand) {
      els.workflowCommand.textContent = [
        "cd /Users/heelagoren/Desktop/paintscape",
        "source ~/.zshrc",
        "node server.js",
      ].join("\n");
    }
  }

  function getWorkflowHealth() {
    if (window.location.protocol === "file:") {
      return { label: "Opened as a file. Serve locally for Gemini.", tone: "warning" };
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
    if (!state.referenceVisible && state.activeSurface === "reference") {
      state.activeSurface = "structure";
    }

    const zoomReadout = `${Math.round(state.surfaces[state.activeSurface].zoom * 100)}%`;
    const stageClasses = [
      "canvas-stage",
      state.toolMode === "measure" ? "is-measuring" : "",
      state.dragState ? "is-dragging" : "",
    ]
      .filter(Boolean)
      .join(" ");

    els.workspaceCanvas.innerHTML = `
      <div class="${stageClasses}">
        <div class="toolbox">
          <button class="tool-button ${state.toolMode === "navigate" ? "is-active" : ""}" data-canvas-action="navigate" type="button" title="Navigate">${icon("mousePointer")}</button>
          <button class="tool-button ${state.toolMode === "measure" ? "is-active" : ""}" data-canvas-action="measure" type="button" title="Measure">${icon("ruler")}</button>
          <button class="tool-button ${state.gridEnabled ? "is-active" : ""}" data-canvas-action="grid" type="button" title="Grid">${icon("grid")}</button>
        </div>
        <div class="canvas-helper">
          <span class="pill-icon">${icon("circleDashed")}</span>
          <span class="helper-text">Click either panel to focus the tools there</span>
        </div>
        ${buildCanvasStatusNote()}
        <div class="canvas-artboard is-compare">
          <div class="compare-stage ${state.referenceVisible ? "" : "is-reference-hidden"}">
            ${state.referenceVisible ? buildSurfacePanel("reference") : ""}
            ${buildSurfacePanel("structure")}
          </div>
        </div>
        <div class="bottom-controls">
          <span class="zoom-readout">${capitalize(state.activeSurface)} · ${zoomReadout}</span>
          <button class="zoom-button" data-canvas-action="zoom-out" type="button" title="Zoom out">${icon("zoomOut")}</button>
          <button class="zoom-button" data-canvas-action="zoom-in" type="button" title="Zoom in">${icon("zoomIn")}</button>
          <span class="zoom-divider"></span>
          <button class="zoom-button" data-canvas-action="fit" type="button" title="Fit active panel">${icon("maximize")}</button>
        </div>
      </div>
    `;
  }

  function buildSurfacePanel(surfaceName) {
    const isReference = surfaceName === "reference";
    const isActive = state.activeSurface === surfaceName;
    const dims = getSurfaceDimensions(surfaceName);
    const paperFit = getPaperFit(surfaceName);
    return `
      <section class="compare-panel ${isActive ? "is-active" : ""}" data-surface-panel="${surfaceName}">
        <header class="compare-panel-header">
          <div>
            <span>${isReference ? "Reference Image" : "Paint-Order SVG"}</span>
            <strong>${escapeHtml(isReference ? state.reference.label : state.studyTitle)}</strong>
          </div>
          <span class="compare-panel-meta">${dims.width} × ${dims.height} · fits ${paperFit.renderedWidthIn.toFixed(2)} × ${paperFit.renderedHeightIn.toFixed(2)} in</span>
        </header>
        <div class="compare-surface compare-surface--${surfaceName}">
          ${isReference ? buildReferenceSurfaceSvg() : buildStructureSurfaceSvg()}
        </div>
      </section>
    `;
  }

  function buildCanvasStatusNote() {
    const paper = PAPER_PRESETS[state.paperPresetKey];
    const layerCount = state.layers.length;
    return `
      <div class="canvas-status-note">
        <span class="canvas-status-chip">${capitalize(state.activeSurface)} Focus</span>
        <span class="canvas-status-copy">${layerCount} paint layers · ${paper.label} scale · ${state.referenceVisible ? "reference visible" : "reference hidden"} · ${state.toolMode === "measure" ? "measurement tool active" : "drag to pan when zoomed in"}</span>
      </div>
    `;
  }

  function renderStructurePane() {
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
                ? state.referenceVisible
                  ? `<img src="${state.reference.dataUrl}" alt="Uploaded reference image" />`
                  : `<div class="reference-placeholder">The original image is hidden in the workspace right now. Use the "Show Reference" control in the header to bring it back.</div>`
                : `<div class="reference-placeholder">Upload a painting or photo to compare the source image against Gemini's layer-by-layer SVG study.</div>`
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

  function buildReferenceSurfaceSvg() {
    const dims = getSurfaceDimensions("reference");
    const viewBox = getSurfaceViewBox("reference");
    const patternId = "reference-grid";
    const referenceMarkup =
      state.reference.dataUrl && state.referenceVisible
        ? `<image href="${state.reference.dataUrl}" x="0" y="0" width="${dims.width}" height="${dims.height}" preserveAspectRatio="none" />`
        : buildReferencePlaceholder(dims, state.reference.dataUrl && !state.referenceVisible);
    return `
      <svg class="study-surface-svg" data-surface-svg="reference" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}" xmlns="http://www.w3.org/2000/svg" aria-label="Reference image workspace">
        <defs>
          ${buildGridPattern(patternId, dims)}
        </defs>
        <rect width="${dims.width}" height="${dims.height}" fill="#F7F1EC" />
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

  function buildGridPattern(patternId, dims) {
    const spacing = getPaperFitForDimensions(dims).pixelsPerIn;
    const safeSpacing = Math.max(32, spacing);
    return `
      <pattern id="${patternId}" width="${safeSpacing}" height="${safeSpacing}" patternUnits="userSpaceOnUse">
        <path d="M ${safeSpacing} 0 L 0 0 0 ${safeSpacing}" fill="none" stroke="rgba(184,138,130,0.22)" stroke-width="1" />
      </pattern>
    `;
  }

  function buildMeasurementMarkup(surfaceName) {
    const points = state.surfaces[surfaceName].measurePoints;
    if (!points.length) {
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
      return markers;
    }

    const [start, end] = points;
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const label = formatDistance(distance, surfaceName);
    return `
      <g>
        <line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="#B88A82" stroke-width="2" stroke-dasharray="8 6" />
        ${markers}
        <g transform="translate(${midpoint.x}, ${midpoint.y})">
          <rect x="-86" y="-18" width="172" height="34" rx="17" fill="rgba(252,249,246,0.96)" stroke="rgba(184,138,130,0.3)" />
          <text x="0" y="5" text-anchor="middle" fill="#4A3C39" font-size="12" font-family="JetBrains Mono, monospace">${escapeHtml(label)}</text>
        </g>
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

  function exportSvg() {
    const svg = els.workspaceCanvas.querySelector("[data-surface-svg='structure']");
    if (!svg) {
      return;
    }
    downloadBlob(
      `<?xml version="1.0" encoding="UTF-8"?>\n${svg.outerHTML}`,
      `${slugify(state.studyTitle)}.svg`,
      "image/svg+xml"
    );
  }

  function exportJson() {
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
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `${slugify(state.studyTitle)}.json`,
      "application/json"
    );
  }

  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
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
          "Gemini returned no description for this layer.",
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

    return normalized.length ? normalized : cloneLayers(fallbackLayers);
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
                "Gemini returned no body copy for this section.",
              note:
                cleanText(section?.note) ||
                fallbackAnalysis.sections[index]?.note ||
                "",
            }))
          : cloneAnalysis(fallbackAnalysis).sections,
    };
  }

  function getActiveLayer() {
    return getLayer(state.activeLayerId) || state.layers[0] || null;
  }

  function getLayer(id) {
    return state.layers.find((layer) => layer.id === id);
  }

  function buildLocalPlaceholderStudy({ file, image, palette }) {
    const width = clampNumber(image.naturalWidth || image.width, 600, 1600);
    const height = clampNumber(image.naturalHeight || image.height, 600, 2000);
    const light = palette[0]?.hex || "#F2E8E1";
    const wash = palette[1]?.hex || "#D7C0B1";
    const mass = palette[2]?.hex || "#B89A88";
    const shadow = palette[3]?.hex || "#6E625D";
    const detail = palette[4]?.hex || "#322A26";
    return {
      title: formatTitleFromFilename(file.name),
      summary:
        "Local scaffold built from the uploaded image. This is only the placeholder stage; the real Gemini pass should replace these provisional geometry blocks with a more faithful SVG study.",
      canvas: {
        width,
        height,
        background: lightenHex(light, 8),
        defs: [
          `<linearGradient id="local-sky" x1="0%" y1="0%" x2="0%" y2="100%">`,
          `<stop offset="0%" stop-color="${lightenHex(light, 12)}" />`,
          `<stop offset="100%" stop-color="${wash}" />`,
          `</linearGradient>`,
        ].join(""),
      },
      palette,
      layers: [
        {
          id: 1,
          order: 1,
          name: "Paper reservation",
          type: "base",
          paintStep: "Reserve the paper and establish the overall proportion.",
          description: "A clean paper base to hold the structure together.",
          color: lightenHex(light, 10),
          opacity: 1,
          blend: "normal",
          visible: true,
          markup: `<rect x="0" y="0" width="${width}" height="${height}" fill="${lightenHex(light, 10)}" />`,
        },
        {
          id: 2,
          order: 2,
          name: "Primary wash map",
          type: "wash",
          paintStep: "Lay in the broad atmospheric washes before any hard edges.",
          description: "The biggest value fields extracted from the uploaded palette.",
          color: wash,
          opacity: 0.74,
          blend: "multiply",
          visible: true,
          markup: [
            `<rect x="0" y="0" width="${width}" height="${height}" fill="url(#local-sky)" opacity="0.72" />`,
            `<ellipse cx="${width * 0.42}" cy="${height * 0.28}" rx="${width * 0.33}" ry="${height * 0.14}" fill="${wash}" opacity="0.46" />`,
            `<ellipse cx="${width * 0.64}" cy="${height * 0.68}" rx="${width * 0.28}" ry="${height * 0.18}" fill="${lightenHex(wash, 6)}" opacity="0.34" />`,
          ].join(""),
        },
        {
          id: 3,
          order: 3,
          name: "Major value masses",
          type: "mass",
          paintStep: "Block the largest silhouettes with soft-edged shapes.",
          description: "The image is reduced into two or three dominant forms to anchor the composition.",
          color: mass,
          opacity: 0.64,
          blend: "multiply",
          visible: true,
          markup: [
            `<path d="M 0 ${height * 0.38} C ${width * 0.2} ${height * 0.28}, ${width * 0.44} ${height * 0.48}, ${width * 0.58} ${height * 0.38} S ${width * 0.88} ${height * 0.22}, ${width} ${height * 0.34} L ${width} ${height * 0.54} L 0 ${height * 0.58} Z" fill="${mass}" opacity="0.68" />`,
            `<path d="M 0 ${height * 0.62} C ${width * 0.26} ${height * 0.55}, ${width * 0.46} ${height * 0.7}, ${width * 0.7} ${height * 0.62} S ${width * 0.92} ${height * 0.56}, ${width} ${height * 0.68} L ${width} ${height} L 0 ${height} Z" fill="${lightenHex(mass, 6)}" opacity="0.55" />`,
          ].join(""),
        },
        {
          id: 4,
          order: 4,
          name: "Hard-edge scaffold",
          type: "geometry",
          paintStep: "Drop in the hard-edge landmarks once the washes are dry.",
          description: "A provisional scaffold for architectural or horizon-like geometry.",
          color: shadow,
          opacity: 0.86,
          blend: "multiply",
          visible: true,
          markup: [
            `<rect x="${width * 0.08}" y="${height * 0.46}" width="${width * 0.22}" height="${height * 0.08}" fill="${shadow}" opacity="0.72" rx="${width * 0.006}" />`,
            `<rect x="${width * 0.34}" y="${height * 0.42}" width="${width * 0.36}" height="${height * 0.12}" fill="${darkenHex(shadow, 4)}" opacity="0.7" rx="${width * 0.006}" />`,
            `<path d="M ${width * 0.1} ${height * 0.58} L ${width * 0.92} ${height * 0.58}" stroke="${detail}" stroke-width="${Math.max(2, width * 0.004)}" stroke-linecap="round" />`,
          ].join(""),
        },
        {
          id: 5,
          order: 5,
          name: "Texture sweep",
          type: "texture",
          paintStep: "Use dry-brush sweeps or broken marks to describe texture.",
          description: "A stand-in for ripples, concrete, cloud fracture, or surface disturbance.",
          color: shadow,
          opacity: 0.48,
          blend: "multiply",
          visible: true,
          markup: [
            `<path d="M ${-width * 0.04} ${height * 0.12} Q ${width * 0.24} ${height * 0.02}, ${width * 0.54} ${height * 0.14} T ${width * 1.04} ${height * 0.22}" fill="none" stroke="${shadow}" stroke-width="${Math.max(10, width * 0.02)}" stroke-dasharray="${width * 0.015} ${width * 0.03} ${width * 0.04} ${width * 0.02}" />`,
            `<path d="M ${width * 0.04} ${height * 0.82} Q ${width * 0.28} ${height * 0.76}, ${width * 0.64} ${height * 0.88} T ${width} ${height * 0.9}" fill="none" stroke="${lightenHex(shadow, 4)}" stroke-width="${Math.max(8, width * 0.014)}" stroke-dasharray="${width * 0.02} ${width * 0.016}" opacity="0.56" />`,
          ].join(""),
        },
        {
          id: 6,
          order: 6,
          name: "Final accents",
          type: "detail",
          paintStep: "Finish with the darkest accents and the smallest calligraphic marks.",
          description: "Tiny marks to suggest poles, birds, letters, or reflected edges.",
          color: detail,
          opacity: 0.94,
          blend: "normal",
          visible: true,
          markup: [
            `<path d="M ${width * 0.22} ${height * 0.18} L ${width * 0.22} ${height * 0.84}" stroke="${detail}" stroke-width="${Math.max(2, width * 0.0032)}" />`,
            `<path d="M ${width * 0.54} ${height * 0.48} q ${width * 0.008} ${-height * 0.008} ${width * 0.016} 0" fill="none" stroke="${detail}" stroke-width="${Math.max(1.2, width * 0.0018)}" stroke-linecap="round" />`,
            `<path d="M ${width * 0.68} ${height * 0.34} q ${width * 0.008} ${-height * 0.008} ${width * 0.016} 0" fill="none" stroke="${detail}" stroke-width="${Math.max(1.2, width * 0.0018)}" stroke-linecap="round" />`,
          ].join(""),
        },
      ],
      analysis: {
        intro:
          "This provisional scaffold is only the local stage of the studio pipeline. Its job is to preserve paper scale, palette logic, and an ordered painting sequence until Gemini returns a more faithful structural SVG.",
        sections: [
          {
            title: "Paper Setup",
            body: "Use the reference panel to inspect the source image at the chosen paper fit before committing to the SVG breakdown.",
            note: "The measurement tool converts source-image distance into inches and centimeters using the active paper preset.",
          },
          {
            title: "Wash Sequence",
            body: "Lay in the biggest atmospheric fields first. The local scaffold groups them into broad layers so the later Gemini pass has a stable painting sequence to refine.",
            note: "",
          },
          {
            title: "Edge Strategy",
            body: "Hard geometry and small accents stay in the final passes so they can be toggled separately from the large wash masses.",
            note: "",
          },
        ],
      },
    };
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

  function buildDemoStudy() {
    return {
      title: "Urban Reflection Study",
      summary:
        "A paint-order SVG guide that separates the reflected sky, cloud masses, block architecture, surface texture, and final detail accents in the order a watercolorist would normally build them.",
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
          "This demo shows the kind of study the app should generate: real SVG layers in paint order, with the reflected sky and the physical puddle surface separated so they can be toggled independently.",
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
    return { zoom: 1, panX: 0, panY: 0, measurePoints: [] };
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
