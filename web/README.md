# Web app

The part of Pixi that runs in the browser: React 18, TypeScript and Vite.

```
npm install
npm run dev        # http://localhost:5173, with /api sent to the edit service on port 8000
npm test           # selection engine and translation tests
npm run typecheck  # TypeScript
npm run build      # builds into dist/, which the edit service then serves
```

## Where things are

| Path | What it does |
|---|---|
| `src/selection/` | Computes the selection in plain TypeScript, without a canvas, so it's exact and tested. The highlight on screen is drawn from the same bytes that are sent to the server. |
| `src/components/Viewport.tsx` | The photo: zoom, pan, drawing shapes and their handles, the highlight, before/after and the slider |
| `src/components/Editor.tsx` | The editor layout: tool rail, context bar, side panel cards, and the phone layout |
| `src/components/ConnectDialog.tsx` | Connecting Gemini or OpenAI with your own key |
| `src/App.tsx` | Screens, applying an edit and following its progress, versions, keyboard shortcuts |
| `src/i18n.ts` | All texts, in English and Hebrew |
| `src/tokens.css`, `src/styles.css` | Design tokens (colours, type, spacing) and styles. Logical CSS properties, so Hebrew mirrors automatically. |

The AI key stays in memory, or in `localStorage` only if the user ticks "Remember on this device". It is sent only to Pixi's own server, in the `X-Provider-Key` header.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| R / O / B | Rectangle / Ellipse / Freehand |
| X | Switch between adding to and cutting from the selection |
| Shift while drawing | Square or circle |
| Alt while drawing | Draw from the centre |
| Arrow keys | Move the shape 1 px (with Shift: 10 px) |
| Enter / Esc | Finish / cancel the shape |
| Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) | Undo / redo |
| [ and ] | Smaller / larger freehand brush |
| + / − / F | Zoom in / zoom out / fit the photo |
| Hold \ | Show the original while looking at a result |

Shortcuts follow the key's position on the keyboard, so they also work with a Hebrew keyboard layout.
