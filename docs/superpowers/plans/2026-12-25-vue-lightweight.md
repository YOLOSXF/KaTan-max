# KaTan-Max Lightweight Vue Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement the independent deliverables with review.

**Goal:** Refactor the independent KaTan-Max copy to Vue 3 + TypeScript + Vite while preserving all game rules, UI behavior and Node.js + ws single-service production deployment.

**Architecture:** Vue owns the lobby, room controls and roster through typed reactive state and a narrow compatibility adapter. The existing game UI, animations and Canvas renderer remain a working transitional layer, split by responsibility, with no duplicate rendering ownership. Node serves compiled frontend assets and the unchanged WebSocket protocol and authoritative game engine.

**Tech Stack:** Vue 3, TypeScript, Vite, Node.js >=22, ws, node:test, existing Chrome/CDP UI tests.

## Global Constraints

- Work only in /data01/shenxf/KaTan-Max; preserve /data01/shenxf/KaTan unchanged.
- Preserve all existing features, game rules, message formats, hidden-hand filtering, timers, bot fallback, keyboard and touch behavior.
- Keep production as one Node.js + ws process; frontend build tools are development dependencies.
- No database, router, global state library, UI library, microservices or external AI requests required for tests.
- Preserve game/engine.js, game/map-layouts.js, bot.js and bots/ behavior exactly.
- Keep the original browser assertions. Compatibility between the typed Vue lobby and the transitional game must not weaken coverage.
- Release artifacts exclude .env, .git, node_modules, tests, docs and ui design sources. Preserve AGPL license.

## Task 1: Vue frontend and typed compatibility boundary

**Files:** Create frontend/main.ts, frontend/App.vue, frontend/components/LobbyView.vue, frontend/components/RoomView.vue, frontend/state/lobby.ts, frontend/types/protocol.ts, frontend/legacy/*; modify package.json, package-lock.json, index.html, tsconfig.json, vite.config.ts; relocate public/app.js and public/style.css.

**Interfaces:** Vite root is project root, publicDir is public; frontend output is dist/client. The Node server serves dist/client. Production keeps /api and /ws on the same origin. A typed window adapter receives public room snapshots/catalog data and delegates user commands to the existing send/connect logic. Original globals required by retained inline game handlers and browser regression tests remain available in the transitional classic scripts. Vue does not update descendants owned by game rendering.

- [ ] Install Vue runtime plus Vite, @vitejs/plugin-vue, TypeScript and vue-tsc development tooling; add build:client, typecheck and dev:client scripts. Keep npm start as node server.js.
- [ ] Move actual lobby/room rendering, roster and form event handling to Vue single-file components with typed props/state/actions. Preserve all IDs, CSS classes, labels, disabled explanations, AI settings and role changes. Use Vue event handlers and interpolation for migrated content, not v-html wrappers around legacy rendering.
- [ ] Replace legacy lobby DOM rendering/listeners with the narrow adapter. Initialize classic game scripts only after Vue mounts and DOM is ready; preserve their global compatibility and normal reconnect startup. Split Canvas code from the remaining game controller without behavior changes.
- [ ] Define public room/settings/catalog/listing types and the frontend adapter contract, with no server credentials or hidden game state. Type-check new TS/SFC code strictly; document the remaining JavaScript boundary honestly.
- [ ] Build and type-check. Run existing UI regression against compiled assets; add focused browser coverage for Vue-owned nickname, room list, roster and settings behaviors where existing assertions do not cover them.
- [ ] Report exact migration scope, verification and remaining transitional code; commit only owned frontend/config changes.

## Task 2: Single-service production assets and packaging

**Files:** Create server/static.js, scripts/release.mjs, test/static-assets.test.js; modify server.js, scripts/build-sea.mjs and production scripts.

**Interfaces:** createStaticHandler({root, embeddedAssets}) returns (req,res) handler for frontend files; compiled files are under dist/client. APIs and WebSocket logic retain existing behavior. SEA output remains dist/katanpro-<platform>-<arch>, scratch is dist/sea and embedding input is dist/client. npm run build builds client then SEA; npm run release creates dist/katanpro-release containing minimal Node server, authoritative engine/Bots, frontend assets, package metadata, license and .env.example.

- [ ] Add meaningful node:test cases for compiled HTML/JS/assets, content types, safe path handling, GET/HEAD, validators/cache behavior and optional compression. Observe missing capability before implementation.
- [ ] Extract static handling with normalized containment checks, no-store HTML, immutable caching for Vite hashed bundles, revalidation for stable asset names, ETag and gzip for text only. Preserve existing malformed-path rejection and API no-store behavior.
- [ ] Retain SEA disk override semantics and embedded fallback; resolve assets relative to executable or source root as appropriate.
- [ ] Update SEA script to avoid deleting dist/client, embed compiled assets and verify startup/HTML/bundle fetches.
- [ ] Create deterministic allowlisted source-runtime release package; verify it omits design sources and secrets and starts with npm ci --omit=dev.
- [ ] Run existing network/hardening regression plus new asset checks and commit owned backend/build files.

## Task 3: Documentation, integration and review

**Files:** Update README.md, DEPLOY.md, .github/workflows/ci.yml, .gitignore; create docs/REFACTOR.md.

- [ ] Document build/start, single-origin production, optional development Vite proxy, release layout, SEA behavior and actual migrated versus transitional modules. Keep original game rules/help and AI configuration documentation.
- [ ] Update CI to typecheck and build the client before browser regression, retain network/simulation/timer tests, build and smoke-test SEA. Ensure standalone browser scripts cannot silently use the old frontend.
- [ ] Verify source copy independence and unchanged engine/Bot files. Run typecheck, client build, complete npm test, all existing browser suites including action timer, SEA build/smoke and release-only smoke. Record exact results and asset/package sizes.
- [ ] Obtain independent spec and quality review, fix important findings, re-run affected checks, and commit verified integration/docs.
