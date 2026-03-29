#!/usr/bin/env node

const fs = require("node:fs/promises");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PRESET_DIR = path.join(ROOT, "prompt-presets");
const ACTIVE_FILE = path.join(ROOT, ".paintscape-prompts.local.json");

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});

async function main() {
  const presets = await loadPresets();
  const current = await readCurrentPreset();
  const query = cleanText(process.argv[2]);

  if (!query || query === "--list") {
    printPresetList(presets, current);
    return;
  }

  if (query === "--current") {
    if (!current.version && !current.label) {
      console.log("No active local prompt preset found.");
      return;
    }
    console.log(
      `${current.version || "unknown"}${current.label ? ` · ${current.label}` : ""}${
        current.source ? ` (${current.source})` : ""
      }`
    );
    return;
  }

  const target = findPreset(presets, query);
  if (!target) {
    console.error(`Preset "${query}" not found. Run --list to inspect available options.`);
    process.exit(1);
  }

  await fs.writeFile(
    ACTIVE_FILE,
    `${JSON.stringify(target.payload, null, 2)}\n`,
    "utf8"
  );

  console.log(
    `Activated ${target.payload.version || target.stem}${target.payload.label ? ` · ${target.payload.label}` : ""}.`
  );
  console.log("Server restart is not required; Paintscape reads the prompt file on each request.");
}

async function loadPresets() {
  const entries = await fs.readdir(PRESET_DIR, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();

  const presets = [];
  for (const name of files) {
    const filename = path.join(PRESET_DIR, name);
    const payload = JSON.parse(await fs.readFile(filename, "utf8"));
    presets.push({
      filename,
      name,
      stem: name.replace(/\.json$/i, ""),
      payload,
    });
  }
  return presets;
}

async function readCurrentPreset() {
  try {
    const payload = JSON.parse(await fs.readFile(ACTIVE_FILE, "utf8"));
    return {
      version: cleanText(payload?.version),
      label: cleanText(payload?.label),
      source: path.basename(ACTIVE_FILE),
    };
  } catch (error) {
    return { version: "", label: "", source: "" };
  }
}

function findPreset(presets, query) {
  const normalized = query.toLowerCase();
  return presets.find((preset) => {
    const candidates = [
      preset.name,
      preset.stem,
      cleanText(preset.payload?.version),
      cleanText(preset.payload?.label),
    ]
      .filter(Boolean)
      .map((value) => value.toLowerCase());
    return candidates.includes(normalized);
  });
}

function printPresetList(presets, current) {
  if (!presets.length) {
    console.log("No prompt presets found.");
    return;
  }

  presets.forEach((preset) => {
    const version = cleanText(preset.payload?.version) || preset.stem;
    const label = cleanText(preset.payload?.label);
    const marker = current.version && current.version === version ? "*" : " ";
    console.log(
      `${marker} ${version}${label ? ` · ${label}` : ""}${preset.payload?.family ? ` [${preset.payload.family}]` : ""}`
    );
  });
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}
