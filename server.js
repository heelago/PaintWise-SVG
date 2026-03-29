const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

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

const PUBLIC_PROMPT_TEMPLATES = {
  draftsmanTemplate: [
    "You are the structural analysis stage for Paintscape.",
    "Analyze the uploaded image and return only JSON describing composition, palette, and paint-order layers.",
    "Do not generate SVG, HTML, markdown, or commentary.",
    'Return JSON with keys: title, summary, composition, canvas, palette, layers, details, analysis.',
    "Use percentages for coordinates and bounds.",
    "Group the scene into practical watercolor passes from first wash to final detail.",
    "Reference filename: {{FILENAME}}.",
    "{{REFERENCE_DIMENSIONS}}",
  ].join("\n"),
  painterTemplate: [
    "You are the SVG study generation stage for Paintscape.",
    "Convert the provided structural JSON into layered SVG-study JSON for a browser canvas.",
    "Return JSON only.",
    'Return keys: title, summary, canvas, palette, layers, analysis.',
    "Each layer must contain paintStep, description, color, opacity, blend, visible, and markup.",
    "Each markup value must be a valid SVG fragment without an outer svg element.",
    "Preserve paint order and use soft watercolor behavior where appropriate.",
    "Reference filename: {{FILENAME}}.",
    "Structural JSON follows:",
    "{{STRUCTURAL_JSON}}",
  ].join("\n"),
};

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
          });
        }
        return serveStatic(req, res);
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
  const entry = STATIC_FILES.get(req.url || "/");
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

async function handleDeconstruct(req, res) {
  const credentials = await resolveGeminiCredentials();
  const promptTemplates = await resolvePromptTemplates();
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

  if (!filename || !mimeType || !dataUrl) {
    return sendJson(res, 400, { error: "Expected filename, mimeType, and dataUrl." });
  }

  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    return sendJson(res, 400, { error: "Invalid dataUrl." });
  }

  const reference = { filename, mimeType, width, height };

  try {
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
        promptTemplates
      );
    } catch (error) {
      painterError = cleanText(error?.message) || "Painter stage failed.";
    }

    return sendJson(
      res,
      200,
      normalizeStudyPayload(painterPayload, draftPayload, reference, painterError)
    );
  } catch (error) {
    return sendJson(res, error?.statusCode || 502, {
      error: cleanText(error?.message) || "Gemini failed to deconstruct the image.",
    });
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

async function resolvePromptTemplates() {
  for (const filename of PROMPT_CONFIG_FILENAMES) {
    try {
      const contents = await fs.readFile(filename, "utf8");
      const parsed = JSON.parse(contents);
      if (
        cleanText(parsed?.draftsmanTemplate) &&
        cleanText(parsed?.painterTemplate)
      ) {
        return {
          draftsmanTemplate: parsed.draftsmanTemplate,
          painterTemplate: parsed.painterTemplate,
          source: path.basename(filename),
        };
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

function fillPromptTemplate(template, replacements) {
  return Object.entries(replacements).reduce(
    (output, [token, value]) => output.replaceAll(`{{${token}}}`, String(value ?? "")),
    template
  );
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

  return fillPromptTemplate(templates.draftsmanTemplate, {
    FILENAME: reference.filename,
    REFERENCE_DIMENSIONS: sizeLine,
  });
}

function buildPainterPrompt(reference, draftPayload, templates) {
  return fillPromptTemplate(templates.painterTemplate, {
    FILENAME: reference.filename,
    STRUCTURAL_JSON: JSON.stringify(draftPayload),
  });
}

async function runDraftsmanPass(credentials, reference, parsedImage, templates) {
  const text = await requestGeminiText({
    credentials,
    parts: [
      { text: buildDraftsmanPrompt(reference, templates) },
      {
        inlineData: {
          mimeType: parsedImage.mimeType,
          data: parsedImage.base64,
        },
      },
    ],
    temperature: 0.2,
  });

  const payload = extractJsonPayload(text);
  if (!payload) {
    throw createHttpError("Draftsman returned invalid JSON.", 502);
  }
  return payload;
}

async function runPainterPass(credentials, reference, draftPayload, templates) {
  const text = await requestGeminiText({
    credentials,
    parts: [{ text: buildPainterPrompt(reference, draftPayload, templates) }],
    temperature: 0.45,
  });

  const payload = extractJsonPayload(text);
  if (!payload) {
    throw createHttpError("Painter returned invalid JSON.", 502);
  }
  return payload;
}

async function requestGeminiText({ credentials, parts, temperature }) {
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
        generationConfig: { temperature },
      }),
    }
  );

  const geminiJson = await response.json().catch(() => null);
  if (!response.ok) {
    throw createHttpError(
      geminiJson?.error?.message ||
        "Gemini request failed before a structured response was returned.",
      response.status
    );
  }

  const text = extractResponseText(geminiJson);
  if (!text) {
    throw createHttpError("Gemini returned an empty response.", 502);
  }

  return text;
}

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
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
  const candidates = [text, stripCodeFence(text), sliceJsonObject(text)];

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

function stripCodeFence(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  return fenced ? fenced[1].trim() : "";
}

function sliceJsonObject(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return "";
  }
  return text.slice(start, end + 1).trim();
}

function normalizeStudyPayload(painterPayload, draftPayload, reference, painterError) {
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
        ? "Gemini translated the uploaded image into a paint-order SVG study."
        : "Gemini mapped the structure successfully and Paintscape translated that draft into a schematic SVG study."),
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
      draftsmanReady: true,
      painterReady,
      painterError: painterError || "",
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
        "Gemini returned no description for this layer.",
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

  return normalized.sort((left, right) => left.order - right.order);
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
              "Gemini returned no body copy for this section.",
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
      const color =
        normalizeHex(layer?.color) ||
        palette[index % palette.length]?.hex ||
        DEFAULT_PALETTE[index % DEFAULT_PALETTE.length].hex;
      return {
        id: Number(layer?.id) || index + 1,
        order:
          Number(layer?.order) ||
          Number(layer?.z_index) ||
          Number(layer?.id) ||
          index + 1,
        name: cleanText(layer?.name) || `Layer ${index + 1}`,
        type: cleanText(layer?.type) || "wash",
        paintStep:
          cleanText(layer?.paint_step) ||
          cleanText(layer?.paintStep) ||
          `Pass ${index + 1}`,
        description:
          cleanText(layer?.description) ||
          "Derived from the structural draft while preserving paint order.",
        color,
        opacity: clampNumber(
          Number(layer?.opacity) || Number(layer?.opacity_hint) || defaultOpacityForType(layer?.type),
          0.05,
          1
        ),
        blend: cleanBlend(layer?.blend) || cleanBlend(layer?.blend_hint) || defaultBlendForType(layer?.type),
        visible: true,
        markup: renderLayerMarkupFromDraft(layer, canvas, color),
      };
    })
    .filter((layer) => layer.markup);

  return fallback.length ? fallback.sort((left, right) => left.order - right.order) : buildGenericLayers(canvas, palette);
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
  const elements = Array.isArray(layer?.elements) ? layer.elements : [];
  if (!elements.length) {
    const bounds = percentBoundsToPixels(layer?.bounds, canvas);
    if (!bounds) {
      return "";
    }
    return buildOrganicRect(bounds, fallbackColor, Number(layer?.opacity_hint) || 0.7);
  }

  return elements
    .map((element, index) => renderDraftElement(element, canvas, fallbackColor, index))
    .filter(Boolean)
    .join("");
}

function renderDraftElement(element, canvas, fallbackColor, index) {
  const kind = cleanText(element?.kind).toLowerCase();
  const bounds = percentBoundsToPixels(element?.bounds, canvas);
  const points = percentPointsToPixels(element?.points, canvas);
  const fill = normalizeHex(element?.fill) || normalizeHex(element?.colors?.[0]) || fallbackColor;
  const stroke = normalizeHex(element?.stroke) || fill;
  const opacity = clampNumber(Number(element?.opacity) || 0.75, 0.05, 1);
  const blur = clampNumber(Number(element?.blur) || 0, 0, 48);
  const strokeWidth = clampNumber(Number(element?.stroke_width) || Math.max(2, canvas.width * 0.003), 1, 80);
  const label = escapeXml(cleanText(element?.text) || cleanText(element?.label));
  const blurAttr = blur ? ` filter="url(#paintscape-soft-blur)"` : "";

  if (kind === "line" || kind === "horizon_line") {
    const start = points[0] || (bounds ? { x: bounds.x, y: bounds.y + bounds.height / 2 } : null);
    const end =
      points[1] ||
      (bounds ? { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 } : null);
    if (!start || !end) {
      return "";
    }
    return `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${stroke}" stroke-width="${strokeWidth}" opacity="${opacity}" stroke-linecap="round"${blurAttr} />`;
  }

  if (kind === "text") {
    if (!bounds && !points[0]) {
      return "";
    }
    const origin = points[0] || { x: bounds.x, y: bounds.y + bounds.height };
    return `<text x="${origin.x}" y="${origin.y}" fill="${fill}" opacity="${opacity}" font-size="${Math.max(
      12,
      bounds ? bounds.height * 0.6 : canvas.width * 0.018
    )}" font-family="Arial, sans-serif">${label}</text>`;
  }

  if (kind === "ellipse" || kind === "circle") {
    if (!bounds) {
      return "";
    }
    return `<ellipse cx="${bounds.x + bounds.width / 2}" cy="${bounds.y + bounds.height / 2}" rx="${Math.max(
      4,
      bounds.width / 2
    )}" ry="${Math.max(4, bounds.height / 2)}" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
  }

  if (kind === "texture_stroke") {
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

  if (kind === "cloud_mass" || kind === "wash_band") {
    if (!bounds) {
      return "";
    }
    return buildOrganicCloud(bounds, fill, opacity, blurAttr, index);
  }

  if (kind === "polygon" && points.length >= 3) {
    return `<polygon points="${points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
  }

  if (points.length >= 3) {
    return `<path d="${buildClosedPath(points)}" fill="${fill}" opacity="${opacity}"${blurAttr} />`;
  }

  if (!bounds) {
    return "";
  }

  return buildOrganicRect(bounds, fill, opacity, index);
}

function percentBoundsToPixels(bounds, canvas) {
  if (!bounds || typeof bounds !== "object") {
    return null;
  }
  const x = (clampNumber(Number(bounds.x) || 0, 0, 100) / 100) * canvas.width;
  const y = (clampNumber(Number(bounds.y) || 0, 0, 100) / 100) * canvas.height;
  const width = (clampNumber(Number(bounds.width) || 0, 0, 100) / 100) * canvas.width;
  const height = (clampNumber(Number(bounds.height) || 0, 0, 100) / 100) * canvas.height;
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
  const horizon =
    Number.isFinite(Number(composition?.horizon_y_percent))
      ? `${Math.round(Number(composition.horizon_y_percent))}%`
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
        note: cleanText(composition?.notes),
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
      return "normal";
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
