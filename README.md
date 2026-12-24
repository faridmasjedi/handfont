# ✍️ HandFont

[![CI](https://github.com/faridmasjedi/handfont/actions/workflows/ci.yml/badge.svg)](https://github.com/faridmasjedi/handfont/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/faridmasjedi/handfont?display_name=tag)](https://github.com/faridmasjedi/handfont/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Turn your handwriting into a real font** for Mac and Windows. Draw your letters, photograph a page of your writing, or start
from a font you already have, then install the result like any other font.

### 👉 Use it online: **https://faridmasjedi.github.io/handfont/**

No account, no upload. Everything runs in your browser and your drawings and photos stay on your computer.

Farsi, Arabic, English and Russian are built in, and you can set up **your own keyboard** for any alphabet. Persian and Arabic letters
join: every letter has up to four forms (alone, start, middle, end) and the font picks the right one by itself.

---

## Guide

The same guide is inside the app, on the **📖 Guide** tab.

### 1. Getting started
- **Create ▾** has four ways to begin: *Draw every letter by hand*, *From a font*, *Write a page* and *Import a font*. You can mix them.
- Your work is saved in the browser as you go. **Project ▾ → Save project** gives you a file backup.
- Give your font a name (top right) before you export.

### 2. The Letters tab
- The keyboard is your to-do list. White key: nothing drawn. Yellow: some forms. Green: every form.
- Keys you have drawn show your own handwriting.
- The **Live preview** writes a sample sentence in your font. After a change, **Changed letters** shows just those letters inside short words, with a normal-font copy beneath for reading.

### 3. Drawing a letter
Click a key; a window opens with the pad on the left and the controls on the right, in tabs.

| Tab | What it does |
| --- | --- |
| **✎ Draw** | Pen, Eraser, Shape (line, box, oval, smooth curve; Shift = straight/square/round; Filled), Fill bucket. |
| **⬚ Select** | Select parts with a box or a curve. **Beautify** (curves, same width, boldness) with an *Apply* button. |
| **✥ Move** | Move the letter or one part, Centre, a **rotation dial** (Shift = 15° steps) and Flip. |
| **▭ Parts** | **Border** (space left/right, stretch top/bottom), **Main part** (the part on the line that joins neighbours), **Other parts** (marks and dots, placed relative to the main part). |
| **⇕ Size** | Size 50–180% and boldness of this one letter. |
| **? Help** | Short reminders. |

- **Brushes:** Pen, Pencil, Marker, Brush (speed), Calligraphy (angle), and artistic ones: **Watercolour**, **Spray**, **Charcoal**,
  **Dry brush**, **Sketch**, **Dotted line**. Everything is solid black and white because the drawing becomes the font outline.
- Undo/redo, **Clear** and **Photo** (use a picture as the base) are always at the top.
- The red **writing line** and the green **Start** / red **End** dots tell the font where the letter sits and joins.
- **Save & next** moves along the keyboard. **Versions** let you write a letter a second way; the font picks versions by neighbour so repeats never look copied.
- Five words show your letter in use while you draw.

### 4. The Style tab
- **Natural** (follows your strokes), **Uniform pen**, **Exact outline** (best after *From a font*).
- **Boldness**, **Same boldness**, **Same size for all letters**, **Smooth the joins**, with a live preview.

### 5. The Preview tab
Type any text; select words for Italic/Underline. Click a letter in the handwriting copy to open it for editing.

### 6. Create menu
- **Draw every letter by hand:** opens the first empty letter; Save & next carries on.
- **From a font:** pick an installed font (or a font file). It fills the whole keyboard with drawings you can edit; missing letters are borrowed from other fonts.
- **Write a page:** write the suggested words on paper, take a photo, mark the words (or let the app find them) and the letters are cut out.
  Doubtful ones are shown in red. **I already have a photo of my writing** lets you upload any photo and type what it says.
- **Import a font:** open a font made with HandFont and keep editing (the project is stored inside the font).
- **Set up keys** (My own keyboard only): choose the character of each key for any alphabet.

### 7. Improve menu
- **Improve from my photos:** re-read kept photos using your own letters as the reference.
- **Add a photo of my writing…:** add a photo (for example for an imported font) and type what is written on it.
- **Compare with my photos:** your photo (red) and your font (blue) written at the same scale, dark where they meet. Mark where each word is,
  then accept suggestions for **size**, **writing line**, **space around letters**, and **a second way you write a letter**.
- Photos stay in the browser and travel inside saved projects and exported fonts.

### 8. Project menu and installing
- **Save project / Open project**, **Export font** (`.otf`), **Export italic** (side menu), **Reset**.
- **Mac:** double-click the font, then *Install* in Font Book. **Windows:** right-click the font, then *Install*.
- Word, Pages, browsers, Illustrator and InDesign join Persian/Arabic letters correctly; a very simple app without Arabic support shows separate letters.

---

## Questions, ideas, problems

Open an [issue](../../issues) with a screenshot and the browser you use. If you want to work on the code, see
[CONTRIBUTING.md](CONTRIBUTING.md). Licensed under the [MIT License](LICENSE).
