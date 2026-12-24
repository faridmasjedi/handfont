import { useState } from 'react'

interface Topic { id: string; icon: string; title: string; intro: string; items: { h: string; t: string }[] }

// One place that explains every feature. The README on GitHub follows the same order.
export const GUIDE: Topic[] = [
  {
    id: 'start', icon: '🚀', title: 'Getting started',
    intro: 'HandFont turns your handwriting into a real font you can install on a Mac or Windows computer.',
    items: [
      { h: 'The idea', t: 'You draw each letter (or let the app cut them out of a photo of your writing, or start from a font you already have). The app joins them into a font file (.otf).' },
      { h: 'Four ways to begin', t: 'Create ▾ → Draw every letter by hand, From a font, Write a page (photo of your writing) or Import a font. You can mix them: start from a font, then replace letters with your own.' },
      { h: 'Your work is saved in the browser', t: 'Everything is kept on this computer automatically. Use Project ▾ → Save project to keep a copy as a file, and Open project to come back to it on another computer.' },
      { h: 'Name your font', t: 'Type a name at the top right. You need a name before you can export.' },
      { h: 'Languages', t: 'Pick Farsi, Arabic, English, Russian or My own keyboard in the top left of the side menu. Farsi and Arabic letters join, so each letter has up to four forms.' },
    ],
  },
  {
    id: 'letters', icon: '🔠', title: 'The Letters tab',
    intro: 'The keyboard is your list of work. Click a key to draw that letter.',
    items: [
      { h: 'Key colours', t: 'White: nothing drawn. Yellow: some forms drawn. Green: every form drawn. The little dots under a key show each form.' },
      { h: 'Forms of a letter', t: 'Joining letters have Alone, Start, Middle and End. Click a key and choose a form. A letter that never joins has just one.' },
      { h: 'Your handwriting on the keys', t: 'Keys you have drawn show your own handwriting.' },
      { h: 'Live preview', t: 'Under the keyboard, a sample sentence is written in your font. When you change letters, a “Changed letters” box shows just those letters inside short words, with the same words in a normal font beneath for reading.' },
      { h: 'Letters drawn counter', t: 'The top cards show how many letters you have drawn, the style in use and the language.' },
    ],
  },
  {
    id: 'draw', icon: '✎', title: 'Drawing a letter',
    intro: 'Click a key and a window opens: the drawing pad on the left, controls on the right in tabs.',
    items: [
      { h: 'Top row', t: 'Undo and redo (also Cmd/Ctrl+Z), Clear, and Photo (use a picture as the base of the letter). These work on every tab.' },
      { h: 'Draw tab: Pen, Eraser, Shape, Fill', t: 'Pen draws, Eraser rubs out, Shape draws a line, box, oval or a smooth curve (hold Shift for straight, square or round; tick Filled for solid shapes), Fill fills a closed outline or empties a filled one.' },
      { h: 'Brushes', t: 'Pen (round), Pencil, Marker, Brush (thin when you move fast), Calligraphy (flat nib with an angle). Artistic ones: Watercolour (dark rim, pale middle), Spray (soft mist), Charcoal (grainy, ragged), Dry brush (streaks), Sketch (loose pencil lines), Dotted line.' },
      { h: 'Brush size', t: 'The slider next to the brush list sets the size, for the eraser too.' },
      { h: 'The writing line', t: 'The red dashed line is where the letter sits. Drag its ⇕ handle up or down to move the letter relative to the line. Write on the line so letters line up in words.' },
      { h: 'Start and End dots', t: 'Green Start (right) and red End (left) show where the letter joins its neighbours. Drag them to where the letter really begins and ends. They appear once the letter is saved.' },
      { h: 'Save, Save & next', t: 'Save keeps the letter. Save & next keeps it and opens the next letter, so you can draw the whole alphabet in order.' },
      { h: 'Versions', t: 'Add a version (copy of this) to write the same letter a second way. The font picks versions from the neighbouring letters, and repeats take a different version so words never look copy-pasted. Up to 3 extra.' },
      { h: 'Preview while you draw', t: 'Five words show your letter in use, your handwriting on top and a normal font below.' },
    ],
  },
  {
    id: 'select', icon: '⬚', title: 'Select, Move and Rotate',
    intro: 'Change only a part of the letter, or move and turn the whole letter.',
    items: [
      { h: 'Select', t: 'Drag a box or draw a curve round a part. Add more pieces by dragging again; a plain click clears the selection.' },
      { h: 'Beautify', t: 'On the Select tab. Tick what to change: Curves (removes wobble, with a Smoothness slider), Same width everywhere, Boldness (thicker or thinner). Press Apply. It changes only the selection, or the whole letter when nothing is selected.' },
      { h: 'Move', t: 'Drag a part to move just it, or drag empty space to move the whole letter. Arrow keys nudge it (Shift = bigger steps). Centre puts the letter in the middle.' },
      { h: 'Rotate dial', t: 'Drag round the dial to turn the letter or the selected part. The angle shows in the middle. Hold Shift for steps of 15°.' },
      { h: 'Flip', t: 'Flip left↔right or up↕down.' },
    ],
  },
  {
    id: 'parts', icon: '▭', title: 'Border, main part and other parts',
    intro: 'Letters with marks or dots have more than one part. The Parts tab controls how they are placed.',
    items: [
      { h: 'Border', t: 'The purple box. Drag its side handles to add space left and right (this sets the letter’s width and how far apart letters sit). Drag the top and bottom handles to stretch the letter.' },
      { h: 'Main part', t: 'Click the part that sits on the line. It decides how the letter joins its neighbours and how wide it is. “Back to automatic” returns to the app’s own choice.' },
      { h: 'Other parts', t: 'Marks and dots. Click one, then drag its handles to resize it or ✥ to move it. It keeps its place relative to the main part.' },
    ],
  },
  {
    id: 'size', icon: '⇕', title: 'Size and boldness of one letter',
    intro: 'The Size tab fine-tunes a single letter.',
    items: [
      { h: 'Size', t: '50–180%. Makes this one letter bigger or smaller than the others.' },
      { h: 'Boldness', t: 'Thicker or thinner strokes for this letter only. Reset both puts them back.' },
      { h: 'Note', t: 'These apply once the letter is saved. “Same size for all letters” in the Style tab overrides single-letter sizes.' },
    ],
  },
  {
    id: 'style', icon: '🎛️', title: 'The Style tab',
    intro: 'How all your drawings become a font.',
    items: [
      { h: 'Natural (your own strokes)', t: 'Follows your pen strokes and builds the font from them. Letters are scaled to a common size and joined on one line. Best for your own writing.' },
      { h: 'Uniform pen (experimental)', t: 'Redraws every letter with one pen thickness.' },
      { h: 'Exact outline (best for fonts)', t: 'Puts the drawn outline into the font untouched. The app chooses this after “From a font”.' },
      { h: 'Boldness', t: 'Makes all letters thicker or thinner.' },
      { h: 'Same boldness for all letters', t: 'Pulls every letter towards the typical thickness, never removing more than a third of a letter so thin parts do not disappear.' },
      { h: 'Same size for all letters', t: 'Gives every letter of a kind the same height. Single-letter sizes are ignored while it is on.' },
      { h: 'Smooth the joins', t: 'Rounds the outline where letters meet and gives join ends one thickness, so connections flow.' },
      { h: 'Live preview', t: 'Shown under the options so you see each change straight away.' },
    ],
  },
  {
    id: 'preview', icon: '👁', title: 'The Preview tab',
    intro: 'Try your font on real text.',
    items: [
      { h: 'Type here', t: 'Type or paste any text. Select words and use Italic or Underline to test styles.' },
      { h: 'Your handwriting', t: 'The same text in your font. Click any letter in it to open that letter for editing.' },
      { h: 'Letters not drawn yet', t: 'They use a normal font until you draw them.' },
    ],
  },
  {
    id: 'create', icon: '✨', title: 'Create menu',
    intro: 'Four ways to fill the keyboard.',
    items: [
      { h: 'Draw every letter by hand', t: 'Opens the first empty letter. Draw, press Save & next, and carry on through the keyboard.' },
      { h: 'From a font', t: 'Pick a font installed on your computer (Chrome lists them; or choose a font file). Its letters fill the whole keyboard as drawings you can change with every tool. Letters the font lacks are borrowed from other installed fonts. Then replace letters with your own.' },
      { h: 'Write a page', t: 'The app gives you words to write on paper. Take a photo, mark where each word is (or let it find them), and it cuts out the letters. Letters it is unsure about are shown in red; fix them from the word, or write them again in the next round.' },
      { h: 'I already have a photo of my writing', t: 'Inside Write a page. Upload a photo and type what is written on it, then mark the words as above.' },
      { h: 'Import a font', t: 'Open a font made with HandFont. Your drawings, sizes and settings come back so you can keep editing.' },
      { h: 'Set up keys', t: 'Only for My own keyboard: choose which character each key makes, to make a font for any alphabet.' },
    ],
  },
  {
    id: 'improve', icon: '🔁', title: 'Improve menu',
    intro: 'Use your photos to make the font match your writing better.',
    items: [
      { h: 'Improve from my photos', t: 'Reads the photos the app has kept again, using your own letters as the reference. Letters that already come from your own hand are left alone unless you tick them.' },
      { h: 'Add a photo of my writing…', t: 'For a font you imported or a photo that is not kept yet. Choose the photo, type what is written on it, then review the letters found.' },
      { h: 'Compare with my photos', t: 'Writes the words of a photo with your font and lays them on the photo (your photo in red, your font in blue, dark where they meet). First show where each word is on the photo: the app makes a guess, you fix it.' },
      { h: 'Suggested updates', t: 'Size (a letter bigger or smaller than in your writing), Writing line (higher or lower), Space around the letter, and A second way you write it (added as another version, not ticked by default). Tick what you want and press Apply.' },
      { h: 'Photos are kept', t: 'Photos stay in the browser and travel inside saved projects and exported fonts, so they are there when you import the font again.' },
    ],
  },
  {
    id: 'project', icon: '📁', title: 'Project menu and exporting',
    intro: 'Save your work and get the font file.',
    items: [
      { h: 'Save project / Open project', t: 'A .handfont.json file with all letters, settings and photos. Keep it as a backup.' },
      { h: 'Export font', t: 'Makes the .otf file. “Export italic” (side menu) makes a slanted copy.' },
      { h: 'Install on Mac', t: 'Double-click the file and press Install in Font Book.' },
      { h: 'Install on Windows', t: 'Right-click the file and choose Install.' },
      { h: 'Joining in other apps', t: 'Word, Pages, browsers, Illustrator and InDesign join Persian and Arabic letters correctly. A very simple app without Arabic support shows separate letters.' },
      { h: 'Reset', t: 'Deletes all saved letters and the name. It asks first.' },
      { h: 'Name safety', t: 'The name from an imported font is cleared when you start another way of working, so you do not export over the old font by mistake.' },
    ],
  },
]

export function Guide() {
  const [open, setOpen] = useState(GUIDE[0].id)
  const topic = GUIDE.find((t) => t.id === open) ?? GUIDE[0]
  return (
    <div className="userguide">
      <nav className="guide-toc" aria-label="Guide topics">
        {GUIDE.map((t) => (
          <button key={t.id} className={t.id === open ? 'on' : ''} onClick={() => setOpen(t.id)}><span>{t.icon}</span>{t.title}</button>
        ))}
      </nav>
      <article className="guide-body">
        <h2><span className="ico">{topic.icon}</span> {topic.title}</h2>
        <p className="guide-intro">{topic.intro}</p>
        <dl>
          {topic.items.map((it) => (
            <div key={it.h} className="guide-item">
              <dt>{it.h}</dt>
              <dd>{it.t}</dd>
            </div>
          ))}
        </dl>
      </article>
    </div>
  )
}
