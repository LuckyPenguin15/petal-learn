# Petal · Learn

A free, unlimited, offline-first adaptive Learn app. Import a Quizlet-style set (paste, CSV/TXT, or a link) and study with multiple choice and written questions until every term is mastered. Everything is stored locally in IndexedDB; no account, no server, no paid APIs.

## Run
- Quickest: open `Petal-Learn.html` (single self-contained file) in Chrome, Edge, Firefox or Safari.
- Dev: `npm install && npm run dev`
- Production build: `npm run build` (output in `dist/`, works offline via a service worker when served over http/https)
- Single-file build: `npx vite build -c vite.single.config.ts` (output in `dist-single/index.html`)

## Code map
- `src/lib/engine.ts` adaptive Learn engine (pure functions: createSession, pickNextCard, submitAnswer, overrideCorrect, reconcile)
- `src/lib/grade.ts` answer grading (accents, capitalization, typos, strict/lenient)
- `src/lib/parse.ts` import parsing and separator/language detection
- `src/lib/db.ts` IndexedDB storage
- `src/pages/Learn.tsx` Learn mode UI; `src/pages/Library.tsx` library + import; `src/pages/SetEditor.tsx` editing

## Tests
- `npx tsx qa/engine.test.ts` engine, parser and grading checks
- `qa/flow.mjs`, `qa/settings.mjs`, `qa/offline.mjs` browser end-to-end checks (Playwright + Chrome, dev server on :5173 / preview on :4173)
