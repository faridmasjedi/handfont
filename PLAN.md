# Handwriting App: Plan

Goal: (A) read text from handwriting, images or PDFs and re-render it in a chosen font; (B) type text and render it in the user's own handwriting. Farsi first, then many languages, with per-language packs and user-updatable fonts.

## Architecture

One web codebase (TypeScript + React, PWA), shipped everywhere:

| Target | How |
|---|---|
| Website / external browser | PWA, hosted statically |
| Mac app | Tauri wrapper around the same web app |
| Android app | Capacitor wrapper around the same web app |

Reason: one UI and one core for all platforms. Flutter or native would mean 2-3 codebases. Node is already installed. Rust (Tauri) and the Android SDK still need installing.

Heavy work (ML):
- **Recognition (A)**: ONNX model run in the browser (onnxruntime-web, WebGPU/WASM) so it works offline on all platforms. Fallback: optional Python server (FastAPI) for large models.
- **Training/fine-tuning of models**: done offline in Python (PyTorch), not on-device.
- **Personal handwriting (B)** does not need ML training. It is glyph collection plus font building (see below), which runs fully in the app.

## Language packs
Each language = a folder with: alphabet and joining rules (positional forms), the prompt list for sample collection, the recognition model, a lexicon for correction. Adding a language = adding a pack. Farsi pack is the template.

## Part B: typed text → your handwriting (build first)
1. **Collection window**: shows a prompt (word/sentence) per screen; the user writes it on a canvas (finger/stylus/mouse) or uploads a photo of paper. Prompt set is chosen so every letter appears in all four positions (isolated, initial, medial, final) plus common ligatures (e.g. لا).
2. **Segmentation**: cut each sample into glyphs by position form (the hard part for connected scripts). Cursive joins are kept by cutting at baseline connection points and storing entry/exit anchors.
3. **Font build**: generate an OpenType font (GSUB `init/medi/fina/isol/liga/calt`, with several variants per glyph and `rand`-style rotation so repeats don't look identical). Output TTF/OTF, in-app preview, export.
4. **Updating**: the user can redo any single letter/word later; the font is rebuilt. Same flow for adding another language.

## Part A: handwriting/image/PDF → text → font
1. Input: image, scanned PDF, or text PDF (text PDFs skip OCR).
2. Printed Farsi: Tesseract (fas) as the baseline.
3. Handwritten Farsi: fine-tuned TrOCR-style model (data: PHTD, synthetic Persian Pixel), exported to ONNX.
4. Output: editable text, re-rendered in the chosen font, exported to PDF/image/text.

## Uncertainty UI
- Decoder returns a beam of N candidates per word with scores.
- Words under a confidence threshold get an underline. Click → list of candidates + "type it yourself" box.
- Choices are kept as corrections; later used to improve the lexicon and optionally to fine-tune per user.
- Confidence calibration is evaluated on a held-out set before the threshold is trusted.

## Phases
1. **Scaffold**: monorepo (`packages/core`, `apps/web`, `apps/desktop`, `apps/android`, `langs/fa`, `ml/`), RTL + Farsi shaping in the UI, test fonts rendering.
2. **Part B MVP (Farsi)**: collection window → glyph store → font build → typed text preview in own handwriting → TTF export.
3. **Part A printed**: image/PDF → Tesseract → re-render in font.
4. **Part A handwritten**: train/fine-tune model, ONNX export, uncertainty UI.
5. **Packaging**: Tauri Mac build, Capacitor Android build, PWA deploy.
6. **Language packs**: Arabic, Urdu (same script, cheapest), then Latin, Cyrillic, etc.

## Risks
- Glyph segmentation of cursive handwriting: the main technical risk of Part B. Fallback: user writes each positional form separately instead of whole words.
- Handwritten recognition quality for Farsi (~11% CER state of the art): the reason for the correction UI.
- On-device model size/speed on Android: may need a server fallback.
- Privacy: user handwriting samples stay on-device by default.

## Decisions (confirmed)
1. Web-first stack: React PWA + Tauri (Mac) + Capacitor (Android). Yes.
2. Part B input: stylus/finger drawing AND photo upload.
3. Recognition runs fully offline (on-device ONNX); no server dependency.
4. Users name their font and export it (.otf); export is available at any time.

## Status (end of day 1)
Done (apps/web, `npm run dev`):
- Farsi font maker: Persian keyboard -> pick form (alone/start/middle/end) -> editor window (pen, eraser + sizes, undo/redo with Cmd/Ctrl+Z, photo import, draggable Start/End dots, draggable writing line, per-letter size and boldness, live preview).
- Font build (lib/naturalBuilder.ts + lib/fontBuilder.ts): GSUB init/medi/fina, letters joined at start/end points on the baseline, same-boldness, size evening, italic export.
- Text box with per-selection italic/underline; click a letter in the handwriting preview to edit it.
- Project save/open (.handfont.json), font import (exported fonts carry the whole project in an `HFpj` table), dev autosave to `data/project.autosave.json`.

Next (tomorrow): uploading images (photo of handwriting -> glyphs; later images/PDF -> text, Part A).
Not done: Tauri/Capacitor wrappers, lam-alef ligature, recognition (Part A), other languages.

## Update: languages, fonts, versions, designer tools (Dec 2026)
- Editor tools: pen types (round, pencil, marker, brush, calligraphy), shapes (line, box, oval, smooth curve), fill, rotate, flip, per-letter box (left/right space, top/bottom stretch).
- "From a font": fill the keyboard from any installed font (`SystemFonts.tsx`, `lib/systemFont.ts`), then edit with every tool.
- Languages are data (`langs/index.ts`): Farsi, Arabic, English, Russian, and "My own keyboard" (`CustomSetup.tsx`: any characters on a standard keyboard, normal + Shift, optionally picked from a font). Chosen at start-up, stored per language (`handfont:<lang>`), dev autosave per language.
- Several versions of a letter (`<key>~1..3`): extra glyphs picked by GSUB `calt` from neighbours' join slopes (`lib/variants.ts`, own GSUB writer `lib/gsub.ts`); repeated non-joining letters cycle through versions; `ss01..03` select versions by hand. Checked with HarfBuzz.
- Not done: "Write a page" photo capture for languages other than Farsi; lam-alef ligature outside Farsi; recognition (Part A); Tauri/Capacitor wrappers.
