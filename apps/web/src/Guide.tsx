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
      { h: 'Pages of the keyboard', t: 'Under the keys there are page tabs: the letters, a 123 page with the digits of that language, then symbols and more symbols (and accents for English). Digits are only on the 123 page, so each one appears in one place.' },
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
      { h: 'Draw tab: Brush, Eraser, Shape, Fill', t: 'Brush draws with the brush type you choose below it, Eraser rubs out, Shape draws a line, box, oval or a smooth curve (hold Shift for straight, square or round; tick Filled for solid shapes), Fill fills a closed outline or empties a filled one.' },
      { h: 'Brushes', t: 'Pen (round, even), Pencil, Marker, Ink brush (thin when you move fast), Calligraphy (flat nib with an angle). Artistic ones: Watercolour (dark rim, pale middle), Spray (soft mist), Charcoal (grainy, ragged), Dry brush (streaks), Sketch (loose pencil lines), Dotted line.' },
      { h: 'Brush size', t: 'The slider next to the brush list sets the size, for the eraser too. Your choice of brush, size, nib angle and shape stays the same from letter to letter until you change it.' },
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
      { h: 'Size', t: '10–200%. Makes this one letter bigger or smaller than the others.' },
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
    id: 'languages', icon: '🌍', title: 'Other languages and your own alphabet',
    intro: 'HandFont is not only for Farsi. Pick the way that fits your language.',
    items: [
      { h: 'A. Your language is in the list', t: 'Open the language list at the top of the side menu and choose Farsi, Arabic, English (with accents for French, Spanish, German and more) or Russian. The page reloads with that keyboard. Each language keeps its own letters and its own saved work, so you can switch back and forth.' },
      { h: 'B. Start from a font you already have (any language)', t: '1) Choose the closest language in the language list (the list remembers your choice separately on each website, so check it first). If you choose My own keyboard, set up its keys first (see C); with no keys there is nothing for a font to fill. 2) Create ▾ → From a font. 3) Pick a font installed on your computer, or press “Choose a font file…” and select a .ttf, .otf or .woff file. 4) Press “Fill the whole keyboard”. Every key now holds that font’s letter as a drawing. 5) Click any key and change it with the drawing tools, or replace it with your own handwriting. A font only fills the characters it contains; the rest are borrowed from other fonts or stay empty. Chrome and Edge can list your installed fonts; in other browsers choose the font file.' },
      { h: 'C. Your language is not in the list: My own keyboard', t: '1) Choose “⌨ My own keyboard” in the language list. 2) Create ▾ → Set up keys. 3) Give the language a name and tick “Writes right to left” if it does. 4) The window shows a keyboard with two boxes on every key: the normal character and the Shift character. Type a character into a box, or pick it from the character grid of a font (Show fonts on this computer, or Choose a font file). 5) Quicker: paste your whole alphabet into the long box and press “Fill keys in order”. 6) Press “Save keyboard”. 7) Your keys now appear on the Letters tab. Draw each one (Draw every letter by hand), or fill them with From a font, then adjust.' },
      { h: 'What a custom keyboard does and does not do', t: 'Every character gets one shape, placed exactly where you draw it against the writing line, so tall letters, capitals and tails stay where you put them. Letters that change shape and join (like Persian) are only built in for Farsi and Arabic.' },
      { h: 'Change the keys later', t: 'Open Create ▾ → Set up keys again. Characters you already drew stay; new keys are added.' },
      { h: 'Write a page in English, Russian or your own keyboard', t: 'Create ▾ → Write a page shows a sheet: first a row of three small letters (x o a) that sets the size of your writing, then the characters of the keyboard pages you tick, 8 to a row. Write the rows on plain paper in the same order, one row of the sheet on one row of the paper, with a clear gap (about a finger’s width) between characters. Take a photo, draw a box round each row or press “Find the rows automatically”, then tick the characters to add. A character written in two pieces (an i with its dot, = or !) is kept together. If a row does not split cleanly, the app says so and does not tick it: write that row again with more space. Improve and Compare with my photos are for Farsi only.' },
    ],
  },
  {
    id: 'symbols', icon: '❗', title: 'Symbols and punctuation',
    intro: 'Every language has pages of symbols next to its letters, so nothing is missing.',
    items: [
      { h: 'Where they are', t: 'On the Letters tab, under the keyboard, use the page tabs (for example “! ? 123”, “© € ¶”). Farsi and Arabic have them too.' },
      { h: 'What is included', t: 'All keyboard symbols: ! " # $ % & \' ( ) * + , - . / : ; < = > ? @ [ \\ ] ^ _ ` { | } ~ Typographic marks: « » ‹ › “ ” ‘ ’ „ – — … • · † ‡ § ¶ © ® ™ ° ± × ÷ € £ ¥ ¢ № ¿ ¡ ‰ and fractions and superscripts (² ³ ½ ¼ ¾ µ). Farsi and Arabic: ، ؛ ؟ ٪ ٫ ٬ and the vowel marks. Digits are on the 123 page: Persian ۰–۹ for Farsi, Arabic-Indic ٠–٩ for Arabic, and 0–9 for English and Russian. Farsi and Arabic do not carry English digits.' },
      { h: 'Accents', t: 'English also has the accented letters of the main European languages: à á â ã ä å æ ç è é ê ë ì í î ï ñ ò ó ô õ ö ø œ ù ú û ü ý ÿ ß and the capitals, on the “é ü ñ” and “É Ü Ñ” pages.' },
      { h: 'Where a symbol sits', t: 'Symbols stay where you draw them against the writing line: draw a quote mark high, a comma below the line. The pad shows guide lines for the height of small letters, capitals and tails.' },
      { h: 'Vowel marks (Farsi and Arabic)', t: 'The Marks page has fatha, damma, kasra, the three tanwin, shadda, sukun, maddah, hamza above and below, and the superscript alef. Draw each one once (or use From a font, which brings the font’s own marks). The font puts every mark above or below whatever letter it follows, centred on that letter, and a vowel on a letter with a shadda sits on top of the shadda.' },
      { h: 'Not included yet', t: 'The stretching line (tatweel, ـ).' },
    ],
  },
  {
    id: 'read', icon: '📷', title: 'Read: from a picture back to text',
    intro: 'The opposite of making a font: give it a picture of text set in your font, and get ordinary text back.',
    items: [
      { h: 'What it is for', t: 'You wrote or typed something in your font (a screenshot, or a photo of a printout). Open the Read tab, choose the picture, and the app writes the words down again with a normal font that you choose. You can copy the text or download it.' },
      { h: 'It reads with your own font', t: 'The app writes candidate words with your font and sees which one looks exactly like the picture. So it works best on text set in your finished font, in a clean picture. Draw your letters first (or fill the keyboard from a font): letters you have not drawn cannot be compared.' },
      { h: 'Green, yellow and red', t: 'Green words are sure. Yellow words are close to another word, so check them. Red words did not match anything, for example a name that is not in the word list. Click any word: you see your picture of it next to the best guesses; pick one or type the right word.' },
      { h: 'It learns from your corrections', t: 'It does not aim to be perfect. When you pick a better word or type the right one, the app remembers that word (in this browser only) and offers it in every later reading. It also fixes every other word in the same picture that looks exactly the same. “Forget them” under the text clears what it learned. The more you correct, the fewer yellow and red words you get.' },
      { h: 'The picture stays', t: 'The picture and your corrections stay while the page is open (also when you move between tabs). They are not saved: if you reload the page, they are gone. Nothing is uploaded; everything is read on your computer.' },
      { h: 'The first time takes a few seconds', t: 'The app first writes about 50,000 candidate words with your font. It does this once for each version of your font, with a progress counter. After you change a letter, press Read again.' },
      { h: 'Choosing the font to write with', t: 'The box “Write it with” takes any font name; “My fonts…” lists the fonts on your computer (Chrome and Edge ask permission). The default for Farsi is Geeza Pro, then Tahoma.' },
      { h: 'Languages', t: 'Farsi first (it has a word list of 30,000 common words). English comes next.' },
      { h: 'What it cannot read', t: 'Pen on paper. Real handwriting changes from one letter to the next, and ruled lines and shadows in a photo get in the way. Reading that would need a different, much heavier kind of program. This tab is for text set in your font: typed in a text editor with your font installed, or the “Try an example” button.' },
      { h: 'Try an example', t: 'The button next to “Choose a picture” writes a few lines with your font and reads them back, so you can see how it works before you use your own picture.' },
      { h: 'Tips', t: 'Use a sharp picture where the text is dark on a light background and the lines are about straight. A big, clear screenshot works best. Words stuck together or very faint will be red or yellow.' },
    ],
  },
  {
    id: 'create', icon: '✨', title: 'Create menu',
    intro: 'Four ways to fill the keyboard.',
    items: [
      { h: 'Draw every letter by hand', t: 'Opens the first empty letter. Draw, press Save & next, and carry on through the keyboard.' },
      { h: 'From a font', t: 'Pick a font installed on your computer (Chrome lists them; or choose a font file). Its letters fill the whole keyboard as drawings you can change with every tool. Letters the font lacks are borrowed from other installed fonts. Then replace letters with your own.' },
      { h: 'Write a page', t: 'For Farsi the app gives you words to write on paper (English, Russian and your own keyboard use a sheet of characters, see Other languages). Take a photo, mark where each word is (or let it find them), and it cuts out the letters. Letters it is unsure about are shown in red; fix them from the word, or write them again in the next round.' },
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
