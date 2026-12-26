# Phase 2: Typed Session and Vue Game Panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to execute and review each deliverable.

**Goal:** Extract browser communication and canonical game/session state, then migrate player cards, the hand tray and settlement to real Vue + TypeScript components while preserving all existing rules, rendering and deployment behavior.

**Architecture:** A typed session client owns sockets, identity, reconnect and disposal. A small Vue state module owns the serialized game snapshot and separate presentation state. Legacy Canvas, dice, trades and development cards consume a narrow compatibility bridge; the requested panels are exclusively Vue-owned. Node + ws, engine and AI stay unchanged.

**Tech Stack:** Existing Vue 3, TypeScript, Vite, esbuild, node:test and Chrome/CDP. No new production dependencies.

## Global Constraints

- Work in /data01/shenxf/KaTan-Max; leave /data01/shenxf/KaTan unchanged.
- Preserve game/engine.js, game/map-layouts.js, game/bot-scheduling.js, bot.js, bots/ and config.js byte-for-byte.
- Production remains one Node.js + ws service with ws as the only production dependency. No router, store library, UI framework, database or new test dependency.
- Preserve server authority, own-hand privacy, player/watcher credential separation, protocol messages, fatal-session behavior, action deadlines, Bot progress, all maps, mouse/touch/keyboard behavior, reduced-motion and resource/dice animations.
- Keep current LAN service and dist/client unchanged during implementation; build/test in isolated /tmp snapshots. Only replace actual deployment after all checks, and do not clear an active in-memory game without user agreement.
- Keep original browser assertions. Fixture setup may use valid typed state or async Vue rendering, but do not remove behavioral, privacy, animation, focus or visual assertions.
- Do not claim the remaining Canvas/trade/development-card/dice code has been fully migrated.

## Task 1: Typed communication, session and canonical state

**Files:** Create frontend/transport/session.ts, frontend/state/game.ts, frontend/types/game.ts and a focused frontend/bridge/legacy.ts if needed. Modify frontend/main.ts, frontend/legacy/game.js, frontend/types/protocol.ts, frontend/state/lobby.ts; create test/frontend-session.test.js and test helper using already-installed esbuild to load TS in node:test.

**Interfaces:** main.ts constructs the typed application session before loading the classic scripts, but starts restoration only after the Canvas module is ready. A single session owns native WebSocket, URL creation, role-specific storage keys, reconnect timer and online/visibility listeners. state/game.ts exports the canonical serialized snapshot, public room, connection and separate UI/presentation state with explicit update methods. Legacy globals that retained code/tests need are forwarding properties or tiny facade functions, never a second network implementation or a second authoritative snapshot. Task 1 report must name the final exports and bridge methods so Task 2 can use them.

- [x] Add focused tests covering session restore with the original player/watcher token, stale-socket messages and close events, reconnect backoff, 4001/fatal error retry suppression, malformed message handling and disposal of socket/listeners/timers. Exercise actual TS logic with fake sockets/platform; no external service calls.
- [x] Define a discriminated ClientMessage/ServerMessage union, GameAction and serialized GameSnapshot including public/private-per-view player fields, map geometry, timers, production, offers, result and Bot progress. Use precise interfaces rather than any payload wrappers. These types describe the existing server projection; the server remains the privacy boundary.
- [x] Move all socket lifecycle, token storage and reconnect ownership from legacy/game.js into the TS session client, with a typed message callback and explicit start/dispose. Prevent callbacks from superseded sockets changing state, credentials, status or retries. Defer initial restoration to board readiness.
- [x] Move snapshot/room/connection state into the TS module. Keep presentation-only counters separate from server resource truth. The bridge keeps existing board/remaining game code functional, with no duplicate transport or independent S/currentRoom state.
- [x] Keep existing classic send/connect/render helpers only as forwarding compatibility adapters; route create/join/role change/leave/refresh and action messages through the typed client. Preserve same-origin ws/wss behavior and duplicate-tab protections.
- [x] Strict typecheck; build only in a /tmp snapshot; run focused tests and existing network/unit regression. Record verification and migration boundaries in /tmp/katan-phase2-task1-report.md, commit only owned code/tests.

## Task 2: Vue player panel, hand tray and settlement

**Files:** Create frontend/components/game/PlayerPanel.vue, HandTray.vue, SettlementView.vue and focused shared components/helpers; create frontend/state/presentation.ts and settlement controller only if responsibilities warrant. Modify frontend/main.ts, frontend/legacy/game.js, frontend/types/game.ts and root index.html. Minimal board compatibility changes are allowed without drawing/geometry changes. Add committed browser regressions using the existing CDP harness. Do not add dependencies.

**Interfaces:** Consume the Task 1 canonical snapshot/session exports, and separate presentation-derived resource counts. Vue exclusively owns #playerCards descendants, #handTray and #result descendants. The retained controller publishes presentation updates and calls explicit result operations. Outbound actions call typed session send; compatibility event forwarding must keep original tests and inline remaining actions working. Mounted panel apps share the same typed stores and are initialized once after DOM and bridge readiness.

- [x] Port player cards with actual Vue bindings: active actor pinned first, stable player keys, FLIP-style reorder animation, spectator/own badges, AI difficulty, scoring track, inventory and all statistics; retain IDs, classes, titles and responsive structure.
- [x] Port hand tray with actual Vue bindings: own resource amounts and development cards only, spectator message, image fallbacks, card hover behavior and open-development-card action. Preserve delayed resource arrivals and target pulses: update Vue presentation state, never innerHTML/textContent in owned subtrees.
- [x] Port settlement into Vue templates and typed UI state: exact champion/ties/score breakdown/statistics, personal/spectator view, details expansion, host restart pending/error behavior, reopening, one-auto-open-per-game, modal exclusion, game.inert, Escape/Tab focus trap and focus return, mobile fit, next-game/reset behavior. Preserve SVG trophy as a component rather than v-html.
- [x] Remove superseded legacy player/hand/result rendering and their owned event handlers. Compatibility functions may delegate to controllers, but must not keep alternate HTML renderers. Keep game snapshot and result-open/detail/pending state separate.
- [x] Add targeted browser assertions proving Vue ownership, authoritative resource amounts versus animation presentation, live player ordering/updates, spectator privacy and result lifecycle. Preserve all existing settlement/animation/multi-viewport assertions. Test fixture changes must preserve semantics.
- [x] Strict typecheck; build/test only in /tmp. Run complete browser suites on the isolated compiled client. Record report /tmp/katan-phase2-task2-report.md, commit owned component/state/integration and test changes.

## Task 3: Whole-project regression, release and live handoff

**Files:** Update docs/REFACTOR.md, docs/VALIDATION.md, README.md and CI only as actual new test commands require. Update packaging probes only if output shape changes, retaining real artifact verification. Do not remove current classic script checks while they remain emitted.

- [x] Verify Task 1 then Task 2 with independent task review, fix important findings and record progress. Request whole-branch review after integration.
- [x] Take a clean isolated source snapshot with local node_modules link; run typecheck, complete npm test, main UI, settlement UI, timer UI and added tests. Generate SEA and minimal release in that snapshot, npm ci --omit=dev for release and run both actual artifact smokes. Record counts and bytes honestly.
- [x] Verify frozen core files and original checkout unchanged. Compare final checked source hashes with target source; stage/copy verified compiled client/release/SEA into target only after tests. Prefer frontend-only handoff because the Node backend is unchanged: publish verified hashed assets first and index.html last, retain previous hashed files for in-flight old clients, and keep the existing server and in-memory rooms alive. Check LAN HTTP/API and compiled assets. Restart at 0.0.0.0:8787 only if backend runtime changes require it; if occupied rooms exist, request a safe switch window after code is ready.
- [x] Update phase-2 validation, migration scope, resource/dependency sizes and remaining legacy code. Preserve prior validation history. Commit reviewed work, keep independent branch and provide the LAN address and test evidence.
