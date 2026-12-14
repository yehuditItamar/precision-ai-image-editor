# Design brief: Precision Photo Editor

Hi, and thanks for taking this on. This brief has everything you need to design the UI and UX of our web app: who uses it, what they do, what already exists, what must not change, and exactly what to deliver.

**Who builds your design:** an AI coding assistant (Claude) that works from files only. It can read HTML, CSS, SVG, Markdown, JSON and images. **It cannot open Figma links or design-tool files.** This is why section 9 asks for an HTML/CSS prototype and written specs, not only mockups.

**You decide:** layout, navigation, visual style, interaction details, wording, and what to simplify or remove. Section 7 lists the few hard limits. Where you disagree with the current app, change it and tell us why.

---

## 1. The product in one paragraph

You open a photo, select one part of it (for example a watch strap), type what should change ("make the strap black leather"), and an AI edits **only that part**. Every pixel outside the selection stays exactly identical to the original. This is checked automatically on every edit, and it is the product's main promise. You then compare before and after, keep or discard the edit, make more edits, and download the result.

## 2. Who uses it

- **Primary:** non-experts who want one precise change to a photo without learning Photoshop. Examples: someone selling something online who wants a product in another colour, a parent removing cables from a party photo, someone fixing a detail on a portrait.
- They are comfortable with ordinary web apps, but don't know words like *mask*, *inpainting*, *crop*, *model* or *API*.
- **Secondary:** more demanding users (photographers, small shops) who value exact control: precise shapes, typed pixel sizes, keyboard shortcuts.
- **Device:** a desktop or laptop with a mouse or trackpad comes first. Tablets and phones should be usable (open, select, apply, compare), but needn't be optimal.
- **Language:** English for now. Leave room for longer text, and plan for right-to-left languages (Hebrew) later.

## 3. The main journey

1. **Open a photo.** Choose a file or drop one. JPEG or PNG, up to 25 MB and 40 megapixels.
2. **Connect an AI (first time only).** The user brings their own Google Gemini or OpenAI account: they paste a key from that company's website, and the AI company bills them directly, usually a few cents per edit. This is the hardest step for non-experts, so see section 5.3.
3. **Select the area to change** with selection tools (section 4).
4. **Describe the change** in a text box, up to 500 characters.
5. **Apply.** The edit takes **10–40 seconds** (sometimes up to 60). The app shows progress in plain language: *Preparing… → AI is editing… → Checking result…*, and sometimes *Trying again…*.
6. **Compare** before and after.
7. **Decide:** keep the edit, try again (same selection and instruction), or discard it.
8. **Continue:** make more edits on the same photo. The selection is kept, so you can refine the same area. You can go back to any earlier version or to the original.
9. **Download** the result as a PNG at the original size.

## 4. Selection tools (the heart of the editor)

The user asked for precise tools, not only a freehand brush.

**Main tools: Rectangle and Ellipse.**
- **Drawing:** drag to draw. **Shift** makes a perfect square or circle, and **Alt** draws from the centre outward.
- **Editing:** after drawing, the shape stays *active*: you can move it, resize it with 8 handles (Shift on a corner keeps it square or circular), nudge it with the arrow keys (1 px, or 10 px with Shift), or type exact **X, Y, W, H** in pixels.
- **Finishing:** a live label shows the size in pixels. **Enter** confirms the shape and **Esc** cancels it.

**Extra tool: Freehand brush** with an adjustable size, for irregular areas.

**Add / Subtract:** every tool can add to or cut from the selection. Example: draw a rectangle over the strap, then subtract a circle for the watch face.

**Other controls**
- Undo and redo of selection steps, and Clear.
- Zoom (scroll wheel, buttons, Fit) and move around the photo (right-drag or Space+drag).
- Show or hide the selection highlight.

**Keyboard:** R rectangle · O ellipse · B freehand · X add/subtract · Enter done · Esc cancel shape · Ctrl+Z / Ctrl+Shift+Z · F fit · [ ] brush size.

**Fixed rules**
- The highlight on screen shows **exactly** the pixels that will be edited, with no soft or approximate preview.
- **Nothing may move the photo while the user is drawing.** A toolbar that grew or wrapped once moved the image mid-drag and distorted shapes.

## 5. Screens and states to design

Design every state below. **States matter more than the happy path.**

### 5.1 Start (no photo yet)
Explains the app in one line and how it works in three steps. Offers a file picker and drop zone. Errors: wrong file type, too large, damaged file.

### 5.2 Editor
- The photo canvas (most of the screen), selection tools, zoom, and the selection's context (shape fields or brush size).
- The instruction box, Apply button, version list and Download.
- **Disabled-Apply reasons**, shown in words: *Connect your AI first* · *Select an area of the photo* · *Describe the change*.
- **First-time hints**, unobtrusive: how to draw, the Shift and Alt modifiers, that only the selected area can change.

### 5.3 Connect your AI (dialog or page: your choice)
- Choose **Google Gemini** (recommended: cheaper, and best in our tests) or **OpenAI**.
- Three short steps per company, with a link to its key page: sign in → create a key → turn on billing or add credit. **A ChatGPT or Gemini subscription does not cover this**; it's a separate pay-as-you-go account, and users find that confusing.
- **Paste the key** (hidden field), then **Test connection**. The test can confirm the key is valid, but **it cannot tell whether the account has credit**. The UI must say so honestly.
- **Remember on this device** (off by default), with a short warning that anyone using this browser can use it.
- A **privacy line:** the key goes to our server only to make each edit, and is never stored or logged.
- **Connected state** in the header (which AI), and a way to change or disconnect.
- **Errors:** key not accepted · no credit/billing (we learn this only when an edit runs) · account limit reached.

### 5.4 Working (10–60 s)
Progress with the stage text and a Cancel button. Should the photo stay visible? Can the user keep zooming? Is a 40-second wait made bearable? You decide.

### 5.5 Result
- **Before/after comparison.** Today it's a draggable split line with "Before" and "After" labels; you may choose differently (toggle, side by side, press-and-hold).
- **Keep this edit / Try again / Discard.**
- **Warning variant:** our automatic check sometimes says *"Check the edge of your selection. If it doesn't blend in, try again or try the other AI."* The edit is still shown; the warning is advice and must not alarm.
- **"Try the other AI"** is a useful action, because the two AIs fail on different photos. It only works if the user has connected both. How should this appear?

### 5.6 Versions and download
A list: Original → 1. "Make the strap green" → 2. … Clicking one shows it. A new edit from an older version replaces the later ones, so warn about that. Download the current version as a PNG.

### 5.7 Errors (exact messages today: rewrite them if you can do better)
| Situation | Message now |
|---|---|
| Wrong format | Please use an 8-bit PNG or a JPEG photo. |
| Too large | This photo is too large. The limit is 25 MB and 40 megapixels. |
| Nothing selected | Select the part of the photo you want to change first. |
| Key rejected | This key was not accepted. Check that you copied the whole key. |
| No credit | Your AI account has no credit for image editing. Add credit or turn on billing, then try again. |
| Limit reached | Your AI account has reached its limit for now. Wait a little and try again. |
| AI refused | The AI declined this request. Try a different instruction or area. |
| AI too slow | The AI took too long to answer. Please try again. |
| AI problem | The AI service had a problem. Please try again. |
| Unusable result (after one automatic retry) | The AI couldn't make a clean edit here. Try a slightly larger selection or a simpler instruction. |
| Too many requests | Too many requests. Wait a minute and try again. |
| Our failure | Something went wrong on our side. Your photo was not changed. |
| Offline | Can't reach the editor service. Check your connection and try again. |

### 5.8 Also needed
- **Unsaved work:** opening another photo or closing the tab loses all versions. Nothing is stored on a server, so there is no warning today. Design one.
- **Narrow screens** (phone/tablet), and **touch:** two-finger zoom/pan and touch drawing.
- **Empty and loading states** for large photos (a 40 MP photo takes a moment to open).

## 6. What exists today

A working app with a plain, functional design:
- a header with **Connect your AI**;
- a toolbar (Rectangle · Ellipse · Freehand | Add · Subtract | Undo · Redo · Clear | zoom · Fit · Show selection);
- a fixed-height row under it with X/Y/W/H fields or the brush size;
- the canvas on the left, and a 300 px panel on the right (instruction, Apply, progress, result actions, versions, Download).

It supports light and dark themes and uses the system font. Screenshots of every current screen, in light and dark and on desktop and phone, are in the `design-brief-screens/` folder that comes with this brief; its README lists what each one shows. **Treat it as a working sketch, not a constraint.**

Known weaknesses for you to solve:
- the toolbar is a row of equal-looking buttons, with no clear hierarchy;
- the Shift and Alt modifiers are hard to discover;
- the selection highlight colour can clash with blue photos;
- the panel mixes "write the instruction" and "versions" without clear structure;
- there's no onboarding for the key step, which is the biggest drop-off risk;
- touch use is weak.

## 7. Hard limits (please keep these)

1. **No words like** mask, crop, inpainting, model, API, prompt or token in the UI. "Key" is acceptable on the connection screen.
2. **The selection highlight must show the exact selected pixels.** Its colour, opacity and outline style are yours to choose. Consider a high-contrast option for photos with similar colours.
3. **Nothing moves or resizes the canvas while drawing:** no reflowing toolbars, no panels appearing mid-drag. Reserve space for elements that appear and disappear.
4. **No external resources at runtime.** A strict security policy blocks web fonts from CDNs, external icon sets, analytics and third-party scripts. Fonts must be self-hosted files with a licence that allows it (or the system font). Icons must be inline SVG with a permissive licence (for example MIT or ISC); please name the source and licence.
5. **Accessibility:** WCAG 2.2 AA contrast. Everything works by keyboard, focus is visible, and the dialog traps focus. Don't rely on colour alone. Respect reduced motion.
6. **Light and dark themes** both, defined with the same set of design tokens.
7. **Trust:** the user must always understand that (a) only the selected area can change, (b) their key isn't stored by us, and (c) they pay the AI company, not us.

## 8. Decisions we'd like you to make (with a sentence of reasoning each)

1. The layout: top toolbar vs left tool rail, and where the instruction, actions and versions live.
2. How the user learns the precise-shape features without being overwhelmed.
3. The best before/after comparison for a 10–60 s wait followed by a careful look.
4. The onboarding for connecting an AI: dialog, step-by-step page, or inline in the panel.
5. How "Try the other AI" works.
6. The phone/tablet layout and touch gestures.
7. The product name and a simple visual identity. "Precision Photo Editor" is a placeholder.
8. Anything we haven't thought of that would make the app clearer or calmer.

## 9. What to deliver, and in which format

Please deliver **one folder** (zip or repository) with this structure:

```
design/
  README.md              # overview, the decisions from section 8 with reasons, open questions
  tokens.css             # all design tokens as CSS custom properties, light + dark
  tokens.json            # the same tokens as JSON (name, value, light/dark, usage note)
  prototype/
    index.html           # static, clickable HTML/CSS prototype of all screens and states
    *.html               # one page per screen or state is fine
    assets/              # self-hosted fonts (with licence), SVG icons (with licence), sample photos
  specs/
    components.md        # every component: anatomy, sizes, spacing, all states
    interactions.md      # flows, keyboard and pointer behaviour, motion, timings
    copy.md              # every visible text: labels, hints, errors, empty states
    responsive.md        # breakpoints and how the layout changes
  screens/
    *.png                # each screen and state at 1440×900 and 390×844, light and dark
```

**Prototype rules:**
- **Plain HTML and CSS**, using only the variables from `tokens.css`. No frameworks (no Tailwind or Bootstrap), and no build step: it must open by double-clicking `index.html`.
- **JavaScript only for showing interactions** (switching states, opening the dialog, a fake progress run), kept small and commented. The real canvas, selection and AI logic already exist and will be connected by us.
- **Use a still image where the photo canvas goes.** Draw the selection highlight, shape outline and handles over it so their look is exact.
- **Link every state from `index.html`**, including errors, warnings, disabled states, focus states, phone layout and dark mode.
- **Class names that describe purpose** (`.tool-button`, `.result-actions`), not visual looks (`.blue-box`). Keep the markup accessible: real buttons, labels and landmarks.

If you work in Figma, that's fine. Please **also** export everything above, because the builder can't read Figma.

## 10. How we'd like to work

1. **Before designing:** send us your questions and any assumptions you're making (one short message).
2. **Round 1: flows and wireframes.** Low-fidelity screens for all states in section 5, plus your answers to section 8. We review before visual design starts.
3. **Round 2: full design.** The complete folder from section 9.
4. **One round of fixes** after we try your prototype.

**Done means:** every state in section 5 is designed, light and dark; all of section 7 is respected; the prototype opens offline; and every text in the UI appears in `copy.md`.

Thank you! Questions are always welcome. A short question is better than a guess.
