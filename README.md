# Paintscape Atelier

Interactive watercolor deconstruction workspace for Paintscape, with a preserved copy of the marketing landing page available at `/landing` and `/landing-page.html`.

## What it includes

- Interactive atelier workspace at `/`
- Upload flow for `JPEG`, `PNG`, and `WEBP`
- Client-side palette extraction fallback
- Gemini-backed `/api/deconstruct` endpoint using the latest stable Gemini REST path
- Layer visibility, isolate, zoom, pan, grid, measurement, and export controls
- Preserved landing page at `/landing` and `/landing-page.html`

## How to run

Set your Gemini API key in the terminal first:

```bash
export GEMINI_API_KEY="your-api-key-here"
```

Paintscape also checks these local sources if the server was started from a shell that did not inherit the variable:

- `.env.local` in the project root
- `.env` in the project root
- `~/.zshrc`
- `~/.zprofile`

Then start the app:

```bash
cd /Users/heelagoren/Desktop/paintscape
source ~/.zshrc
node server.js
```

Then open [http://127.0.0.1:4173](http://127.0.0.1:4173).

If you want the key to persist in new `zsh` sessions:

```bash
echo 'export GEMINI_API_KEY="your-api-key-here"' >> ~/.zshrc
source ~/.zshrc
```

## Notes

- The backend uses the stable Gemini `v1` endpoint: `https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:generateContent`
- The app exposes `GET /api/health`, which now reports whether the running server can see the key and where it found it.
- The app still works with a local fallback if the Gemini request fails or the key is missing.
- Public-safe prompt templates live in [`.paintscape-prompts.example.json`](/Users/heelagoren/Desktop/paintscape/.paintscape-prompts.example.json).
- Local proprietary prompt overrides can live in `.paintscape-prompts.local.json`, which is gitignored and not meant for the public repo.
- Fonts are loaded from Google Fonts, so an internet connection is needed for the exact type treatment.
