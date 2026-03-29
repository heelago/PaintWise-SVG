const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
const PAINTWISE_PIPELINE_META = {
  source: "src/engine/geminiSvg.js",
  version: "paintwise-svg-v1",
  label: "PaintWise Raw SVG Pipeline",
  family: "single-stage-svg",
  notes:
    "Single-call raw SVG pipeline mirrored from PaintWise using Gemini 3 Flash Preview on the v1beta endpoint.",
  mode: "single-stage-svg",
};

const STATIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/landing", ["landing-page.html", "text/html; charset=utf-8"]],
  ["/landing/", ["landing-page.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "application/javascript; charset=utf-8"]],
  ["/landing-page.html", ["landing-page.html", "text/html; charset=utf-8"]],
  ["/landing-page.css", ["landing-page.css", "text/css; charset=utf-8"]],
  ["/landing-page.js", ["landing-page.js", "application/javascript; charset=utf-8"]],
  ["/reflection clouds.jpg", ["reflection clouds.jpg", "image/jpeg"]],
  ["/reflection%20clouds.jpg", ["reflection clouds.jpg", "image/jpeg"]],
  ["/demo-study.json", ["demo-assets/demo-study.json", "application/json; charset=utf-8"]],
  ["/demo-assets/demo-study.json", ["demo-assets/demo-study.json", "application/json; charset=utf-8"]],
  ["/demo-output.png", ["demo-assets/demo-output.png", "image/png"]],
  ["/demo-assets/demo-output.png", ["demo-assets/demo-output.png", "image/png"]],
  ["/src/engine/analyzeImage.js", ["src/engine/analyzeImage.js", "application/javascript; charset=utf-8"]],
  ["/src/engine/geminiSvg.js", ["src/engine/geminiSvg.js", "application/javascript; charset=utf-8"]],
  ["/src/engine/useImageUpload.js", ["src/engine/useImageUpload.js", "application/javascript; charset=utf-8"]],
  ["/src/engine/verifyComposition.js", ["src/engine/verifyComposition.js", "application/javascript; charset=utf-8"]],
  ["/README.md", ["README.md", "text/markdown; charset=utf-8"]],
]);

const DEFAULT_PALETTE = [
  { hex: "#F5EBE9", name: "Cold Press Rose", usage: "Paper base" },
  { hex: "#F0E3E0", name: "Atmospheric Wash", usage: "Flooded bloom" },
  { hex: "#EADFDD", name: "Magnolia Horizon", usage: "Mid-value mist" },
  { hex: "#B88A82", name: "Branch Anchor", usage: "Primary form" },
  { hex: "#4A3C39", name: "Ink Brown", usage: "Dry details" },
];

const PROMPT_CONFIG_FILENAMES = [
  path.join(ROOT, ".paintscape-prompts.local.json"),
  path.join(ROOT, ".paintscape-prompts.example.json"),
];
const PROMPT_PRESET_DIR = path.join(ROOT, "prompt-presets");

const PUBLIC_PROMPT_TEMPLATES = {
  mode: "two-stage",
  version: "public-defaults",
  label: "Embedded Public Defaults",
  family: "fallback",
  notes: "Fallback prompts embedded in the server when no local prompt file is available.",
  draftsmanTemplate: [
    "You are the structural analysis stage for Paintscape.",
    "Analyze the uploaded image as a geometric abstraction draft and return JSON only.",
    "Do not generate SVG, HTML, markdown, React, or commentary.",
    "Classify visible masses using a material ontology: fluid or rigid.",
    'Return JSON with keys: horizon_y_percent, has_reflection, reflection_axis_y_percent, palette, and layers.',
    "Use percentages for all coordinates and bounds.",
    "Reference filename: {{FILENAME}}.",
    "{{REFERENCE_DIMENSIONS}}",
  ].join("\n"),
  painterTemplate: [
    "You are the SVG study generation stage for Paintscape.",
    "Convert the provided structural JSON into layered SVG-study JSON for a browser canvas.",
    "Return JSON only. Do not generate React components or Tailwind wrappers.",
    'Return keys: title, summary, canvas, palette, layers, analysis.',
    "Each layer must contain paintStep, description, color, opacity, blend, visible, and markup.",
    "Each markup value must be a valid SVG fragment without an outer svg element.",
    "Use a Cubist Baroque vector aesthetic: fluid masses are sweeping and translucent, rigid masses are crisp and faceted.",
    "Reference filename: {{FILENAME}}.",
    "Structural JSON follows:",
    "{{STRUCTURAL_JSON}}",
  ].join("\n"),
};

const DRAFTSMAN_CONTRACT_APPENDIX = [
  "SERVER-SIDE CONTRACT:",
  "Output ONLY valid JSON. No markdown fences, no explanation, no SVG, no HTML.",
  'Every layer must declare either material_class "fluid" or "rigid".',
  'If you also provide ontology labels, they may be "base_wash", "soft_volume", "hard_geometry", "focal_detail", or the Paintscape equivalents "Base Wash", "Soft Volume", "Hard Geometry", "Micro-Detail".',
  "Each layer should include multiple meaningful elements whenever the source supports it.",
  "Do not collapse visible structure into one generic sky and one generic block if more internal separation is visible.",
  "If reflection is present, describe real-world forms and reflected/specular forms separately whenever their edge quality or geometry differs.",
  "Fluid layers should capture atmospheres, liquids, glows, clouds, wakes, or ripples.",
  "Rigid layers should capture architecture, vehicles, figures, poles, windows, paddles, hulls, or other crisp solids.",
  "Preserve small rigid anchors when visible instead of merging them into larger rigid blocks.",
  "Use ONLY exact hex codes from the authoritative palette data when assigning colors.",
  "All coordinates and bounds must be percentages from 0 to 100.",
  'Bounds keys must be percentages using either "x,y,w,h" or "x,y,width,height".',
  'Return a JSON object that includes horizon_y_percent, reflection information, palette, and layers. Each layer needs a name, material_class, z-index, color_hex, and bounds. Elements are optional.',
].join("\n");

const PAINTER_CONTRACT_APPENDIX = [
  "SERVER-SIDE CONTRACT:",
  "Output ONLY valid JSON. No markdown fences, no explanation, no surrounding prose.",
  "You may return either Paintscape's native JSON shape or a viewBox/layers/elements SVG JSON shape. Both are accepted, but the response must stay valid JSON.",
  "The source image outranks any simplified draft. Preserve structural density from the Draftsman audit.",
  "Fluid layers must be rendered with sweeping overlapping Bezier paths, translucent ellipses, or mathematically clean ripple strokes.",
  "Rigid layers must be rendered with crisp polygons, rects, and straight lines. No hand-painted jitter or brushstroke wobble.",
  "Break major rigid objects into facets or sub-planes instead of one blunt block.",
  "If the image contains repeated rhythms, surface marks, or motion traces, preserve them instead of solving the image with a few flat bands.",
  "The horizon transition must respond to real interruptions from rigid geometry. Do not reduce it to a naive divider.",
  "If reflection is present, prefer mirrored projection logic or clearly distinct reflected/specular groups over manually redrawing a generic dark band.",
  "Preserve visible poles, paddles, figures, birds, fixtures, or other scale anchors whenever they are visible.",
  "Use only palette colors from the authoritative palette, except for lightening or darkening those same hues.",
  "Return at least 2 meaningful layers and avoid empty layers.",
].join("\n");

http
  .createServer(async (req, res) => {
    try {
      if (req.method === "GET" || req.method === "HEAD") {
        if (req.url === "/api/health") {
          const credentials = await resolveGeminiCredentials();
          return sendJson(res, 200, {
            ok: true,
            configured: Boolean(credentials.key),
            model: GEMINI_MODEL,
            source: credentials.source,
            promptSource: PAINTWISE_PIPELINE_META.source,
            promptVersion: PAINTWISE_PIPELINE_META.version,
            promptLabel: PAINTWISE_PIPELINE_META.label,
            promptFamily: PAINTWISE_PIPELINE_META.family,
            promptNotes: PAINTWISE_PIPELINE_META.notes,
            promptMode: PAINTWISE_PIPELINE_META.mode,
          });
        }
        return serveStatic(req, res);
      }

      if (req.method === "POST" && req.url === "/api/generate-svg") {
        return handleGenerateSvg(req, res);
      }

      if (req.method === "POST" && req.url === "/api/deconstruct") {
        return handleDeconstruct(req, res);
      }

      sendJson(res, 405, { error: "Method not allowed." });
    } catch (error) {
      console.error(error);
      sendJson(res, 500, { error: "Unexpected server error." });
    }
  })
  .listen(PORT, HOST, () => {
    console.log(`Paintscape server running at http://${HOST}:${PORT}`);
  });

async function serveStatic(req, res) {
  const requestPath = getRequestPath(req.url || "/");
  const entry = STATIC_FILES.get(requestPath) || STATIC_FILES.get(req.url || "/");
  if (!entry) {
    return sendJson(res, 404, { error: "Not found." });
  }

  const [filename, contentType] = entry;
  const content = await fs.readFile(path.join(ROOT, filename));
  res.statusCode = 200;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  res.end(content);
}

function getRequestPath(reqUrl) {
  try {
    return decodeURIComponent(new URL(reqUrl, `http://${HOST}:${PORT}`).pathname);
  } catch (error) {
    return decodeURIComponent(String(reqUrl || "/").split("?")[0]);
  }
}

async function handleGenerateSvg(req, res) {
  const credentials = await resolveGeminiCredentials();
  if (!credentials.key) {
    return sendJson(res, 500, {
      error:
        "Missing GEMINI_API_KEY. Add it to your shell config or a local .env file, then try again.",
    });
  }

  const body = await readJson(req);
  const model = cleanText(body?.model) || GEMINI_MODEL;
  const maxTokens = clampNumber(Number(body?.maxTokens) || 65536, 1024, 65536);
  const parts = Array.isArray(body?.parts) ? body.parts : [];

  if (!parts.length) {
    return sendJson(res, 400, { error: "Expected non-empty Gemini parts array." });
  }

  try {
    const result = await requestGeminiSvgText({
      credentials,
      model,
      parts,
      maxTokens,
    });

    return sendJson(res, 200, {
      text: result.text,
      finishReason: result.finishReason,
      model,
      promptVersion: PAINTWISE_PIPELINE_META.version,
      promptLabel: PAINTWISE_PIPELINE_META.label,
      promptFamily: PAINTWISE_PIPELINE_META.family,
    });
  } catch (error) {
    return sendJson(res, error?.statusCode || 502, {
      error: cleanText(error?.message) || "Gemini SVG generation failed.",
    });
  }
}

async function handleDeconstruct(req, res) {
  const credentials = await resolveGeminiCredentials();
  if (!credentials.key) {
    return sendJson(res, 500, {
      error:
        "Missing GEMINI_API_KEY. Add it to your shell config or a local .env file, then try again.",
    });
  }

  const body = await readJson(req);
  const filename = cleanText(body?.filename);
  const mimeType = cleanText(body?.mimeType);
  const dataUrl = cleanText(body?.dataUrl);
  const width = clampNumber(Number(body?.width) || 0, 0, 2400);
  const height = clampNumber(Number(body?.height) || 0, 0, 2400);
  const requestId = cleanText(body?.requestId);
  const requestMode = cleanText(body?.requestMode) || "upload";
  const colorAnalysis = normalizeColorAnalysis(body?.colorAnalysis);
  const promptPreset = cleanText(body?.promptPreset);
  const promptOverride =
    body?.promptOverride && typeof body.promptOverride === "object"
      ? body.promptOverride
      : null;
  const promptTemplates = await resolvePromptTemplates({
    preset: promptPreset,
    override: promptOverride,
  });

  if (!filename || !mimeType || !dataUrl) {
    return sendJson(res, 400, { error: "Expected filename, mimeType, and dataUrl." });
  }

  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    return sendJson(res, 400, { error: "Invalid dataUrl." });
  }

  const reference = { filename, mimeType, width, height, colorAnalysis, requestId, requestMode };

  try {
    if (promptTemplates.mode === "single-stage") {
      const painterPayload = await runDirectStudyPass(
        credentials,
        reference,
        parsed,
        promptTemplates
      );
      return sendJson(
        res,
        200,
        normalizeStudyPayload(painterPayload, null, reference, "", promptTemplates, {
          draftsmanReady: false,
          painterReady: true,
          mode: "single-stage",
        })
      );
    }

    const draftPayload = await runDraftsmanPass(
      credentials,
      reference,
      parsed,
      promptTemplates
    );
    let painterPayload = null;
    let painterError = "";

    try {
      painterPayload = await runPainterPass(
        credentials,
        reference,
        draftPayload,
        parsed,
        promptTemplates
      );
    } catch (error) {
      painterError = cleanText(error?.message) || "Painter stage failed.";
    }

    return sendJson(
      res,
      200,
      normalizeStudyPayload(
        painterPayload,
        draftPayload,
        reference,
        painterError,
        promptTemplates
      )
    );
  } catch (error) {
    const payload = {
      error: cleanText(error?.message) || "Paintscape failed to deconstruct the image.",
    };
    if (error?.details && typeof error.details === "object") {
      payload.debug = error.details;
    }
    return sendJson(res, error?.statusCode || 502, payload);
  }
}

async function resolveGeminiCredentials() {
  const direct = cleanText(process.env.GEMINI_API_KEY);
  if (direct) {
    return { key: direct, source: "environment" };
  }

  const candidates = [
    { file: path.join(ROOT, ".env.local"), source: ".env.local" },
    { file: path.join(ROOT, ".env"), source: ".env" },
    { file: path.join(os.homedir(), ".zshrc"), source: "~/.zshrc" },
    { file: path.join(os.homedir(), ".zprofile"), source: "~/.zprofile" },
  ];

  for (const candidate of candidates) {
    const value = await readGeminiKeyFromFile(candidate.file);
    if (value) {
      return { key: value, source: candidate.source };
    }
  }

  return { key: "", source: "" };
}

async function readGeminiKeyFromFile(filename) {
  try {
    const contents = await fs.readFile(filename, "utf8");
    return extractEnvValue(contents, "GEMINI_API_KEY");
  } catch (error) {
    return "";
  }
}

async function resolvePromptTemplates(options = {}) {
  const overridePayload = normalizePromptTemplateConfig(
    options?.override,
    "request-override"
  );
  if (overridePayload) {
    return overridePayload;
  }

  const presetPayload = await loadPromptPreset(options?.preset);
  if (presetPayload) {
    return presetPayload;
  }

  for (const filename of PROMPT_CONFIG_FILENAMES) {
    try {
      const contents = await fs.readFile(filename, "utf8");
      const parsed = normalizePromptTemplateConfig(
        JSON.parse(contents),
        path.basename(filename)
      );
      if (parsed) {
        return parsed;
      }
    } catch (error) {
      continue;
    }
  }

  return {
    ...PUBLIC_PROMPT_TEMPLATES,
    source: "embedded-public-defaults",
  };
}

async function loadPromptPreset(query) {
  const normalizedQuery = cleanText(query).toLowerCase();
  if (!normalizedQuery) {
    return null;
  }

  let entries;
  try {
    entries = await fs.readdir(PROMPT_PRESET_DIR, { withFileTypes: true });
  } catch (error) {
    return null;
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();

  for (const name of files) {
    try {
      const source = path.join(PROMPT_PRESET_DIR, name);
      const payload = normalizePromptTemplateConfig(
        JSON.parse(await fs.readFile(source, "utf8")),
        path.join("prompt-presets", name)
      );
      if (!payload) {
        continue;
      }

      const candidates = [
        cleanText(payload.version),
        cleanText(payload.label),
        cleanText(payload.family),
        path.basename(name, ".json"),
        name,
      ]
        .filter(Boolean)
        .map((value) => value.toLowerCase());

      if (candidates.includes(normalizedQuery)) {
        return payload;
      }
    } catch (error) {
      continue;
    }
  }

  return null;
}

function normalizePromptTemplateConfig(payload, sourceLabel) {
  const mode = cleanText(payload?.mode) || "two-stage";
  const directTemplate = cleanText(payload?.directTemplate);
  const draftsmanTemplate = cleanText(payload?.draftsmanTemplate);
  const painterTemplate = cleanText(payload?.painterTemplate);
  const hasDirectTemplate = mode === "single-stage" && directTemplate;
  const hasTwoStageTemplates = draftsmanTemplate && painterTemplate;

  if (!hasDirectTemplate && !hasTwoStageTemplates) {
    return null;
  }

  const source = cleanText(sourceLabel) || "prompt-config";
  const fallbackName = path.basename(source).replace(/\.json$/i, "") || "prompt-config";
  return {
    mode: hasDirectTemplate ? "single-stage" : "two-stage",
    version: cleanText(payload?.version) || fallbackName,
    label:
      cleanText(payload?.label) || cleanText(payload?.version) || fallbackName,
    family: cleanText(payload?.family) || "",
    notes: cleanText(payload?.notes) || "",
    directTemplate,
    draftsmanTemplate: payload.draftsmanTemplate || "",
    painterTemplate: payload.painterTemplate || "",
    source,
  };
}

function fillPromptTemplate(template, replacements) {
  return Object.entries(replacements).reduce(
    (output, [token, value]) => output.replaceAll(`{{${token}}}`, String(value ?? "")),
    template
  );
}

function normalizeColorAnalysis(colorAnalysis) {
  if (!colorAnalysis || typeof colorAnalysis !== "object") {
    return null;
  }

  return {
    sampleSize: {
      width: clampNumber(Number(colorAnalysis?.sampleSize?.width) || 0, 0, 512),
      height: clampNumber(Number(colorAnalysis?.sampleSize?.height) || 0, 0, 512),
    },
    averageColor: normalizeColorStat(colorAnalysis?.averageColor),
    palette: Array.isArray(colorAnalysis?.palette)
      ? colorAnalysis.palette.slice(0, 8).map((entry) => ({
          role: cleanText(entry?.role) || "support-pass",
          hex: normalizeHex(entry?.hex) || "",
          name: cleanText(entry?.name) || "",
          usage: cleanText(entry?.usage) || "",
        }))
      : [],
    verticalBands: normalizeColorBandArray(colorAnalysis?.verticalBands),
    horizontalBands: normalizeColorBandArray(colorAnalysis?.horizontalBands),
    contrastRows: Array.isArray(colorAnalysis?.contrastRows)
      ? colorAnalysis.contrastRows.slice(0, 6).map((entry) => ({
          yPercent: clampNumber(Number(entry?.yPercent) || 0, 0, 100),
          strength: clampNumber(Number(entry?.strength) || 0, 0, 1000),
          hexAbove: normalizeHex(entry?.hexAbove) || "",
          hexBelow: normalizeHex(entry?.hexBelow) || "",
        }))
      : [],
    darkAnchors: Array.isArray(colorAnalysis?.darkAnchors)
      ? colorAnalysis.darkAnchors.slice(0, 6).map((entry) => ({
          xPercent: clampNumber(Number(entry?.xPercent) || 0, 0, 100),
          yPercent: clampNumber(Number(entry?.yPercent) || 0, 0, 100),
          strength: clampNumber(Number(entry?.strength) || 0, 0, 1),
          cell: cleanText(entry?.cell) || "",
        }))
      : [],
    reflectionHint: colorAnalysis?.reflectionHint
      ? {
          detected: Boolean(colorAnalysis.reflectionHint.detected),
          axisYPercent: Number.isFinite(Number(colorAnalysis?.reflectionHint?.axisYPercent))
            ? clampNumber(Number(colorAnalysis.reflectionHint.axisYPercent), 0, 100)
            : null,
          confidence: clampNumber(Number(colorAnalysis?.reflectionHint?.confidence) || 0, 0, 1),
        }
      : null,
  };
}

function normalizeColorBandArray(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.slice(0, 8).map((entry) => ({
    label: cleanText(entry?.label) || "band",
    startPercent: clampNumber(Number(entry?.startPercent) || 0, 0, 100),
    endPercent: clampNumber(Number(entry?.endPercent) || 0, 0, 100),
    ...normalizeColorStat(entry),
  }));
}

function normalizeColorStat(entry) {
  return {
    hex: normalizeHex(entry?.hex) || "",
    lightness: clampNumber(Number(entry?.lightness) || 0, 0, 100),
    saturation: clampNumber(Number(entry?.saturation) || 0, 0, 100),
    averageLuminance: clampNumber(Number(entry?.averageLuminance) || 0, 0, 255),
  };
}

function formatColorAnalysisForPrompt(colorAnalysis) {
  if (!colorAnalysis) {
    return "Algorithmic color report: unavailable.";
  }

  const lines = [];
  if (colorAnalysis.sampleSize?.width && colorAnalysis.sampleSize?.height) {
    lines.push(
      `Algorithmic pixel report sample size: ${colorAnalysis.sampleSize.width} x ${colorAnalysis.sampleSize.height}.`
    );
  }

  if (colorAnalysis.averageColor?.hex) {
    lines.push(
      `Overall average color: ${colorAnalysis.averageColor.hex} (lightness ${colorAnalysis.averageColor.lightness.toFixed(
        1
      )}, saturation ${colorAnalysis.averageColor.saturation.toFixed(1)}).`
    );
  }

  if (colorAnalysis.palette?.length) {
    lines.push(
      `Dominant palette from pixel sampling: ${colorAnalysis.palette
        .map((entry) => `${entry.role} ${entry.hex} ${entry.name}`.trim())
        .join("; ")}.`
    );
  }

  if (colorAnalysis.reflectionHint) {
    lines.push(
      `Structural hint from local analysis: reflection detected ${colorAnalysis.reflectionHint.detected ? "true" : "false"}${
        colorAnalysis.reflectionHint.axisYPercent !== null
          ? ` with axis near ${colorAnalysis.reflectionHint.axisYPercent.toFixed(1)}%`
          : ""
      } (confidence ${colorAnalysis.reflectionHint.confidence.toFixed(3)}).`
    );
  }

  if (colorAnalysis.verticalBands?.length) {
    lines.push(
      `Vertical bands: ${colorAnalysis.verticalBands
        .map(
          (band) =>
            `${band.label} ${band.startPercent.toFixed(1)}-${band.endPercent.toFixed(1)}% avg ${band.hex} lightness ${band.lightness.toFixed(1)}`
        )
        .join("; ")}.`
    );
  }

  if (colorAnalysis.horizontalBands?.length) {
    lines.push(
      `Horizontal bands: ${colorAnalysis.horizontalBands
        .map(
          (band) =>
            `${band.label} ${band.startPercent.toFixed(1)}-${band.endPercent.toFixed(1)}% avg ${band.hex}`
        )
        .join("; ")}.`
    );
  }

  if (colorAnalysis.contrastRows?.length) {
    lines.push(
      `Strong row transitions: ${colorAnalysis.contrastRows
        .map(
          (row) =>
            `${row.yPercent.toFixed(1)}% strength ${row.strength.toFixed(
              1
            )} from ${row.hexAbove || "n/a"} to ${row.hexBelow || "n/a"}`
        )
        .join("; ")}.`
    );
  }

  if (colorAnalysis.darkAnchors?.length) {
    lines.push(
      `Dark anchor clusters: ${colorAnalysis.darkAnchors
        .map(
          (anchor) =>
            `(${anchor.xPercent.toFixed(1)}%, ${anchor.yPercent.toFixed(
              1
            )}%) strength ${anchor.strength.toFixed(3)}`
        )
        .join("; ")}.`
    );
  }

  return lines.join("\n");
}

function formatAuthoritativePaletteForPrompt(colorAnalysis) {
  if (!colorAnalysis?.palette?.length) {
    return "[]";
  }

  return JSON.stringify(
    colorAnalysis.palette.map((entry) => ({
      hex: entry.hex,
      name: entry.name,
      usage: entry.usage,
    }))
  );
}

function formatReflectionHintForPrompt(colorAnalysis) {
  if (!colorAnalysis?.reflectionHint) {
    return "false";
  }

  return colorAnalysis.reflectionHint.detected ? "true" : "false";
}

function extractEnvValue(contents, name) {
  const match = contents.match(
    new RegExp(
      `^\\s*(?:export\\s+)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\n#]+))`,
      "m"
    )
  );
  if (!match) {
    return "";
  }
  return cleanText(match[1] || match[2] || match[3]);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    return null;
  }
  return { mimeType: match[1], base64: match[2] };
}

function buildDraftsmanPrompt(reference, templates) {
  const sizeLine =
    reference.width && reference.height
      ? `The uploaded image dimensions are ${reference.width} by ${reference.height} pixels.`
      : "The original pixel dimensions are not guaranteed, so infer the aspect ratio from the image itself.";
  const colorReport = formatColorAnalysisForPrompt(reference.colorAnalysis);
  const freshDirective = buildFreshAnalysisDirective(reference);

  const basePrompt = fillPromptTemplate(templates.draftsmanTemplate, {
    FILENAME: reference.filename,
    REFERENCE_DIMENSIONS: sizeLine,
    ALGORITHMIC_COLOR_REPORT: colorReport,
    AUTHORITATIVE_PALETTE: formatAuthoritativePaletteForPrompt(reference.colorAnalysis),
    REFLECTION_HINT: formatReflectionHintForPrompt(reference.colorAnalysis),
  });
  return [
    basePrompt,
    DRAFTSMAN_CONTRACT_APPENDIX,
    buildLocalEvidenceChecklist(reference.colorAnalysis),
    freshDirective,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildPainterPrompt(reference, draftPayload, templates) {
  const colorReport = formatColorAnalysisForPrompt(reference.colorAnalysis);
  const freshDirective = buildFreshAnalysisDirective(reference);
  const structuralAudit = summarizeStructuralDraftForPrompt(draftPayload);
  const basePrompt = fillPromptTemplate(templates.painterTemplate, {
    FILENAME: reference.filename,
    STRUCTURAL_JSON: JSON.stringify(draftPayload),
    STRUCTURAL_AUDIT: structuralAudit,
    ALGORITHMIC_COLOR_REPORT: colorReport,
    AUTHORITATIVE_PALETTE: formatAuthoritativePaletteForPrompt(reference.colorAnalysis),
    REFLECTION_HINT: formatReflectionHintForPrompt(reference.colorAnalysis),
  });
  return [
    basePrompt,
    PAINTER_CONTRACT_APPENDIX,
    buildLocalEvidenceChecklist(reference.colorAnalysis),
    freshDirective,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildDirectStudyPrompt(reference, templates) {
  return fillPromptTemplate(templates.directTemplate, {
    FILENAME: reference.filename,
    REFERENCE_DIMENSIONS:
      reference.width && reference.height
        ? `The uploaded image dimensions are ${reference.width} by ${reference.height} pixels.`
        : "Infer the output aspect ratio from the image itself.",
    ALGORITHMIC_COLOR_REPORT: formatColorAnalysisForPrompt(reference.colorAnalysis),
    AUTHORITATIVE_PALETTE: formatAuthoritativePaletteForPrompt(reference.colorAnalysis),
    REFLECTION_HINT: formatReflectionHintForPrompt(reference.colorAnalysis),
  });
}

function buildModelResponseDebug(payload) {
  const text = cleanText(payload?.text);
  const previewLimit = 4000;

  return {
    finishReason: cleanText(payload?.finishReason) || "",
    textLength: text.length,
    preview: text ? text.slice(0, previewLimit) : "",
    tailPreview: text ? text.slice(-Math.min(1200, text.length)) : "",
    hint: diagnoseJsonFailure(text),
  };
}

function diagnoseJsonFailure(text) {
  const source = cleanText(text);
  if (!source) {
    return "empty-response";
  }

  const hints = [];
  if (/```/m.test(source)) {
    hints.push("contains-code-fence");
  }
  if (/<analysis>/i.test(source)) {
    hints.push("contains-analysis-block");
  }
  if (/\.\.\./.test(source)) {
    hints.push("contains-ellipsis");
  }
  if (!source.trim().startsWith("{")) {
    hints.push("leading-text-before-json");
  }
  if (!source.trim().endsWith("}")) {
    hints.push("trailing-text-or-truncation");
  }
  if (/,\s*[}\]]/m.test(source)) {
    hints.push("trailing-commas");
  }
  if (/"content"\s*:\s*"<[^"]*"/m.test(source)) {
    hints.push("defs-content-may-have-unescaped-double-quotes");
  }

  return hints.join(", ");
}

function buildLocalEvidenceChecklist(colorAnalysis) {
  if (!colorAnalysis || typeof colorAnalysis !== "object") {
    return "";
  }

  const lines = ["LOCAL EVIDENCE CHECKLIST:"];
  let count = 0;

  if (colorAnalysis.reflectionHint?.detected && colorAnalysis.reflectionHint.confidence >= 0.45) {
    const axisText =
      colorAnalysis.reflectionHint.axisYPercent !== null
        ? ` near ${colorAnalysis.reflectionHint.axisYPercent.toFixed(1)}%`
        : "";
    lines.push(
      `- Reflection is plausible${axisText}. If the source image supports it, keep source forms and reflected forms as separate structures instead of flattening them together.`
    );
    count += 1;
  }

  if (Array.isArray(colorAnalysis.contrastRows) && colorAnalysis.contrastRows.length) {
    const rows = colorAnalysis.contrastRows
      .slice(0, 3)
      .map((row) => `${row.yPercent.toFixed(1)}%`)
      .join(", ");
    lines.push(
      `- Strong horizontal transitions appear near ${rows}. Preserve those breaks when they align with real silhouettes, horizon cuts, or wash shifts.`
    );
    count += 1;
  }

  if (Array.isArray(colorAnalysis.darkAnchors) && colorAnalysis.darkAnchors.length >= 3) {
    const anchors = colorAnalysis.darkAnchors
      .slice(0, 4)
      .map(
        (anchor) =>
          `(${anchor.xPercent.toFixed(1)}%, ${anchor.yPercent.toFixed(1)}%)`
      )
      .join(", ");
    lines.push(
      `- Small dark anchors were detected around ${anchors}. Preserve visible poles, birds, fixtures, letters, or other tiny accents instead of erasing them.`
    );
    count += 1;
  }

  const waterMotionHint = buildWaterMotionHint(colorAnalysis);
  if (waterMotionHint) {
    lines.push(`- ${waterMotionHint}`);
    count += 1;
  }

  return count ? lines.join("\n") : "";
}

function buildWaterMotionHint(colorAnalysis) {
  const anchors = Array.isArray(colorAnalysis?.darkAnchors) ? colorAnalysis.darkAnchors : [];
  const centralLowerAnchors = anchors.filter(
    (anchor) => anchor.xPercent >= 32 && anchor.xPercent <= 68 && anchor.yPercent >= 55
  );
  const strongRows = Array.isArray(colorAnalysis?.contrastRows)
    ? colorAnalysis.contrastRows.filter((row) => row.yPercent >= 40 && row.yPercent <= 90)
    : [];
  const reflectiveCue = Boolean(colorAnalysis?.reflectionHint?.detected);

  if (centralLowerAnchors.length >= 2 && strongRows.length >= 2 && reflectiveCue) {
    return "Water-surface scene likely: treat the bright vertical reflection as a narrow broken column rather than a full-width band, and preserve concentric ripple rings, wake sweeps, hull facets, paddles, and the central figure as separate structures.";
  }

  if (centralLowerAnchors.length >= 2 && strongRows.length >= 2) {
    return "A central subject with surrounding water motion is likely: preserve wake arcs, ripple rings, paddle lines, and a distinct hull-plus-figure grouping instead of reducing the lower half to flat stripes.";
  }

  return "";
}

function summarizeStructuralDraftForPrompt(draftPayload) {
  const layers = Array.isArray(draftPayload?.layers) ? draftPayload.layers : [];
  const counts = {
    baseWash: 0,
    softVolume: 0,
    hardGeometry: 0,
    microDetail: 0,
  };
  const materialCounts = {
    fluid: 0,
    rigid: 0,
  };
  let elementCount = 0;

  layers.forEach((layer) => {
    const type = cleanText(layer?.ontology_type || layer?.type)
      .toLowerCase()
      .replace(/[_-]+/g, " ");
    const materialClass = cleanText(layer?.material_class).toLowerCase();
    if (type === "base wash" || type === "wash" || type === "base") counts.baseWash += 1;
    else if (type === "soft volume" || type === "volume") counts.softVolume += 1;
    else if (type === "hard geometry" || type === "geometry" || type === "shape") counts.hardGeometry += 1;
    else if (type === "micro detail" || type === "focal detail" || type === "detail") counts.microDetail += 1;
    if (materialClass === "fluid") materialCounts.fluid += 1;
    if (materialClass === "rigid") materialCounts.rigid += 1;
    elementCount += Array.isArray(layer?.elements) ? layer.elements.length : 0;
  });

  const layerNames = layers
    .slice(0, 8)
    .map((layer) => cleanText(layer?.name))
    .filter(Boolean)
    .join("; ");
  const reflectionValue =
    draftPayload?.has_reflection ??
    draftPayload?.composition?.reflection_present ??
    false;
  const reflectionAxis =
    draftPayload?.reflection_axis_y_percent ??
    draftPayload?.composition?.reflection_axis_y_percent ??
    draftPayload?.composition?.horizon_y_percent ??
    draftPayload?.horizon_y_percent;

  const lines = [
    `Structural audit: ${layers.length} draft layers and ${elementCount} mapped elements.`,
    `Ontology counts: Base Wash ${counts.baseWash}, Soft Volume ${counts.softVolume}, Hard Geometry ${counts.hardGeometry}, Micro-Detail ${counts.microDetail}.`,
  ];

  if (materialCounts.fluid || materialCounts.rigid) {
    lines.push(
      `Material counts: fluid ${materialCounts.fluid}, rigid ${materialCounts.rigid}.`
    );
  }

  if (layerNames) {
    lines.push(`Named draft layers: ${layerNames}.`);
  }

  if (reflectionValue) {
    lines.push(
      `Reflection is present${Number.isFinite(Number(reflectionAxis)) ? ` with axis near ${Number(reflectionAxis).toFixed(1)}%` : ""}.`
    );
  }

  return lines.join("\n");
}

function buildFreshAnalysisDirective(reference) {
  const token = cleanText(reference?.requestId);
  const mode = cleanText(reference?.requestMode) || "upload";
  if (!token) {
    return "";
  }
  if (mode === "reanalyze") {
    return `Fresh analysis token: ${token}. This is an explicit reanalysis request for the same source image. Re-evaluate the composition from the image and the algorithmic color report from scratch, and do not simply restate a previous simplified solution.`;
  }
  return `Analysis token: ${token}. Treat this as a distinct source analysis request.`;
}

function buildStageRetryDirective(stage, reason) {
  const label = cleanText(stage) || "Stage";
  const normalizedLabel = label.toLowerCase();
  const lines = [
    `RETRY INSTRUCTION FOR ${label.toUpperCase()}:`,
    `The previous attempt was rejected for this reason: ${cleanText(reason) || "The JSON was incomplete or too sparse."}`,
    "Re-read the source image instead of paraphrasing the earlier answer.",
    "Return exactly one valid JSON object and keep it compact enough to finish cleanly.",
  ];

  if (normalizedLabel === "draftsman") {
    lines.push(
      "Make sure visible layers have a category label, z-index, and non-empty elements arrays whenever structure is present."
    );
  } else if (normalizedLabel === "direct study") {
    lines.push(
      "Keep each description and paintingTip compact, spend tokens on SVG geometry, and reuse transform attributes instead of manually duplicating reflected shapes when possible."
    );
  } else {
    lines.push(
      "Prefer fewer meaningful SVG elements over verbose prose, but do not leave meaningful layers empty."
    );
  }

  return lines.join("\n");
}

function isRetryableStageError(error) {
  const statusCode = Number(error?.statusCode) || 0;
  return ![400, 401, 403].includes(statusCode);
}

async function runDraftsmanPass(credentials, reference, parsedImage, templates) {
  const temperatures = [0.2, 0.12];
  let lastError = null;

  for (let attemptIndex = 0; attemptIndex < temperatures.length; attemptIndex += 1) {
    const retryDirective =
      attemptIndex > 0
        ? buildStageRetryDirective("Draftsman", lastError?.message)
        : "";

    try {
      const completion = await requestGeminiText({
        credentials,
        parts: [
          {
            text: [buildDraftsmanPrompt(reference, templates), retryDirective]
              .filter(Boolean)
              .join("\n\n"),
          },
          {
            inlineData: {
              mimeType: parsedImage.mimeType,
              data: parsedImage.base64,
            },
          },
        ],
        temperature: temperatures[attemptIndex],
      });

      const text = completion.text;
      const rawPayload = extractJsonPayload(text);
      if (!rawPayload) {
        throw createHttpError(
          "Draftsman returned invalid JSON.",
          502,
          buildModelResponseDebug(completion)
        );
      }

      const payload = canonicalizeDraftPayload(rawPayload, reference);
      if (!payload) {
        throw createHttpError("Draftsman returned unusable structural JSON.", 502);
      }
      assertDraftPayloadQuality(payload, reference);
      return payload;
    } catch (error) {
      lastError = error;
      if (attemptIndex === temperatures.length - 1 || !isRetryableStageError(error)) {
        break;
      }
    }
  }

  throw lastError || createHttpError("Draftsman failed to produce structural JSON.", 502);
}

async function runPainterPass(credentials, reference, draftPayload, parsedImage, templates) {
  const baseTemperature = reference.requestMode === "reanalyze" ? 0.64 : 0.52;
  const temperatures = [baseTemperature, Math.max(0.24, baseTemperature - 0.12)];
  let lastError = null;

  for (let attemptIndex = 0; attemptIndex < temperatures.length; attemptIndex += 1) {
    const retryDirective =
      attemptIndex > 0
        ? buildStageRetryDirective("Painter", lastError?.message)
        : "";

    try {
      const completion = await requestGeminiText({
        credentials,
        parts: [
          {
            text: [buildPainterPrompt(reference, draftPayload, templates), retryDirective]
              .filter(Boolean)
              .join("\n\n"),
          },
          {
            inlineData: {
              mimeType: parsedImage.mimeType,
              data: parsedImage.base64,
            },
          },
        ],
        temperature: temperatures[attemptIndex],
      });

      const text = completion.text;
      const rawPayload = extractJsonPayload(text);
      if (!rawPayload) {
        throw createHttpError(
          "Painter returned invalid JSON.",
          502,
          buildModelResponseDebug(completion)
        );
      }

      const payload = canonicalizePainterPayload(rawPayload, draftPayload, reference);
      if (!payload) {
        throw createHttpError("Painter returned unusable SVG JSON.", 502);
      }
      assertPainterPayloadQuality(payload, draftPayload, reference);
      return payload;
    } catch (error) {
      lastError = error;
      if (attemptIndex === temperatures.length - 1 || !isRetryableStageError(error)) {
        break;
      }
    }
  }

  throw lastError || createHttpError("Painter failed to produce SVG JSON.", 502);
}

async function runDirectStudyPass(credentials, reference, parsedImage, templates) {
  const temperatures = [0.38, 0.28];
  let lastError = null;

  for (let attemptIndex = 0; attemptIndex < temperatures.length; attemptIndex += 1) {
    const retryDirective =
      attemptIndex > 0
        ? buildStageRetryDirective("Direct Study", lastError?.message)
        : "";

    try {
      const completion = await requestGeminiText({
        credentials,
        parts: [
          {
            text: [buildDirectStudyPrompt(reference, templates), retryDirective]
              .filter(Boolean)
              .join("\n\n"),
          },
          {
            inlineData: {
              mimeType: parsedImage.mimeType,
              data: parsedImage.base64,
            },
          },
        ],
        temperature: temperatures[attemptIndex],
      });

      const text = completion.text;
      const rawPayload = extractJsonPayload(text);
      if (!rawPayload) {
        throw createHttpError(
          "Direct study prompt returned invalid JSON.",
          502,
          buildModelResponseDebug(completion)
        );
      }

      const payload = canonicalizePainterPayload(rawPayload, null, reference);
      if (!payload) {
        throw createHttpError("Direct study prompt returned unusable SVG JSON.", 502);
      }
      assertPainterPayloadQuality(payload, null, reference);
      return payload;
    } catch (error) {
      lastError = error;
      if (attemptIndex === temperatures.length - 1 || !isRetryableStageError(error)) {
        break;
      }
    }
  }

  throw lastError || createHttpError("Direct study prompt failed to produce SVG JSON.", 502);
}

async function requestGeminiSvgText({
  credentials,
  model,
  parts,
  maxTokens,
}) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model || GEMINI_MODEL
    )}:generateContent?key=${encodeURIComponent(credentials.key)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: maxTokens || 65536,
        },
      }),
    }
  );

  const geminiJson = await response.json().catch(() => null);
  if (!response.ok) {
    throw createHttpError(
      geminiJson?.error?.message ||
        "The upstream SVG request failed before a response was returned.",
      response.status
    );
  }

  if (geminiJson?.promptFeedback?.blockReason) {
    throw createHttpError(
      `Gemini blocked: ${geminiJson.promptFeedback.blockReason}`,
      502
    );
  }

  const text = extractResponseText(geminiJson);
  if (!text) {
    throw createHttpError("The upstream SVG request returned an empty response.", 502);
  }

  return {
    text,
    finishReason: cleanText(geminiJson?.candidates?.[0]?.finishReason),
  };
}

async function requestGeminiText({
  credentials,
  parts,
  temperature,
}) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1/models/${encodeURIComponent(
      GEMINI_MODEL
    )}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": credentials.key,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature,
          maxOutputTokens: 16384,
        },
      }),
    }
  );

  const geminiJson = await response.json().catch(() => null);
  if (!response.ok) {
    throw createHttpError(
      geminiJson?.error?.message ||
        "The upstream study request failed before a structured response was returned.",
      response.status
    );
  }

  const text = extractResponseText(geminiJson);
  if (!text) {
    throw createHttpError("The upstream study request returned an empty response.", 502);
  }

  return {
    text,
    finishReason: cleanText(geminiJson?.candidates?.[0]?.finishReason),
  };
}

function createHttpError(message, statusCode, details = null) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details && typeof details === "object") {
    error.details = details;
  }
  return error;
}

function extractResponseText(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return "";
  }
  return parts
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

function extractJsonPayload(text) {
  const normalized = normalizeJsonLikeText(text);
  const strippedFence = stripCodeFence(normalized);
  const strippedAnalysis = stripAnalysisBlock(strippedFence || normalized);
  const sliced = sliceJsonObject(strippedAnalysis || strippedFence || normalized);
  const candidates = [
    normalized,
    strippedFence,
    strippedAnalysis,
    sliced,
    stripTrailingCommas(normalized),
    stripTrailingCommas(strippedFence),
    stripTrailingCommas(strippedAnalysis),
    stripTrailingCommas(sliced),
  ];

  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    try {
      return JSON.parse(candidate);
    } catch (error) {
      continue;
    }
  }

  return null;
}

function normalizeJsonLikeText(text) {
  if (typeof text !== "string") {
    return "";
  }

  return text.replace(/^\uFEFF/, "").trim();
}

function stripCodeFence(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  return fenced ? fenced[1].trim() : "";
}

function stripAnalysisBlock(text) {
  if (typeof text !== "string") {
    return "";
  }

  return text.replace(/<analysis>[\s\S]*?<\/analysis>/gi, "").trim();
}

function sliceJsonObject(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return "";
  }
  return text.slice(start, end + 1).trim();
}

function stripTrailingCommas(text) {
  if (typeof text !== "string" || !text) {
    return "";
  }

  return text.replace(/,\s*([}\]])/g, "$1");
}

function normalizeDraftSubjects(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .slice(0, 6)
    .map((item, index) => {
      const cx = normalizeViewboxCoordinate(item?.cx ?? item?.x ?? item?.center_x);
      const cy = normalizeViewboxCoordinate(item?.cy ?? item?.y ?? item?.center_y);
      const w = normalizeViewboxCoordinate(item?.w ?? item?.width);
      const h = normalizeViewboxCoordinate(item?.h ?? item?.height);
      const angle = clampNumber(Number(item?.angle) || 0, -180, 180);
      const name = cleanText(item?.name) || cleanText(item?.label) || `Subject ${index + 1}`;

      if (cx === null || cy === null || w === null || h === null) {
        return null;
      }

      return { name, cx, cy, w, h, angle };
    })
    .filter(Boolean);
}

function normalizeViewboxCoordinate(value) {
  if (!Number.isFinite(Number(value))) {
    return null;
  }

  const numeric = Number(value);
  if (numeric >= 0 && numeric <= 100) {
    return clampNumber(numeric * 10, 0, 1000);
  }

  return clampNumber(numeric, 0, 1000);
}

function inferAspectRatioLabel(width, height) {
  if (!Number.isFinite(Number(width)) || !Number.isFinite(Number(height))) {
    return "";
  }

  const normalizedWidth = Number(width);
  const normalizedHeight = Number(height);
  if (!normalizedWidth || !normalizedHeight) {
    return "";
  }

  const ratio = normalizedWidth / normalizedHeight;
  if (Math.abs(ratio - 1) <= 0.08) {
    return "Square";
  }

  return ratio > 1 ? "Landscape" : "Portrait";
}

function canonicalizeDraftPayload(payload, reference) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const reflection = payload?.reflection && typeof payload.reflection === "object"
    ? payload.reflection
    : null;
  const horizonY = firstFiniteNumber(
    payload?.horizon_y_percent,
    payload?.composition?.horizon_y_percent,
    payload?.horizonYPercent
  );
  const reflectionAxis = firstFiniteNumber(
    payload?.reflection_axis_y_percent,
    payload?.composition?.reflection_axis_y_percent,
    reflection?.axis_y_percent,
    reflection?.axisYPercent
  );
  const reflectionPresent =
    typeof payload?.has_reflection === "boolean"
      ? payload.has_reflection
      : typeof payload?.composition?.reflection_present === "boolean"
        ? payload.composition.reflection_present
        : typeof reflection?.present === "boolean"
          ? reflection.present
          : typeof reflection?.detected === "boolean"
            ? reflection.detected
            : false;
  const palette = normalizeDraftPalette(payload?.palette, reference?.colorAnalysis);
  const details = normalizeFocalDetails(
    payload?.focal_details || payload?.focalDetails || payload?.details
  );
  const layers = normalizeDraftLayers(payload?.layers, palette);
  const subjects = normalizeDraftSubjects(
    payload?.composition?.subjects || payload?.subjects
  );
  const aspectRatio =
    cleanText(payload?.composition?.aspect_ratio) ||
    cleanText(payload?.aspect_ratio) ||
    inferAspectRatioLabel(reference?.width, reference?.height);
  const perspectiveNotes =
    cleanText(payload?.composition?.perspective_notes) ||
    cleanText(payload?.perspective_notes);
  const title = cleanText(payload?.title) || formatTitleFromFilename(reference?.filename || "Study");
  const summary =
    cleanText(payload?.summary) ||
    cleanText(payload?.horizon_description) ||
    "Draftsman mapped the reference into paint-order structure.";
  const compositionNotes = [
    cleanText(payload?.horizon_description),
    cleanText(payload?.horizon_silhouette),
    cleanText(payload?.composition?.notes),
    cleanText(reflection?.description),
  ]
    .filter(Boolean)
    .join(" ");

  const canonical = {
    title,
    summary,
    canvas: {
      width: clampNumber(Number(reference?.width) || 0, 320, 2400) || 900,
      height: clampNumber(Number(reference?.height) || 0, 320, 2400) || 1200,
      background: palette[0]?.hex || DEFAULT_PALETTE[0].hex,
    },
    horizon_y_percent: horizonY,
    has_reflection: reflectionPresent,
    reflection_axis_y_percent: reflectionAxis,
    palette,
    layers,
    details,
    composition: {
      horizon_y_percent: horizonY,
      horizon_description:
        cleanText(payload?.horizon_description) ||
        cleanText(payload?.composition?.horizon_description) ||
        "",
      horizon_silhouette:
        cleanText(payload?.horizon_silhouette) ||
        cleanText(payload?.composition?.horizon_silhouette) ||
        "",
      reflection_present: reflectionPresent,
      reflection_type: cleanText(reflection?.type),
      reflection_axis_y_percent: reflectionAxis,
      notes: compositionNotes,
      aspect_ratio: aspectRatio,
      viewbox:
        cleanText(payload?.composition?.viewbox) ||
        cleanText(payload?.viewbox) ||
        "0 0 1000 1000",
      perspective_notes: perspectiveNotes,
      subjects,
      light_direction: cleanText(payload?.light?.direction),
      warm_zone: cleanText(payload?.light?.warm_zone),
      cool_zone: cleanText(payload?.light?.cool_zone),
    },
    analysis: {
      intro:
        "Draftsman completed a structural inventory of the reference image for the downstream SVG pass.",
      sections: [
        {
          title: "Structural Inventory",
          body: `Mapped ${layers.length} structural layers across wash, volume, geometry, and detail categories.`,
          note: [compositionNotes, perspectiveNotes].filter(Boolean).join(" "),
        },
      ],
    },
  };

  canonical.__meta = {
    layerCount: layers.length,
    elementCount: layers.reduce(
      (sum, layer) => sum + (Array.isArray(layer?.elements) ? layer.elements.length : 0),
      0
    ),
    detailCount: details.length,
  };

  return canonical;
}

function normalizeDraftPalette(palette, colorAnalysis) {
  const authoritative = Array.isArray(colorAnalysis?.palette)
    ? colorAnalysis.palette
        .map((entry) => ({
          hex: normalizeHex(entry?.hex),
          name: cleanText(entry?.name),
          usage: cleanText(entry?.usage),
        }))
        .filter((entry) => entry.hex)
    : [];
  const allowedHexes = new Set(authoritative.map((entry) => entry.hex));
  const normalized = Array.isArray(palette)
    ? palette
        .slice(0, 8)
        .map((swatch, index) => {
          const hex = normalizeHex(swatch?.hex);
          if (allowedHexes.size && hex && !allowedHexes.has(hex)) {
            return null;
          }
          return {
            hex:
              hex ||
              authoritative[index % authoritative.length]?.hex ||
              DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].hex,
            name:
              cleanText(swatch?.name) ||
              cleanText(swatch?.pigment) ||
              authoritative[index % authoritative.length]?.name ||
              DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].name,
            usage:
              cleanText(swatch?.usage) ||
              cleanText(swatch?.where) ||
              authoritative[index % authoritative.length]?.usage ||
              DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].usage,
          };
        })
        .filter(Boolean)
    : [];

  if (normalized.length) {
    return normalized;
  }
  if (authoritative.length) {
    return authoritative.slice(0, 8);
  }
  return DEFAULT_PALETTE.slice();
}

function normalizeDraftLayers(layers, palette) {
  if (!Array.isArray(layers)) {
    return [];
  }

  return layers
    .slice(0, 14)
    .map((layer, index) => {
      const layerBounds =
        normalizePercentBoundsObject(layer?.bounds) ||
        normalizePercentBoundsObject(layer);
      const materialClass = normalizeDraftMaterialClass(
        layer?.material_class || layer?.materialClass || layer?.type || layer?.category
      );
      const ontologyType = normalizeDraftOntology(
        layer?.ontology_type ||
          layer?.category ||
          layer?.type ||
          materialClass,
        layerBounds
      );
      const provisionalColor =
        normalizeHex(layer?.color) ||
        normalizeHex(layer?.color_hex) ||
        palette[index % palette.length]?.hex ||
        DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].hex;
      const elements = normalizeDraftElements(layer?.elements, ontologyType, palette);
      const synthesizedElements =
        elements.length || !layerBounds
          ? elements
          : [
              buildSyntheticDraftElement(
                layer,
                ontologyType,
                layerBounds,
                provisionalColor
              ),
            ].filter(Boolean);
      if (!synthesizedElements.length) {
        return null;
      }
      const color =
        normalizeHex(layer?.color) ||
        normalizeHex(layer?.color_hex) ||
        synthesizedElements[0]?.color_hex ||
        palette[index % palette.length]?.hex ||
        DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].hex;
      return {
        id: Number(layer?.id) || index + 1,
        order:
          Number(layer?.order) ||
          Number(layer?.z_index) ||
          Number(layer?.zIndex) ||
          index + 1,
        z_index:
          Number(layer?.z_index) ||
          Number(layer?.zIndex) ||
          Number(layer?.order) ||
          index + 1,
        name: cleanText(layer?.name) || `${ontologyType} ${index + 1}`,
        material_class:
          materialClass || draftLayerTypeToMaterialClass(draftOntologyToLayerType(ontologyType)),
        ontology_type: ontologyType,
        type: ontologyType,
        bounds: layerBounds,
        color,
        opacity_hint: clampNumber(Number(layer?.opacity_hint) || 0.78, 0.05, 1),
        blend_hint: cleanBlend(layer?.blend_hint) || defaultBlendForType(draftOntologyToLayerType(ontologyType)),
        elements: synthesizedElements,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.order - right.order);
}

function normalizeDraftElements(elements, ontologyType, palette) {
  if (!Array.isArray(elements)) {
    return [];
  }

  return elements
    .slice(0, 120)
    .map((element, index) => {
      const kind = normalizeDraftElementKind(
        element?.kind || element?.type,
        ontologyType
      );
      const bounds =
        normalizePercentBoundsObject(element?.bounds) ||
        normalizePercentBoundsObject(element);
      const points = normalizePercentPointsArray(element?.points);
      const color =
        normalizeHex(element?.color_hex) ||
        normalizeHex(element?.color) ||
        normalizeHex(element?.fill) ||
        normalizeHex(element?.attrs?.fill) ||
        palette[index % palette.length]?.hex ||
        DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].hex;
      const label =
        cleanText(element?.details) ||
        cleanText(element?.label) ||
        cleanText(element?.text) ||
        cleanText(element?.type);

      if (!bounds && !points.length && kind !== "text") {
        return null;
      }

      return {
        type: kind === "gradient" ? "gradient" : "path",
        kind,
        bounds,
        points,
        color_hex: color,
        fill: color,
        colors: [color].filter(Boolean),
        opacity:
          Number.isFinite(Number(element?.opacity))
            ? clampNumber(Number(element.opacity), 0.05, 1)
            : clampNumber(Number(element?.opacity_hint) || 0.74, 0.05, 1),
        opacity_hint: clampNumber(Number(element?.opacity_hint) || Number(element?.opacity) || 0.74, 0.05, 1),
        light_role: normalizeDraftLightRole(element?.light_role, kind),
        edge_character: cleanText(element?.edge_character),
        label,
      };
    })
    .filter(Boolean);
}

function normalizeDraftMaterialClass(value) {
  const normalized = cleanText(value).toLowerCase().replace(/[_-]+/g, " ");
  if (["fluid", "atmosphere", "atmospheric", "liquid", "water", "cloud"].includes(normalized)) {
    return "fluid";
  }
  if (["rigid", "solid", "manufactured", "structural"].includes(normalized)) {
    return "rigid";
  }
  return "";
}

function normalizeDraftOntology(value, bounds) {
  const normalized = cleanText(value).toLowerCase().replace(/[_-]+/g, " ");
  const areaHint =
    Number.isFinite(Number(bounds?.w)) && Number.isFinite(Number(bounds?.h))
      ? Number(bounds.w) * Number(bounds.h)
      : Number.isFinite(Number(bounds?.width)) && Number.isFinite(Number(bounds?.height))
        ? Number(bounds.width) * Number(bounds.height)
        : 0;
  if (normalized === "base wash" || normalized === "wash" || normalized === "base") {
    return "Base Wash";
  }
  if (normalized === "soft volume" || normalized === "volume") {
    return "Soft Volume";
  }
  if (
    normalized === "hard geometry" ||
    normalized === "geometry" ||
    normalized === "shape"
  ) {
    return "Hard Geometry";
  }
  if (
    normalized === "focal detail" ||
    normalized === "micro detail" ||
    normalized === "detail"
  ) {
    return "Micro-Detail";
  }
  if (normalized === "fluid") {
    return areaHint >= 2200 ? "Base Wash" : "Soft Volume";
  }
  if (normalized === "rigid") {
    return areaHint > 0 && areaHint <= 220 ? "Micro-Detail" : "Hard Geometry";
  }
  return "Base Wash";
}

function buildSyntheticDraftElement(layer, ontologyType, bounds, color) {
  if (!bounds) {
    return null;
  }

  const mappedType = draftOntologyToLayerType(ontologyType);
  const kind = inferSyntheticElementKind(layer, mappedType);

  return {
    type: kind,
    kind,
    bounds,
    color_hex: color,
    fill: color,
    colors: [color].filter(Boolean),
    opacity_hint: clampNumber(Number(layer?.opacity_hint) || 0.74, 0.05, 1),
    light_role: normalizeDraftLightRole(layer?.light_role, kind),
    label: cleanText(layer?.name),
  };
}

function inferSyntheticElementKind(layer, mappedType) {
  const text = `${cleanText(layer?.name)} ${cleanText(layer?.description)}`
    .toLowerCase()
    .replace(/[_-]+/g, " ");

  if (/ripple|ring|eddy|circle/i.test(text)) return "ripple_arc";
  if (/wake|trail|swoop|disturbance/i.test(text)) return "wake_swoop";
  if (/reflection|highlight column|light column|glow/i.test(text)) return "reflection_column";
  if (/glow|bloom|halo/i.test(text)) return "glow_ellipse";
  if (/kayak|canoe|boat|hull|vessel/i.test(text)) return "hull_facet";
  if (/paddle|oar|blade/i.test(text)) return "paddle_blade";
  if (/figure|kayaker|paddler|person|head|body/i.test(text)) return "figure_core";
  if (/anchor|mark|bird|fixture|accent/i.test(text)) return "anchor_mark";

  if (mappedType === "wash") return "wash_band";
  if (mappedType === "volume") return "cloud_mass";
  if (mappedType === "geometry") return "architectural_volume";
  if (mappedType === "detail") return "line";
  return "path";
}

function normalizeDraftElementKind(value, ontologyType) {
  const normalized = cleanText(value).toLowerCase().replace(/[_-]+/g, " ");
  switch (normalized) {
    case "gradient":
    case "gradient box":
    case "wash band":
      return "gradient";
    case "reflection column":
      return "reflection_column";
    case "ripple arc":
    case "ripple ring":
      return "ripple_arc";
    case "wake swoop":
    case "wake arc":
      return "wake_swoop";
    case "glow ellipse":
      return "glow_ellipse";
    case "hull facet":
      return "hull_facet";
    case "figure core":
      return "figure_core";
    case "paddle blade":
      return "paddle_blade";
    case "anchor mark":
      return "anchor_mark";
    case "volume core":
    case "volume wisp":
    case "cloud mass":
      return "path";
    case "lit face":
      return "lit_face";
    case "shadow face":
      return "shadow_face";
    case "silhouette edge":
    case "horizon silhouette":
    case "horizon line":
      return "horizon_line";
    case "window":
      return "window_group";
    case "texture":
    case "texture stroke":
      return "texture_stroke";
    case "detail":
      return draftOntologyToLayerType(ontologyType) === "detail" ? "line" : "path";
    case "circle":
    case "ellipse":
    case "line":
    case "polygon":
    case "text":
    case "path":
      return normalized;
    default:
      if (draftOntologyToLayerType(ontologyType) === "detail") {
        return "line";
      }
      if (draftOntologyToLayerType(ontologyType) === "wash") {
        return "gradient";
      }
      return "path";
  }
}

function normalizeDraftLightRole(value, kind) {
  const normalized = cleanText(value).toLowerCase();
  if (normalized === "lit" || normalized === "shadow" || normalized === "base") {
    return normalized;
  }
  if (kind === "shadow_face") {
    return "shadow";
  }
  if (kind === "lit_face") {
    return "lit";
  }
  return "base";
}

function normalizePercentBoundsObject(bounds) {
  if (!bounds || typeof bounds !== "object") {
    return null;
  }

  const x = firstFiniteNumber(bounds?.x);
  const y = firstFiniteNumber(bounds?.y);
  const width = firstFiniteNumber(bounds?.w, bounds?.width);
  const height = firstFiniteNumber(bounds?.h, bounds?.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  return {
    x: clampNumber(x, 0, 100),
    y: clampNumber(y, 0, 100),
    w: clampNumber(width, 0, 100),
    h: clampNumber(height, 0, 100),
  };
}

function normalizePercentPointsArray(points) {
  if (!Array.isArray(points)) {
    return [];
  }

  return points
    .map((point) => {
      const x = firstFiniteNumber(point?.x);
      const y = firstFiniteNumber(point?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return null;
      }
      return {
        x: clampNumber(x, 0, 100),
        y: clampNumber(y, 0, 100),
      };
    })
    .filter(Boolean);
}

function normalizeFocalDetails(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .slice(0, 16)
    .map((item, index) => {
      const x = firstFiniteNumber(item?.x, item?.position?.x);
      const y = firstFiniteNumber(item?.y, item?.position?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return null;
      }
      return {
        name: cleanText(item?.name) || `detail-${index + 1}`,
        kind: cleanText(item?.type) || cleanText(item?.kind) || cleanText(item?.details),
        x: clampNumber(x, 0, 100),
        y: clampNumber(y, 0, 100),
        note: cleanText(item?.details),
      };
    })
    .filter(Boolean);
}

function assertDraftPayloadQuality(payload, reference) {
  const layerCount = Number(payload?.__meta?.layerCount) || 0;
  const elementCount = Number(payload?.__meta?.elementCount) || 0;
  if (layerCount < 2 || elementCount < 4) {
    throw createHttpError("Draftsman returned under-detailed structural JSON.", 502);
  }

  if (expectsHighConfidenceReflection(reference)) {
    const layers = Array.isArray(payload?.layers) ? payload.layers : [];
    const reflectionPresent =
      Boolean(payload?.has_reflection) ||
      Number.isFinite(Number(payload?.reflection_axis_y_percent)) ||
      layers.some((layer) =>
        /reflect|reflection|mirror|puddle/i.test(
          `${cleanText(layer?.name)} ${cleanText(layer?.description)} ${cleanText(
            layer?.type || layer?.ontology_type
          )}`
        )
      );
    if (!reflectionPresent) {
      throw createHttpError("Draftsman missed a high-confidence reflection cue.", 502);
    }
  }

  const requiredDetailFloor = getExpectedDetailFloor(reference);
  if (requiredDetailFloor > 0 && extractDraftDetails(payload).length < requiredDetailFloor) {
    throw createHttpError("Draftsman omitted too many visible focal details.", 502);
  }

  if (expectsWaterMotionScene(reference) && !hasWaterMotionStructure(payload?.layers)) {
    throw createHttpError("Draftsman missed the water-motion structure in the scene.", 502);
  }
}

function canonicalizePainterPayload(payload, draftPayload, reference) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload?.layers)) {
    return null;
  }

  const palette = normalizePalette(payload?.palette || draftPayload?.palette, DEFAULT_PALETTE);
  const derivedCanvas =
    parseViewBoxCanvas(payload?.viewBox) || {
      width:
        clampNumber(Number(payload?.canvas?.width) || Number(reference?.width) || 0, 320, 2400) ||
        900,
      height:
        clampNumber(Number(payload?.canvas?.height) || Number(reference?.height) || 0, 320, 2400) ||
        1200,
    };
  const defsSegments = [];

  const layers = payload.layers
    .slice(0, 12)
    .map((layer, index) => {
      const nativeMarkup =
        sanitizeSvgFragment(layer?.markup) || sanitizeSvgFragment(layer?.svg);
      const elementResult = nativeMarkup
        ? {
            markup: nativeMarkup,
            defs: "",
            elementCount: countSvgRenderableNodes(nativeMarkup),
            color: extractFirstHex(nativeMarkup),
          }
        : convertPainterElementsToMarkup(layer?.elements);
      if (elementResult.defs) {
        defsSegments.push(elementResult.defs);
      }
      if (!elementResult.markup) {
        return null;
      }

      const inferredType = inferPainterLayerType(
        layer?.type || layer?.name || layer?.id,
        draftPayload?.layers?.[index]?.ontology_type
      );
      return {
        id: Number(layer?.id) || draftPayload?.layers?.[index]?.id || index + 1,
        order:
          Number(layer?.order) ||
          Number(layer?.z_index) ||
          Number(layer?.zIndex) ||
          draftPayload?.layers?.[index]?.order ||
          index + 1,
        name:
          cleanText(layer?.name) ||
          draftPayload?.layers?.[index]?.name ||
          `Layer ${index + 1}`,
        type: inferredType,
        paintStep:
          cleanText(layer?.paintStep) ||
          cleanText(layer?.paintingTip) ||
          cleanText(layer?.description) ||
          buildDraftPaintStep(draftPayload?.layers?.[index], inferredType, index),
        description:
          cleanText(layer?.description) ||
          cleanText(layer?.paintingTip) ||
          buildDraftDescription(draftPayload?.layers?.[index], inferredType),
        color:
          normalizeHex(layer?.color) ||
          elementResult.color ||
          resolveDraftLayerColor(draftPayload?.layers?.[index], palette, index),
        opacity: clampNumber(
          Number(layer?.opacity) || defaultOpacityForType(inferredType),
          0.05,
          1
        ),
        blend:
          cleanBlend(layer?.blend) || defaultBlendForType(inferredType),
        visible:
          typeof layer?.visible === "boolean" ? layer.visible : true,
        markup: elementResult.markup,
        __stats: {
          elementCount: elementResult.elementCount,
        },
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.order - right.order);

  if (!layers.length) {
    return null;
  }

  const analysis = payload?.analysis && typeof payload.analysis === "object"
    ? payload.analysis
    : null;
  const painterPayload = {
    title: cleanText(payload?.title) || formatTitleFromFilename(reference?.filename || "Study"),
      summary:
      cleanText(payload?.summary) ||
      "Paintscape translated the structural inventory into layered SVG study data.",
    canvas: {
      width: derivedCanvas.width,
      height: derivedCanvas.height,
      background:
        normalizeHex(payload?.canvas?.background) ||
        normalizeHex(payload?.background) ||
        normalizeHex(draftPayload?.canvas?.background) ||
        lightenHex(DEFAULT_PALETTE[0].hex, 6),
      defs: sanitizeSvgFragment(
        [payload?.canvas?.defs, defsSegments.join("")].filter(Boolean).join("")
      ),
    },
    palette,
    layers,
    analysis,
  };

  painterPayload.__meta = {
    layerCount: layers.length,
    elementCount: layers.reduce(
      (sum, layer) => sum + (Number(layer?.__stats?.elementCount) || 0),
      0
    ),
  };

  return painterPayload;
}

function parseViewBoxCanvas(viewBox) {
  const text = cleanText(viewBox);
  if (!text) {
    return null;
  }
  const match = text.match(/^(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/);
  if (!match) {
    return null;
  }
  const width = clampNumber(Number(match[3]) || 0, 320, 2400);
  const height = clampNumber(Number(match[4]) || 0, 320, 2400);
  if (!width || !height) {
    return null;
  }
  return { width, height };
}

function convertPainterElementsToMarkup(elements) {
  if (!Array.isArray(elements)) {
    return { markup: "", defs: "", elementCount: 0, color: "" };
  }

  const defs = [];
  const markup = [];
  let elementCount = 0;
  let color = "";

  elements.slice(0, 260).forEach((element) => {
    const rendered = renderSvgElementSpec(element);
    if (!rendered) {
      return;
    }
    if (rendered.defs) {
      defs.push(rendered.defs);
    }
    if (rendered.markup) {
      markup.push(rendered.markup);
      elementCount += 1;
    }
    if (!color && rendered.color) {
      color = rendered.color;
    }
  });

  return {
    defs: defs.join(""),
    markup: markup.join(""),
    elementCount,
    color,
  };
}

function renderSvgElementSpec(element) {
  if (!element || typeof element !== "object") {
    return null;
  }

  const type = cleanText(element?.type).toLowerCase();
  if (!type) {
    return null;
  }

  if (type === "defs") {
    const defsContent = sanitizeSvgFragment(cleanText(element?.content) || sanitizeSvgFragment(element?.content));
    return defsContent
      ? {
          defs: defsContent,
          markup: "",
          color: extractFirstHex(defsContent),
        }
      : null;
  }

  const attrs = stringifySvgAttributes(element?.attrs);
  const attrsPrefix = attrs ? ` ${attrs}` : "";
  const textContent = escapeXml(
    cleanText(element?.text) || cleanText(element?.value) || cleanText(element?.content)
  );
  const fragmentContent =
    type === "text" ? textContent : sanitizeSvgFragment(cleanText(element?.content) || sanitizeSvgFragment(element?.content));
  const tagName = ["rect", "path", "circle", "ellipse", "line", "polygon", "polyline", "text", "g", "use"].includes(type)
    ? type
    : null;
  if (!tagName) {
    return null;
  }

  if (tagName === "g" || tagName === "text") {
    const content = fragmentContent || "";
    return {
      defs: "",
      markup: `<${tagName}${attrsPrefix}>${content}</${tagName}>`,
      color: extractFirstHex(attrs) || extractFirstHex(content),
    };
  }

  return {
    defs: "",
    markup: `<${tagName}${attrsPrefix} />`,
    color: extractFirstHex(attrs),
  };
}

function stringifySvgAttributes(attrs) {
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
      const name = svgAttributeName(key);
      if (!name) {
        return "";
      }
      return `${name}="${escapeSvgAttribute(String(value))}"`;
    })
    .filter(Boolean)
    .join(" ");
}

function svgAttributeName(name) {
  const normalized = cleanText(name);
  if (!normalized) {
    return "";
  }
  if (normalized === "viewBox") {
    return "viewBox";
  }
  return normalized.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function escapeSvgAttribute(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function inferPainterLayerType(value, fallbackOntology) {
  const normalized = cleanText(value).toLowerCase().replace(/[_-]+/g, " ");
  if (/base|wash|atmosphere/.test(normalized)) {
    return "wash";
  }
  if (/volume|cloud|soft|reflection/.test(normalized)) {
    return "volume";
  }
  if (/geometry|building|shape|horizon/.test(normalized)) {
    return "geometry";
  }
  if (/detail|accent|pole|bird|texture/.test(normalized)) {
    return /texture/.test(normalized) ? "texture" : "detail";
  }
  return draftOntologyToLayerType(fallbackOntology);
}

function countSvgRenderableNodes(markup) {
  if (!cleanText(markup)) {
    return 0;
  }
  const matches = markup.match(/<(path|rect|circle|ellipse|line|polygon|polyline|text|g|use)\b/gi);
  return Array.isArray(matches) ? matches.length : 0;
}

function extractFirstHex(value) {
  const match = String(value || "").match(/#(?:[0-9a-fA-F]{6})/);
  return match ? normalizeHex(match[0]) : "";
}

function assertPainterPayloadQuality(payload, draftPayload, reference) {
  const layerCount = Number(payload?.__meta?.layerCount) || 0;
  const elementCount = Number(payload?.__meta?.elementCount) || 0;
  const draftElementCount = Array.isArray(draftPayload?.layers)
    ? draftPayload.layers.reduce(
        (sum, layer) => sum + (Array.isArray(layer?.elements) ? layer.elements.length : 0),
        0
      )
    : 0;
  let minimumElementFloor = draftElementCount >= 10 ? 6 : 3;

  if (expectsHighConfidenceReflection(reference)) {
    minimumElementFloor = Math.max(minimumElementFloor, 8);
  }

  if (getExpectedDetailFloor(reference) >= 2) {
    minimumElementFloor = Math.max(minimumElementFloor, 7);
  }

  if (layerCount < 2 || elementCount < minimumElementFloor) {
    throw createHttpError("Painter returned under-detailed SVG JSON.", 502);
  }

  if (expectsWaterMotionScene(reference) && !hasWaterMotionStructure(payload?.layers)) {
    throw createHttpError("Painter flattened the water-motion structure too aggressively.", 502);
  }
}

function expectsHighConfidenceReflection(reference) {
  return Boolean(
    reference?.colorAnalysis?.reflectionHint?.detected &&
      Number(reference.colorAnalysis.reflectionHint.confidence) >= 0.78
  );
}

function expectsWaterMotionScene(reference) {
  const colorAnalysis = reference?.colorAnalysis;
  const anchors = Array.isArray(colorAnalysis?.darkAnchors) ? colorAnalysis.darkAnchors : [];
  const centralLowerAnchors = anchors.filter(
    (anchor) => anchor.xPercent >= 32 && anchor.xPercent <= 68 && anchor.yPercent >= 55
  );
  const strongRows = Array.isArray(colorAnalysis?.contrastRows)
    ? colorAnalysis.contrastRows.filter((row) => row.yPercent >= 40 && row.yPercent <= 90)
    : [];
  return centralLowerAnchors.length >= 2 && strongRows.length >= 2;
}

function getExpectedDetailFloor(reference) {
  const anchorCount = Array.isArray(reference?.colorAnalysis?.darkAnchors)
    ? reference.colorAnalysis.darkAnchors.length
    : 0;
  if (anchorCount >= 6) {
    return 3;
  }
  if (anchorCount >= 4) {
    return 2;
  }
  return 0;
}

function hasWaterMotionStructure(layers) {
  if (!Array.isArray(layers) || !layers.length) {
    return false;
  }

  const motionPattern = /ripple|wake|reflection|glow|water/i;
  const subjectPattern = /kayak|canoe|boat|hull|figure|kayaker|paddler|paddle/i;
  let hasMotion = false;
  let hasSubject = false;

  layers.forEach((layer) => {
    const layerText = `${cleanText(layer?.name)} ${cleanText(layer?.description)} ${cleanText(
      layer?.paintStep
    )}`;
    if (motionPattern.test(layerText)) {
      hasMotion = true;
    }
    if (subjectPattern.test(layerText)) {
      hasSubject = true;
    }

    const elements = Array.isArray(layer?.elements) ? layer.elements : [];
    elements.forEach((element) => {
      const elementText = `${cleanText(element?.kind || element?.type)} ${cleanText(
        element?.label
      )}`;
      if (motionPattern.test(elementText)) {
        hasMotion = true;
      }
      if (subjectPattern.test(elementText)) {
        hasSubject = true;
      }
    });
  });

  return hasMotion && hasSubject;
}

function firstFiniteNumber(...values) {
  for (const value of values) {
    if (Number.isFinite(Number(value))) {
      return clampNumber(Number(value), 0, 100);
    }
  }
  return null;
}

function normalizeStudyPayload(
  painterPayload,
  draftPayload,
  reference,
  painterError,
  promptTemplates,
  pipelineInfo = {}
) {
  const canvas = normalizeCanvas(
    painterPayload?.canvas,
    draftPayload?.canvas,
    reference
  );
  const palette = normalizePalette(
    painterPayload?.palette || draftPayload?.palette,
    DEFAULT_PALETTE
  );
  const fallbackLayers = buildFallbackLayers(draftPayload, canvas, palette);
  const fallbackAnalysis = buildFallbackAnalysis(palette, draftPayload, painterError);
  const painterReady = Boolean(painterPayload && typeof painterPayload === "object");

  return {
    title:
      cleanText(painterPayload?.title) ||
      cleanText(draftPayload?.title) ||
      formatTitleFromFilename(reference.filename),
    summary:
      cleanText(painterPayload?.summary) ||
      cleanText(draftPayload?.summary) ||
      (painterReady
        ? "Paintscape translated the uploaded image into a paint-order SVG study."
        : "Paintscape preserved the structural draft and built a schematic SVG study while the final render stayed incomplete."),
    canvas: {
      ...canvas,
      defs:
        sanitizeSvgFragment(painterPayload?.canvas?.defs) ||
        buildDefaultDefs(palette),
    },
    palette,
    layers: normalizeLayers(painterPayload?.layers, fallbackLayers),
    analysis: normalizeAnalysis(
      painterPayload?.analysis || draftPayload?.analysis,
      fallbackAnalysis
    ),
    pipeline: {
      draftsmanReady:
        typeof pipelineInfo?.draftsmanReady === "boolean"
          ? pipelineInfo.draftsmanReady
          : true,
      painterReady:
        typeof pipelineInfo?.painterReady === "boolean"
          ? pipelineInfo.painterReady
          : painterReady,
      painterError: painterError || "",
      mode: cleanText(pipelineInfo?.mode) || cleanText(promptTemplates?.mode) || "two-stage",
      prompt: {
        version: cleanText(promptTemplates?.version) || "unknown",
        label:
          cleanText(promptTemplates?.label) ||
          cleanText(promptTemplates?.version) ||
          "Unknown Prompt",
        family: cleanText(promptTemplates?.family) || "",
        source: cleanText(promptTemplates?.source) || "",
        notes: cleanText(promptTemplates?.notes) || "",
      },
    },
  };
}

function normalizeCanvas(painterCanvas, draftCanvas, reference) {
  const requestedWidth = clampNumber(Number(reference.width) || 0, 320, 2400);
  const requestedHeight = clampNumber(Number(reference.height) || 0, 320, 2400);
  const inferredWidth =
    clampNumber(Number(painterCanvas?.width) || Number(draftCanvas?.width) || 0, 320, 2400) ||
    requestedWidth;
  const inferredHeight =
    clampNumber(Number(painterCanvas?.height) || Number(draftCanvas?.height) || 0, 320, 2400) ||
    requestedHeight;

  const width = inferredWidth || 900;
  const height = inferredHeight || 1200;

  return {
    width,
    height,
    background:
      normalizeHex(painterCanvas?.background) ||
      normalizeHex(draftCanvas?.background) ||
      lightenHex(DEFAULT_PALETTE[0].hex, 6),
  };
}

function normalizePalette(palette, fallbackPalette) {
  if (!Array.isArray(palette) || !palette.length) {
    return fallbackPalette.slice();
  }

  return palette.slice(0, 8).map((swatch, index) => ({
    hex: normalizeHex(swatch?.hex) || fallbackPalette[index % fallbackPalette.length].hex,
    name:
      cleanText(swatch?.name) || fallbackPalette[index % fallbackPalette.length].name,
    usage:
      cleanText(swatch?.usage) || fallbackPalette[index % fallbackPalette.length].usage,
  }));
}

function normalizeLayers(layers, fallbackLayers) {
  if (!Array.isArray(layers) || !layers.length) {
    return fallbackLayers;
  }

  const normalized = layers
    .slice(0, 12)
    .map((layer, index) => ({
      id: Number(layer?.id) || fallbackLayers[index]?.id || index + 1,
      order:
        Number(layer?.order) ||
        fallbackLayers[index]?.order ||
        Number(layer?.id) ||
        index + 1,
      name: cleanText(layer?.name) || fallbackLayers[index]?.name || `Layer ${index + 1}`,
      type: cleanText(layer?.type) || fallbackLayers[index]?.type || "wash",
      paintStep:
        cleanText(layer?.paintStep) ||
        cleanText(layer?.paint_step) ||
        fallbackLayers[index]?.paintStep ||
        "Paint this layer in sequence.",
      description:
        cleanText(layer?.description) ||
        fallbackLayers[index]?.description ||
        "The study engine returned no description for this layer.",
      color:
        normalizeHex(layer?.color) || fallbackLayers[index]?.color || DEFAULT_PALETTE[0].hex,
      opacity: clampNumber(
        Number(layer?.opacity) || fallbackLayers[index]?.opacity || 0.8,
        0.05,
        1
      ),
      blend:
        cleanBlend(layer?.blend) || fallbackLayers[index]?.blend || "multiply",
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

  return normalized
    .sort((left, right) => left.order - right.order)
    .map((layer, index) => ({
      ...layer,
      order: index + 1,
    }));
}

function normalizeAnalysis(analysis, fallback) {
  return {
    intro: cleanText(analysis?.intro) || fallback.intro,
    sections:
      Array.isArray(analysis?.sections) && analysis.sections.length
        ? analysis.sections.slice(0, 5).map((section, index) => ({
            title:
              cleanText(section?.title) ||
              fallback.sections[index]?.title ||
              `Section ${index + 1}`,
            body:
              cleanText(section?.body) ||
              fallback.sections[index]?.body ||
              "The study engine returned no body copy for this section.",
            note:
              cleanText(section?.note) ||
              fallback.sections[index]?.note ||
              "",
          }))
        : fallback.sections,
  };
}

function buildFallbackLayers(draftPayload, canvas, palette) {
  const layers = Array.isArray(draftPayload?.layers) ? draftPayload.layers : [];
  if (!layers.length) {
    return buildGenericLayers(canvas, palette);
  }

  const fallback = layers
    .slice(0, 10)
    .map((layer, index) => {
      const mappedType = draftOntologyToLayerType(layer?.type || layer?.ontology_type);
      const color = resolveDraftLayerColor(layer, palette, index);
      return {
        id: Number(layer?.id) || index + 1,
        order:
          Number(layer?.order) ||
          Number(layer?.z_index) ||
          Number(layer?.id) ||
          index + 1,
        name: cleanText(layer?.name) || `Layer ${index + 1}`,
        type: mappedType,
        paintStep:
          cleanText(layer?.paint_step) ||
          cleanText(layer?.paintStep) ||
          buildDraftPaintStep(layer, mappedType, index),
        description:
          cleanText(layer?.description) ||
          buildDraftDescription(layer, mappedType),
        color,
        opacity: clampNumber(
          Number(layer?.opacity) || Number(layer?.opacity_hint) || defaultOpacityForType(mappedType),
          0.05,
          1
        ),
        blend: cleanBlend(layer?.blend) || cleanBlend(layer?.blend_hint) || defaultBlendForType(mappedType),
        visible: true,
        markup: renderLayerMarkupFromDraft(layer, canvas, color, mappedType),
      };
    })
    .filter((layer) => layer.markup);
  if (!fallback.length) {
    return buildGenericLayers(canvas, palette);
  }

  const accentMarkup = buildScaleAnchorMarkup(
    extractDraftDetails(draftPayload),
    canvas,
    palette[4]?.hex || DEFAULT_PALETTE[4].hex
  );
  if (accentMarkup) {
    const targetLayer =
      [...fallback]
        .reverse()
        .find(
          (layer) =>
            /detail|accent|anchor|bird|pole/i.test(
              `${layer.type} ${layer.name} ${layer.paintStep}`
            )
        ) || fallback[fallback.length - 1];
    targetLayer.markup = `${targetLayer.markup}${accentMarkup}`;
  }

  return fallback.sort((left, right) => left.order - right.order);
}

function buildGenericLayers(canvas, palette) {
  const width = canvas.width;
  const height = canvas.height;
  return [
    {
      id: 1,
      order: 1,
      name: "Paper Reservation",
      type: "base",
      paintStep: "Reserve the paper and establish the frame before washes begin.",
      description: "A clean paper tone keeps later translucent layers luminous.",
      color: lightenHex(palette[0]?.hex || DEFAULT_PALETTE[0].hex, 8),
      opacity: 1,
      blend: "normal",
      visible: true,
      markup: `<rect x="0" y="0" width="${width}" height="${height}" fill="${lightenHex(
        palette[0]?.hex || DEFAULT_PALETTE[0].hex,
        8
      )}" />`,
    },
    {
      id: 2,
      order: 2,
      name: "Primary Wash",
      type: "wash",
      paintStep: "Lay in the broad atmosphere with one connected wash.",
      description: "This fallback wash stands in for the first broad color statement.",
      color: palette[1]?.hex || DEFAULT_PALETTE[1].hex,
      opacity: 0.72,
      blend: "multiply",
      visible: true,
      markup: `<path d="M0 ${height * 0.15} C ${width * 0.3} ${height * 0.02}, ${width * 0.7} ${height * 0.32}, ${width} ${height * 0.18} L ${width} ${height * 0.78} C ${width * 0.74} ${height * 0.92}, ${width * 0.28} ${height * 0.62}, 0 ${height * 0.86} Z" fill="${palette[1]?.hex || DEFAULT_PALETTE[1].hex}" opacity="0.82" />`,
    },
    {
      id: 3,
      order: 3,
      name: "Structural Forms",
      type: "shape",
      paintStep: "Block the largest silhouettes while the first wash is dry.",
      description: "Placeholder silhouettes preserve massing and big value separations.",
      color: palette[3]?.hex || DEFAULT_PALETTE[3].hex,
      opacity: 0.78,
      blend: "multiply",
      visible: true,
      markup: `<path d="M${width * 0.12} ${height * 0.62} L${width * 0.24} ${height * 0.53} L${width * 0.38} ${height * 0.58} L${width * 0.52} ${height * 0.46} L${width * 0.68} ${height * 0.54} L${width * 0.82} ${height * 0.48} L${width * 0.84} ${height * 0.82} L${width * 0.18} ${height * 0.86} Z" fill="${palette[3]?.hex || DEFAULT_PALETTE[3].hex}" opacity="0.88" />`,
    },
    {
      id: 4,
      order: 4,
      name: "Dry Brush Texture",
      type: "texture",
      paintStep: "Drag a nearly dry brush to describe the top texture.",
      description: "Broken strokes give the page some tooth even in fallback mode.",
      color: palette[4]?.hex || DEFAULT_PALETTE[4].hex,
      opacity: 0.4,
      blend: "multiply",
      visible: true,
      markup: `<path d="M${width * 0.02} ${height * 0.12} C ${width * 0.26} ${height * 0.04}, ${width * 0.62} ${height * 0.16}, ${width * 0.96} ${height * 0.1}" fill="none" stroke="${palette[4]?.hex || DEFAULT_PALETTE[4].hex}" stroke-width="${Math.max(10, width * 0.03)}" stroke-dasharray="22 18 34 14" stroke-linecap="round" opacity="0.38" />`,
    },
    {
      id: 5,
      order: 5,
      name: "Final Accents",
      type: "detail",
      paintStep: "Place the crispest accents at the end.",
      description: "Reserve the darkest marks for the final calligraphic pass.",
      color: palette[4]?.hex || DEFAULT_PALETTE[4].hex,
      opacity: 0.82,
      blend: "normal",
      visible: true,
      markup: `<line x1="${width * 0.22}" y1="${height * 0.18}" x2="${width * 0.22}" y2="${height * 0.86}" stroke="${palette[4]?.hex || DEFAULT_PALETTE[4].hex}" stroke-width="${Math.max(2, width * 0.004)}" /><path d="M${width * 0.62} ${height * 0.38} q 8 -7 16 0 q -8 -3 -16 0 Z" fill="${palette[4]?.hex || DEFAULT_PALETTE[4].hex}" />`,
    },
  ];
}

function renderLayerMarkupFromDraft(layer, canvas, fallbackColor) {
  const layerType = arguments[3] || draftOntologyToLayerType(layer?.type || layer?.ontology_type);
  const elements = Array.isArray(layer?.elements) ? layer.elements : [];
  if (!elements.length) {
    const bounds = percentBoundsToPixels(layer?.bounds, canvas);
    if (!bounds) {
      return "";
    }
    const syntheticKind = inferSyntheticElementKind(layer, layerType);
    if (layerType === "volume") {
      if (syntheticKind === "reflection_column") {
        return buildReflectionColumn(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7, 0);
      }
      if (syntheticKind === "ripple_arc") {
        return buildRippleArc(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7, 0);
      }
      if (syntheticKind === "wake_swoop") {
        return buildWakeSwoop(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7, 0);
      }
      return buildOrganicCloud(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7, "", 0);
    }
    if (layerType === "wash") {
      return buildFluidBand(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7, 0);
    }
    if (layerType === "geometry") {
      if (syntheticKind === "hull_facet") {
        return buildHullFacet(bounds, fallbackColor, lightenHex(fallbackColor, -14), Number(layer?.opacity_hint) || 0.82, 0);
      }
      if (syntheticKind === "figure_core") {
        return buildFigureCore(bounds, fallbackColor, lightenHex(fallbackColor, 10), Number(layer?.opacity_hint) || 0.82);
      }
      if (syntheticKind === "paddle_blade") {
        return buildPaddleBlade(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.82);
      }
      return buildArchitecturalVolume(
        bounds,
        fallbackColor,
        lightenHex(fallbackColor, -14),
        Number(layer?.opacity_hint) || 0.82,
        0
      );
    }
    if (layerType === "detail") {
      return `<line x1="${bounds.x + bounds.width / 2}" y1="${bounds.y}" x2="${bounds.x + bounds.width / 2}" y2="${bounds.y + bounds.height}" stroke="${fallbackColor}" stroke-width="${Math.max(1.4, canvas.width * 0.0022)}" opacity="0.9" />`;
    }
    return buildOrganicRect(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7);
  }

  return elements
    .map((element, index) => renderDraftElement(element, layer, canvas, fallbackColor, index))
    .filter(Boolean)
    .join("");
}

function renderDraftElement(element, layer, canvas, fallbackColor, index) {
  const kind = cleanText(element?.kind || element?.type).toLowerCase();
  const layerType = draftOntologyToLayerType(layer?.type || layer?.ontology_type);
  const lightRole = cleanText(element?.light_role).toLowerCase();
  const bounds = percentBoundsToPixels(element?.bounds, canvas);
  const points = percentPointsToPixels(element?.points, canvas);
  const fill =
    normalizeHex(element?.fill) ||
    normalizeHex(element?.color_hex) ||
    normalizeHex(element?.colors?.[0]) ||
    fallbackColor;
  const secondaryColor = normalizeHex(element?.colors?.[1]) || lightenHex(fill, -14);
  const stroke = normalizeHex(element?.stroke) || fill;
  const opacity = clampNumber(Number(element?.opacity) || 0.75, 0.05, 1);
  const blur = clampNumber(Number(element?.blur) || 0, 0, 48);
  const strokeWidth = clampNumber(Number(element?.stroke_width) || Math.max(2, canvas.width * 0.003), 1, 80);
  const label = escapeXml(cleanText(element?.text) || cleanText(element?.label));
  const blurAttr = blur ? ` filter="url(#paintscape-soft-blur)"` : "";
  const resolvedKind = resolveDraftElementKind(kind, layerType, lightRole);

  if (resolvedKind === "line" || resolvedKind === "horizon_line") {
    const start = points[0] || (bounds ? { x: bounds.x, y: bounds.y + bounds.height / 2 } : null);
    const end =
      points[1] ||
      (bounds ? { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 } : null);
    if (!start || !end) {
      return "";
    }
    return `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${stroke}" stroke-width="${strokeWidth}" opacity="${opacity}" stroke-linecap="round"${blurAttr} />`;
  }

  if (resolvedKind === "text") {
    if (!bounds && !points[0]) {
      return "";
    }
    const origin = points[0] || { x: bounds.x, y: bounds.y + bounds.height };
    return `<text x="${origin.x}" y="${origin.y}" fill="${fill}" opacity="${opacity}" font-size="${Math.max(
      12,
      bounds ? bounds.height * 0.6 : canvas.width * 0.018
    )}" font-family="Arial, sans-serif">${label}</text>`;
  }

  if (resolvedKind === "ellipse" || resolvedKind === "circle") {
    if (!bounds) {
      return "";
    }
    return `<ellipse cx="${bounds.x + bounds.width / 2}" cy="${bounds.y + bounds.height / 2}" rx="${Math.max(
      4,
      bounds.width / 2
    )}" ry="${Math.max(4, bounds.height / 2)}" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
  }

  if (resolvedKind === "texture_stroke") {
    const path = points.length
      ? buildStrokePath(points)
      : bounds
        ? `M${bounds.x} ${bounds.y + bounds.height * 0.45} C ${bounds.x + bounds.width * 0.32} ${bounds.y - bounds.height * 0.1}, ${bounds.x + bounds.width * 0.7} ${bounds.y + bounds.height * 0.9}, ${bounds.x + bounds.width} ${bounds.y + bounds.height * 0.4}`
        : "";
    if (!path) {
      return "";
    }
    return `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-dasharray="14 12 28 12" stroke-linecap="round" opacity="${opacity}"${blurAttr} />`;
  }

  if (resolvedKind === "reflection_column") {
    if (!bounds) {
      return "";
    }
    return buildReflectionColumn(bounds, fill, opacity, index);
  }

  if (resolvedKind === "ripple_arc") {
    if (!bounds) {
      return "";
    }
    return buildRippleArc(bounds, stroke, opacity, index);
  }

  if (resolvedKind === "wake_swoop") {
    if (!bounds) {
      return "";
    }
    return buildWakeSwoop(bounds, stroke, opacity, index);
  }

  if (resolvedKind === "glow_ellipse") {
    if (!bounds) {
      return "";
    }
    return buildGlowEllipse(bounds, fill, opacity);
  }

  if (resolvedKind === "architectural_volume" || resolvedKind === "building_volume" || resolvedKind === "lit_face") {
    if (!bounds) {
      return "";
    }
    return buildArchitecturalVolume(bounds, fill, secondaryColor, opacity, index);
  }

  if (resolvedKind === "hull_facet") {
    if (!bounds) {
      return "";
    }
    return buildHullFacet(bounds, fill, secondaryColor, opacity, index);
  }

  if (resolvedKind === "figure_core") {
    if (!bounds) {
      return "";
    }
    return buildFigureCore(bounds, fill, secondaryColor, opacity);
  }

  if (resolvedKind === "paddle_blade") {
    if (!bounds) {
      return "";
    }
    return buildPaddleBlade(bounds, stroke, opacity);
  }

  if (resolvedKind === "anchor_mark") {
    if (!bounds) {
      return "";
    }
    return buildAnchorMark(bounds, fill, opacity);
  }

  if (resolvedKind === "window_group") {
    if (!bounds) {
      return "";
    }
    return buildWindowGroup(bounds, stroke, opacity, index);
  }

  if (resolvedKind === "shadow_face") {
    if (points.length >= 3) {
      return `<path d="${buildClosedPath(points)}" fill="${secondaryColor}" opacity="${clampNumber(
        opacity * 0.72,
        0.05,
        1
      )}"${blurAttr} />`;
    }
    if (!bounds) {
      return "";
    }
    return `<path d="${buildClosedShadowFace(bounds, index)}" fill="${secondaryColor}" opacity="${clampNumber(
      opacity * 0.72,
      0.05,
      1
    )}"${blurAttr} />`;
  }

  if (resolvedKind === "cloud_mass" || resolvedKind === "wash_band" || resolvedKind === "gradient_box") {
    if (!bounds) {
      return "";
    }
    if (layerType === "wash" || resolvedKind === "gradient_box" || resolvedKind === "wash_band") {
      return buildFluidBand(
        bounds,
        fill,
        clampNumber(opacity * 0.86, 0.05, 1),
        index,
        blurAttr
      );
    }
    return buildOrganicCloud(bounds, fill, opacity, blurAttr, index);
  }

  if (resolvedKind === "polygon" && points.length >= 3) {
    return `<polygon points="${points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
  }

  if (points.length >= 3) {
    return `<path d="${buildClosedPath(points)}" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
  }

  if (!bounds) {
    return "";
  }

  return layerType === "wash"
    ? buildFluidBand(bounds, fill, opacity, index)
    : buildOrganicRect(bounds, fill, opacity, index);
}

function draftOntologyToLayerType(value) {
  const normalized = cleanText(value).toLowerCase().replace(/[_-]+/g, " ");
  if (normalized === "base wash" || normalized === "base") return "wash";
  if (normalized === "soft volume" || normalized === "volume") return "volume";
  if (normalized === "hard geometry" || normalized === "geometry" || normalized === "shape") return "geometry";
  if (normalized === "micro detail" || normalized === "focal detail" || normalized === "detail") return "detail";
  if (normalized === "fluid") return "volume";
  if (normalized === "rigid") return "geometry";
  return normalized || "wash";
}

function draftLayerTypeToMaterialClass(value) {
  switch (cleanText(value).toLowerCase()) {
    case "wash":
    case "volume":
      return "fluid";
    case "geometry":
    case "detail":
      return "rigid";
    default:
      return "";
  }
}

function resolveDraftLayerColor(layer, palette, index) {
  const elementColors = Array.isArray(layer?.elements)
    ? layer.elements
        .map((element) => normalizeHex(element?.color_hex) || normalizeHex(element?.fill))
        .filter(Boolean)
    : [];

  return (
    normalizeHex(layer?.color) ||
    elementColors[0] ||
    palette[index % palette.length]?.hex ||
    DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].hex
  );
}

function buildDraftPaintStep(layer, mappedType, index) {
  const name = cleanText(layer?.name) || `layer ${index + 1}`;
  const materialClass = cleanText(layer?.material_class).toLowerCase();
  if (materialClass === "fluid" && mappedType === "wash") {
    return `Sweep ${name.toLowerCase()} in as the broad atmospheric field.`;
  }
  if (materialClass === "fluid" && mappedType === "volume") {
    return `Build ${name.toLowerCase()} with layered translucent curves and ripple bands.`;
  }
  if (materialClass === "rigid" && mappedType === "geometry") {
    return `Construct ${name.toLowerCase()} with crisp faceted shapes after the fluid masses are established.`;
  }
  if (materialClass === "rigid" && mappedType === "detail") {
    return `Place ${name.toLowerCase()} as a final sharp accent.`;
  }
  switch (mappedType) {
    case "wash":
      return `Lay in ${name.toLowerCase()} as a broad connected wash.`;
    case "volume":
      return `Build ${name.toLowerCase()} as a soft wet-into-wet volume.`;
    case "geometry":
      return `Paint ${name.toLowerCase()} once the surrounding washes are dry.`;
    case "detail":
      return `Place ${name.toLowerCase()} as one of the smallest accent passes.`;
    default:
      return `Pass ${index + 1}`;
  }
}

function buildDraftDescription(layer, mappedType) {
  const ontology = cleanText(layer?.ontology_type);
  const materialClass = cleanText(layer?.material_class);
  if (materialClass) {
    return `Derived from the Draftsman ${materialClass.toLowerCase()} mass and translated into ${mappedType} SVG structure.`;
  }
  if (ontology) {
    return `Derived from the Draftsman ${ontology.toLowerCase()} layer and translated into paint-order SVG markup.`;
  }
  return `Derived from the structural draft while preserving ${mappedType} separation.`;
}

function resolveDraftElementKind(kind, layerType, lightRole) {
  if (["line", "horizon_line", "text", "ellipse", "circle", "texture_stroke", "architectural_volume", "building_volume", "window_group", "shadow_face", "cloud_mass", "wash_band", "gradient_box", "polygon", "lit_face", "reflection_column", "ripple_arc", "wake_swoop", "glow_ellipse", "hull_facet", "figure_core", "paddle_blade", "anchor_mark"].includes(kind)) {
    return kind;
  }

  if (kind === "gradient") {
    return "wash_band";
  }

  if (kind === "path") {
    if (layerType === "volume") {
      return "cloud_mass";
    }
    if (layerType === "geometry") {
      return lightRole === "shadow" ? "shadow_face" : "architectural_volume";
    }
    if (layerType === "detail") {
      return "line";
    }
    return "polygon";
  }

  return kind;
}

function extractDraftDetails(draftPayload) {
  if (Array.isArray(draftPayload?.details) && draftPayload.details.length) {
    return draftPayload.details;
  }

  const layers = Array.isArray(draftPayload?.layers) ? draftPayload.layers : [];
  return layers
    .filter((layer) => draftOntologyToLayerType(layer?.type || layer?.ontology_type) === "detail")
    .flatMap((layer) =>
      (Array.isArray(layer?.elements) ? layer.elements : []).map((element, index) => {
        const bounds = element?.bounds || {};
        const x = Number(bounds?.x ?? 0) + Number(bounds?.w ?? bounds?.width ?? 0) / 2;
        const y = Number(bounds?.y ?? 0) + Number(bounds?.h ?? bounds?.height ?? 0) / 2;
        return {
          name: cleanText(layer?.name) || `detail-${index + 1}`,
          kind: cleanText(element?.label) || cleanText(element?.kind) || cleanText(layer?.name),
          x,
          y,
          note: "",
        };
      })
    )
    .filter((detail) => Number.isFinite(detail.x) && Number.isFinite(detail.y));
}

function percentBoundsToPixels(bounds, canvas) {
  if (!bounds || typeof bounds !== "object") {
    return null;
  }
  const x = (clampNumber(Number(bounds.x) || 0, 0, 100) / 100) * canvas.width;
  const y = (clampNumber(Number(bounds.y) || 0, 0, 100) / 100) * canvas.height;
  const width =
    (clampNumber(Number(bounds.width ?? bounds.w) || 0, 0, 100) / 100) * canvas.width;
  const height =
    (clampNumber(Number(bounds.height ?? bounds.h) || 0, 0, 100) / 100) * canvas.height;
  if (!width || !height) {
    return null;
  }
  return { x, y, width, height };
}

function percentPointsToPixels(points, canvas) {
  if (!Array.isArray(points)) {
    return [];
  }
  return points
    .map((point) => ({
      x: (clampNumber(Number(point?.x) || 0, 0, 100) / 100) * canvas.width,
      y: (clampNumber(Number(point?.y) || 0, 0, 100) / 100) * canvas.height,
    }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
}

function buildOrganicRect(bounds, fill, opacity, seed = 0) {
  const jitter = Math.max(2, Math.min(bounds.width, bounds.height) * 0.04);
  const a = wobble(bounds.x, seed + 1, jitter);
  const b = wobble(bounds.y, seed + 2, jitter);
  const c = wobble(bounds.x + bounds.width, seed + 3, jitter);
  const d = wobble(bounds.y + bounds.height, seed + 4, jitter);
  return `<path d="M${a} ${b} L${c} ${wobble(bounds.y, seed + 5, jitter)} L${wobble(
    bounds.x + bounds.width,
    seed + 6,
    jitter
  )} ${d} L${wobble(bounds.x, seed + 7, jitter)} ${wobble(
    bounds.y + bounds.height,
    seed + 8,
    jitter
  )} Z" fill="${fill}" opacity="${opacity}" />`;
}

function buildFluidBand(bounds, fill, opacity, seed = 0, blurAttr = "") {
  const top = bounds.y;
  const bottom = bounds.y + bounds.height;
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const wave = Math.max(6, bounds.height * 0.18);
  return `<path d="M${left} ${top + wave * 0.45} C ${left + bounds.width * 0.24} ${top - wobble(
    wave * 0.25,
    seed + 1,
    wave * 0.18
  )}, ${left + bounds.width * 0.7} ${top + wobble(wave * 0.35, seed + 2, wave * 0.2)}, ${right} ${top + wave * 0.18} L ${right} ${bottom - wave * 0.28} C ${left + bounds.width * 0.72} ${bottom + wobble(
    wave * 0.24,
    seed + 3,
    wave * 0.18
  )}, ${left + bounds.width * 0.24} ${bottom - wobble(wave * 0.2, seed + 4, wave * 0.16)}, ${left} ${bottom - wave * 0.12} Z" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
}

function buildOrganicCloud(bounds, fill, opacity, blurAttr, seed = 0) {
  const left = bounds.x;
  const top = bounds.y;
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  const midX = bounds.x + bounds.width / 2;
  return `<path d="M${left} ${bottom * 0.98} C ${left + bounds.width * 0.08} ${top + wobble(
    bounds.height * 0.45,
    seed + 1,
    bounds.height * 0.12
  )}, ${midX - bounds.width * 0.18} ${top - wobble(
    bounds.height * 0.18,
    seed + 2,
    bounds.height * 0.08
  )}, ${midX} ${top + bounds.height * 0.24} S ${right - bounds.width * 0.18} ${top + bounds.height * 0.12}, ${right} ${bottom * 0.9} L ${right} ${bottom} L ${left} ${bottom} Z" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
}

function buildReflectionColumn(bounds, fill, opacity, seed = 0) {
  const cx = bounds.x + bounds.width / 2;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height;
  const upperWidth = Math.max(8, bounds.width * 0.28);
  const midWidth = Math.max(14, bounds.width * 0.58);
  const lowerWidth = Math.max(10, bounds.width * 0.34);
  const secondary = lightenHex(fill, 10);
  return [
    `<path d="M${cx - upperWidth * 0.45} ${top} C ${cx - upperWidth * 0.62} ${top + bounds.height * 0.22}, ${cx - midWidth * 0.42} ${top + bounds.height * 0.48}, ${cx - lowerWidth * 0.45} ${bottom} L ${cx + lowerWidth * 0.35} ${bottom} C ${cx + midWidth * 0.34} ${top + bounds.height * 0.52}, ${cx + upperWidth * 0.58} ${top + bounds.height * 0.2}, ${cx + upperWidth * 0.4} ${top} Z" fill="${fill}" opacity="${clampNumber(opacity * 0.72, 0.05, 1)}" filter="url(#paintscape-soft-blur)" />`,
    `<path d="M${cx - upperWidth * 0.18} ${top + bounds.height * 0.05} C ${cx - upperWidth * 0.08} ${top + bounds.height * 0.26}, ${cx - midWidth * 0.12} ${top + bounds.height * 0.58}, ${cx - lowerWidth * 0.1} ${bottom - bounds.height * 0.04} L ${cx + lowerWidth * 0.12} ${bottom - bounds.height * 0.02} C ${cx + midWidth * 0.1} ${top + bounds.height * 0.56}, ${cx + upperWidth * 0.12} ${top + bounds.height * 0.22}, ${cx + upperWidth * 0.2} ${top + bounds.height * 0.05} Z" fill="${secondary}" opacity="${clampNumber(opacity * 0.42, 0.05, 1)}" />`,
    `<path d="M${cx} ${top + bounds.height * 0.1} L${cx + wobble(0, seed + 8, upperWidth * 0.25)} ${top + bounds.height * 0.88}" stroke="${secondary}" stroke-width="${Math.max(2, bounds.width * 0.08)}" stroke-linecap="round" opacity="${clampNumber(opacity * 0.3, 0.05, 1)}" filter="url(#paintscape-soft-blur)" />`,
  ].join("");
}

function buildRippleArc(bounds, stroke, opacity, seed = 0) {
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const rx = Math.max(10, bounds.width / 2);
  const ry = Math.max(4, bounds.height / 2);
  return [
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${stroke}" stroke-width="${Math.max(1.2, bounds.width * 0.035)}" opacity="${clampNumber(opacity * 0.62, 0.05, 1)}" />`,
    `<ellipse cx="${cx + wobble(0, seed + 1, rx * 0.04)}" cy="${cy + wobble(0, seed + 2, ry * 0.08)}" rx="${Math.max(6, rx * 0.72)}" ry="${Math.max(3, ry * 0.72)}" fill="none" stroke="${lightenHex(stroke, 10)}" stroke-width="${Math.max(1, bounds.width * 0.022)}" opacity="${clampNumber(opacity * 0.36, 0.05, 1)}" />`,
  ].join("");
}

function buildWakeSwoop(bounds, stroke, opacity, seed = 0) {
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const cy = bounds.y + bounds.height / 2;
  return [
    `<path d="M${left} ${cy} C ${left + bounds.width * 0.22} ${cy - bounds.height * 0.34}, ${left + bounds.width * 0.56} ${cy + bounds.height * 0.22}, ${right} ${cy - bounds.height * 0.1}" fill="none" stroke="${stroke}" stroke-width="${Math.max(1.4, bounds.height * 0.08)}" stroke-linecap="round" opacity="${clampNumber(opacity * 0.58, 0.05, 1)}" />`,
    `<path d="M${left + wobble(0, seed + 1, bounds.width * 0.04)} ${cy + bounds.height * 0.18} C ${left + bounds.width * 0.3} ${cy - bounds.height * 0.04}, ${left + bounds.width * 0.62} ${cy + bounds.height * 0.34}, ${right} ${cy + bounds.height * 0.06}" fill="none" stroke="${lightenHex(stroke, 12)}" stroke-width="${Math.max(1, bounds.height * 0.05)}" stroke-linecap="round" opacity="${clampNumber(opacity * 0.28, 0.05, 1)}" />`,
  ].join("");
}

function buildGlowEllipse(bounds, fill, opacity) {
  return `<ellipse cx="${bounds.x + bounds.width / 2}" cy="${bounds.y + bounds.height / 2}" rx="${Math.max(6, bounds.width / 2)}" ry="${Math.max(4, bounds.height / 2)}" fill="${lightenHex(fill, 12)}" opacity="${clampNumber(opacity * 0.4, 0.05, 1)}" filter="url(#paintscape-soft-blur)" />`;
}

function buildArchitecturalVolume(bounds, litColor, shadowColor, opacity, seed = 0) {
  const frontWidth = bounds.width * 0.78;
  const shadowInset = Math.max(4, bounds.width * 0.02);
  const litBounds = { ...bounds, width: frontWidth };
  const shadowStart = bounds.x + frontWidth - shadowInset;
  const shadowPath = [
    `M${shadowStart} ${bounds.y + wobble(0, seed + 10, Math.max(1.5, bounds.height * 0.012))}`,
    `L${bounds.x + bounds.width} ${bounds.y + wobble(bounds.height * 0.05, seed + 11, Math.max(2, bounds.height * 0.02))}`,
    `L${bounds.x + bounds.width} ${bounds.y + bounds.height}`,
    `L${shadowStart} ${bounds.y + bounds.height - wobble(bounds.height * 0.04, seed + 12, Math.max(2, bounds.height * 0.02))}`,
    "Z",
  ].join(" ");

  return [
    buildOrganicRect(litBounds, litColor, opacity, seed),
    `<path d="${shadowPath}" fill="${shadowColor}" opacity="${clampNumber(opacity * 0.76, 0.08, 1)}" />`,
  ].join("");
}

function buildHullFacet(bounds, litColor, shadowColor, opacity, seed = 0) {
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height;
  const midX = bounds.x + bounds.width / 2;
  const noseY = top + bounds.height * 0.06;
  const tailY = bottom - bounds.height * 0.04;
  const bodyLeft = left + bounds.width * 0.18;
  const bodyRight = right - bounds.width * 0.18;
  return [
    `<path d="M${midX} ${noseY} L${bodyRight} ${top + bounds.height * 0.28} L${midX + bounds.width * 0.12} ${tailY} L${bodyLeft} ${top + bounds.height * 0.28} Z" fill="${litColor}" opacity="${opacity}" />`,
    `<path d="M${midX} ${noseY} L${midX + bounds.width * 0.12} ${tailY} L${midX} ${bottom - bounds.height * 0.14} L${midX - bounds.width * 0.02} ${top + bounds.height * 0.22} Z" fill="${shadowColor}" opacity="${clampNumber(opacity * 0.72, 0.05, 1)}" />`,
    `<path d="M${midX - bounds.width * 0.04} ${top + bounds.height * 0.34} L${midX + bounds.width * 0.04} ${top + bounds.height * 0.34} L${midX + bounds.width * 0.02} ${bottom - bounds.height * 0.08} L${midX - bounds.width * 0.02} ${bottom - bounds.height * 0.08} Z" fill="${lightenHex(shadowColor, -6)}" opacity="${clampNumber(opacity * 0.45, 0.05, 1)}" />`,
  ].join("");
}

function buildFigureCore(bounds, fill, secondaryColor, opacity) {
  const cx = bounds.x + bounds.width / 2;
  const headR = Math.max(4, bounds.width * 0.16);
  const headCy = bounds.y + headR * 1.4;
  return [
    `<circle cx="${cx}" cy="${headCy}" r="${headR}" fill="${secondaryColor}" opacity="${clampNumber(opacity * 0.92, 0.05, 1)}" />`,
    `<path d="M${cx - bounds.width * 0.22} ${bounds.y + bounds.height * 0.36} L${cx + bounds.width * 0.22} ${bounds.y + bounds.height * 0.36} L${cx + bounds.width * 0.16} ${bounds.y + bounds.height * 0.92} L${cx - bounds.width * 0.16} ${bounds.y + bounds.height * 0.92} Z" fill="${fill}" opacity="${opacity}" />`,
  ].join("");
}

function buildPaddleBlade(bounds, stroke, opacity) {
  const cy = bounds.y + bounds.height / 2;
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const shaftStart = left + bounds.width * 0.22;
  const shaftEnd = right - bounds.width * 0.22;
  return [
    `<line x1="${shaftStart}" y1="${cy}" x2="${shaftEnd}" y2="${cy}" stroke="${stroke}" stroke-width="${Math.max(2, bounds.height * 0.12)}" opacity="${opacity}" stroke-linecap="round" />`,
    `<path d="M${left} ${cy} L${left + bounds.width * 0.18} ${cy - bounds.height * 0.16} L${left + bounds.width * 0.18} ${cy + bounds.height * 0.16} Z" fill="${stroke}" opacity="${clampNumber(opacity * 0.9, 0.05, 1)}" />`,
    `<path d="M${right} ${cy} L${right - bounds.width * 0.18} ${cy - bounds.height * 0.16} L${right - bounds.width * 0.18} ${cy + bounds.height * 0.16} Z" fill="${stroke}" opacity="${clampNumber(opacity * 0.9, 0.05, 1)}" />`,
  ].join("");
}

function buildAnchorMark(bounds, fill, opacity) {
  return `<circle cx="${bounds.x + bounds.width / 2}" cy="${bounds.y + bounds.height / 2}" r="${Math.max(2.2, Math.min(bounds.width, bounds.height) * 0.24)}" fill="${fill}" opacity="${opacity}" />`;
}

function buildWindowGroup(bounds, fill, opacity, seed = 0) {
  const columns = Math.max(2, Math.min(5, Math.round(bounds.width / 48)));
  const rows = Math.max(1, Math.min(4, Math.round(bounds.height / 34)));
  const cellWidth = bounds.width / columns;
  const cellHeight = bounds.height / rows;
  const windows = [];

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const skip = Math.sin((seed + 1) * (row + 2.4) * (col + 1.6)) > 0.58;
      if (skip) {
        continue;
      }

      const jitterX = wobble(0, seed + row * 7 + col * 11, Math.max(1.2, cellWidth * 0.08));
      const jitterY = wobble(0, seed + row * 13 + col * 5, Math.max(1.2, cellHeight * 0.08));
      const width = clampNumber(cellWidth * 0.52 + wobble(0, seed + col * 17, cellWidth * 0.1), 6, cellWidth * 0.74);
      const height = clampNumber(cellHeight * 0.34 + wobble(0, seed + row * 19, cellHeight * 0.08), 5, cellHeight * 0.58);
      const x = bounds.x + col * cellWidth + cellWidth * 0.18 + jitterX;
      const y = bounds.y + row * cellHeight + cellHeight * 0.26 + jitterY;
      windows.push(buildOrganicRect({ x, y, width, height }, fill, clampNumber(opacity * 0.95, 0.1, 1), seed + row * 23 + col * 29));
    }
  }

  return windows.join("");
}

function buildClosedShadowFace(bounds, seed = 0) {
  const startX = bounds.x + bounds.width * 0.72;
  return [
    `M${startX} ${bounds.y + wobble(0, seed + 1, Math.max(2, bounds.height * 0.02))}`,
    `L${bounds.x + bounds.width} ${bounds.y + wobble(bounds.height * 0.06, seed + 2, Math.max(2, bounds.height * 0.03))}`,
    `L${bounds.x + bounds.width} ${bounds.y + bounds.height}`,
    `L${startX} ${bounds.y + bounds.height - wobble(bounds.height * 0.03, seed + 3, Math.max(2, bounds.height * 0.02))}`,
    "Z",
  ].join(" ");
}

function buildScaleAnchorMarkup(details, canvas, color) {
  if (!Array.isArray(details) || !details.length) {
    return "";
  }

  return details
    .slice(0, 8)
    .map((detail, index) => {
      const kind = cleanText(detail?.kind).toLowerCase();
      const x = (clampNumber(Number(detail?.x) || 0, 0, 100) / 100) * canvas.width;
      const y = (clampNumber(Number(detail?.y) || 0, 0, 100) / 100) * canvas.height;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return "";
      }

      if (/bird/.test(kind)) {
        const wing = Math.max(5, canvas.width * 0.008);
        return `<path d="M${x - wing} ${y} q ${wing * 0.45} ${-wing * 0.65} ${wing} 0 q ${wing * 0.45} ${-wing * 0.42} ${wing} 0" fill="none" stroke="${color}" stroke-width="${Math.max(1.1, canvas.width * 0.0016)}" stroke-linecap="round" opacity="0.9" />`;
      }

      if (/pole|lamp|street/.test(kind)) {
        const height = Math.max(18, canvas.height * 0.08);
        return `<line x1="${x}" y1="${y - height / 2}" x2="${x}" y2="${y + height / 2}" stroke="${color}" stroke-width="${Math.max(1.6, canvas.width * 0.0022)}" opacity="0.86" /><path d="M${x - 6} ${y - height / 2} h 12" stroke="${color}" stroke-width="${Math.max(1.4, canvas.width * 0.002)}" opacity="0.86" />`;
      }

      if (/antenna|mast/.test(kind)) {
        const height = Math.max(12, canvas.height * 0.04);
        return `<line x1="${x}" y1="${y - height}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="${Math.max(1, canvas.width * 0.0016)}" opacity="0.82" />`;
      }

      return `<circle cx="${x}" cy="${y}" r="${Math.max(1.8, canvas.width * 0.0026)}" fill="${color}" opacity="${0.72 + (index % 3) * 0.07}" />`;
    })
    .join("");
}

function buildClosedPath(points) {
  if (!points.length) {
    return "";
  }
  const [first, ...rest] = points;
  return `M${first.x} ${first.y} ${rest.map((point) => `L${point.x} ${point.y}`).join(" ")} Z`;
}

function buildStrokePath(points) {
  if (!points.length) {
    return "";
  }
  const [first, ...rest] = points;
  return `M${first.x} ${first.y} ${rest.map((point) => `L${point.x} ${point.y}`).join(" ")}`;
}

function wobble(value, seed, amount) {
  return value + Math.sin(seed * 12.9898) * amount;
}

function buildDefaultDefs(palette) {
  const wash = palette[1]?.hex || DEFAULT_PALETTE[1].hex;
  const warm = palette[2]?.hex || DEFAULT_PALETTE[2].hex;
  return [
    `<linearGradient id="paintscape-wash-gradient" x1="0%" y1="0%" x2="0%" y2="100%">`,
    `<stop offset="0%" stop-color="${lightenHex(wash, 10)}" />`,
    `<stop offset="100%" stop-color="${warm}" />`,
    `</linearGradient>`,
    `<filter id="paintscape-soft-blur" x="-20%" y="-20%" width="140%" height="140%">`,
    `<feGaussianBlur stdDeviation="4" />`,
    `</filter>`,
  ].join("");
}

function buildFallbackAnalysis(palette, draftPayload, painterError) {
  const wash = palette[1] || palette[0];
  const form = palette[3] || palette[2] || palette[0];
  const detail = palette[4] || palette[palette.length - 1];
  const composition = draftPayload?.composition || {};
  const horizonValue =
    composition?.horizon_y_percent ??
    draftPayload?.horizon_y_percent ??
    draftPayload?.reflection_axis_y_percent;
  const reflectionPresent =
    typeof composition?.reflection_present === "boolean"
      ? composition.reflection_present
      : Boolean(draftPayload?.has_reflection);
  const horizon =
    Number.isFinite(Number(horizonValue))
      ? `${Math.round(Number(horizonValue))}%`
      : "the central band";
  const intro = painterError
    ? "Paintscape preserved the Draftsman analysis and translated it into a schematic SVG layer stack because the Painter pass stayed incomplete."
    : "Paintscape mapped the reference into a paint-order SVG study so you can compare the source image and the generated structure side by side.";

  return {
    intro,
    sections: [
      {
        title: "First Wash",
        body: `Begin with ${wash.name.toLowerCase()} across the largest connected passages so the page establishes its broad atmosphere before any hard edges.`,
        note: `The main transition line sits around ${horizon}.`,
      },
      {
        title: "Structural Lock-In",
        body: `Use ${form.name.toLowerCase()} for the biggest shapes once the wash has dried to a clean edge.`,
        note:
          cleanText(composition?.notes) ||
          (reflectionPresent
            ? "The structural draft detected a reflection axis, so mirrored forms should remain softer and slightly compressed than the source forms."
            : ""),
      },
      {
        title: "Final Accents",
        body: `Save ${detail.name.toLowerCase()} for the smallest marks, dry-brush textures, and the darkest value accents.`,
        note: painterError ? `Painter fallback note: ${painterError}` : "",
      },
    ],
  };
}

function defaultOpacityForType(type) {
  switch (cleanText(type).toLowerCase()) {
    case "base":
      return 1;
    case "wash":
      return 0.72;
    case "volume":
      return 0.62;
    case "geometry":
    case "shape":
      return 0.88;
    case "texture":
      return 0.42;
    case "detail":
      return 0.82;
    case "highlight":
      return 0.88;
    default:
      return 0.78;
  }
}

function defaultBlendForType(type) {
  switch (cleanText(type).toLowerCase()) {
    case "base":
    case "highlight":
    case "geometry":
    case "shape":
      return "normal";
    case "volume":
      return "multiply";
    default:
      return "multiply";
  }
}

function sanitizeSvgFragment(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?svg[^>]*>/gi, "")
    .trim();
}

function cleanBlend(value) {
  const candidate = cleanText(value).toLowerCase();
  return ["normal", "multiply", "screen", "overlay", "darken", "lighten"].includes(
    candidate
  )
    ? candidate
    : "";
}

function escapeXml(value) {
  return cleanText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeHex(value) {
  if (typeof value !== "string") return "";
  const match = value.trim().match(/^#?[0-9a-fA-F]{6}$/);
  return match ? `#${match[0].replace("#", "").toUpperCase()}` : "";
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

function hexToRgb(hex) {
  const cleaned = hex.replace("#", "");
  return [
    parseInt(cleaned.slice(0, 2), 16),
    parseInt(cleaned.slice(2, 4), 16),
    parseInt(cleaned.slice(4, 6), 16),
  ];
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b]
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();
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

function clampNumber(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
