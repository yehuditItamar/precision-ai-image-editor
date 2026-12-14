# Web app

```
npm install
npm run dev     # http://127.0.0.1:5173, with /api sent to the server on port 8000
npm test        # selection engine tests
npm run build   # dist/, which the server then serves
```

- `src/selection/` computes the selection in plain TypeScript (no canvas), so it is exact and tested. The highlight on screen is drawn from the same bytes that are sent to the server.
- `src/components/Viewport.tsx`: zoom, pan, shape handles, the before/after split.
- `src/App.tsx`: screens, Apply and polling, versions, keyboard shortcuts.
- The AI key stays in memory, or in `localStorage` only if the user ticks "Remember on this device". It is sent only in the `X-Provider-Key` header to our own server.

**Shortcuts:** R rectangle · O ellipse · B freehand · X add/subtract · Shift square/circle · Alt from centre · arrows nudge (Shift: 10 px) · Enter done · Esc cancel shape · Ctrl+Z / Ctrl+Shift+Z · F fit · [ ] brush size.
