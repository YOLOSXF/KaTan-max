import { reactive } from 'vue'
import type { BuildKind } from '../../state/gameView'
import type { BuildArtKey } from './buildArt'

// Phase 4 T8: the one build cost-card preview state and its timers/listeners.
// The classic page has no preview writer or global long-press listeners any
// more; BuildButton queues a preview for the button under the pointer/focus
// and the single BuildPreview (mounted in #buildCardPreview outside #game)
// renders it and places it with the original above-the-dock geometry.
//
// Delays/thresholds (unchanged from the classic page):
//   - desktop hover and keyboard focus-visible: 140ms
//   - touch long-press: 480ms; pointer movement beyond 10 CSS px cancels
//   - pointercancel and window scroll cancel a pending press/preview
//   - releasing the same button after a shown long-press suppresses its
//     synthetic click for 700ms
//   - a mode switch, window resize, settlement open or action-bar unmount hides it

export type PreviewShowReason = 'hover' | 'focus' | 'longpress'

export const PREVIEW_HOVER_DELAY_MS = 140
export const PREVIEW_LONGPRESS_MS = 480
export const PREVIEW_MOVE_THRESHOLD_PX = 10
export const PREVIEW_CLICK_SUPPRESS_MS = 700

export interface PreviewState {
  visible: boolean
  kind: BuildKind | null
  cost: string
  /** The settlement sheet (or any top layer) is open: never preview under it. */
  suspended: boolean
}

export const buildPreview = reactive<PreviewState>({
  visible: false, kind: null, cost: '', suspended: false,
})

interface PreviewHandle {
  show(kind: BuildArtKey, cost: string): void
  hide(): void
}

let active: PreviewHandle | null = null

/** Registered by the mounted BuildPreview.vue; the controller calls show/hide. */
export function attachBuildPreview(handle: PreviewHandle): () => void {
  active = handle
  if (buildPreview.visible && buildPreview.kind) handle.show(buildPreview.kind, buildPreview.cost)
  return () => {
    if (active === handle) active = null
    hideBuildPreview()
  }
}

export function showBuildPreview(kind: BuildKind, cost: string) {
  buildPreview.kind = kind
  buildPreview.cost = cost
  buildPreview.visible = true
  active?.show(kind, cost)
}

export function hideBuildPreview() {
  if (!buildPreview.visible && buildPreview.kind === null) return
  buildPreview.visible = false
  buildPreview.kind = null
  active?.hide()
}

export function suspendBuildPreview(suspended: boolean) {
  buildPreview.suspended = suspended
  if (suspended) hideBuildPreview()
}

/** Kept in sync by ActionBar: the footer build buttons are mounted/visible. */
let barMounted = false
export function markActionBarMounted(mounted: boolean) {
  barMounted = mounted
  if (!mounted) hideBuildPreview()
}
export function actionBarMounted(): boolean { return barMounted }

/** A non-reactive controller for timers and the long-press suppression window. */
export function createBuildPreviewController() {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: { token: number; kind: BuildKind; cost: string } | null = null
  // The long press that is currently showing (its button suppresses the same
  // button's synthetic click after release, within 700ms).
  let pressed: { key: string; releaseKey?: string } | null = null
  let suppressed: { key: string; until: number } | null = null
  let token = 0

  const clearTimer = () => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined }
    pending = null
  }

  function queue(kind: BuildKind, cost: string, delay: number, pressKey?: string) {
    if (buildPreview.suspended) return
    if (buildPreview.visible && buildPreview.kind === kind && pressed !== null) return
    clearTimer()
    const next = { token: ++token, kind, cost }
    pending = next
    timer = setTimeout(() => {
      timer = undefined
      if (pending !== next) return
      pending = null
      pressed = pressKey === undefined ? null : { key: pressKey, releaseKey: pressKey }
      showBuildPreview(kind, cost)
    }, delay)
  }

  // The shown long press that was interrupted (scroll/resize) keeps its own
  // suppression window: releasing the finger after the card hid must not turn
  // the release into an activation of the build button.
  const armSuppression = (key: string) => {
    if (suppressed && suppressed.key === key && Date.now() < suppressed.until) return
    suppressed = { key, until: Date.now() + PREVIEW_CLICK_SUPPRESS_MS }
  }
  void armSuppression

  return {
    /** Desktop mouse hover or keyboard focus-visible: 140ms delay. */
    queueHover(kind: BuildKind, cost: string) { queue(kind, cost, PREVIEW_HOVER_DELAY_MS) },
    /**
     * Touch long-press start: shows after 480ms unless cancelled by movement
     * beyond 10 CSS px, pointercancel, scroll, resize or unmount. `pressKey`
     * identifies the button whose synthetic click is suppressed for 700ms after
     * the long press is shown. A pointercancel from the pointer stream calls
     * `queueHover`/`leave` only (cancelling hides without arming suppression).
     */
    startPress(kind: BuildKind, cost: string, pressKey: string) { queue(kind, cost, PREVIEW_LONGPRESS_MS, pressKey) },
    /** Pointer moved while pressing: cancel the pending preview once past 10 CSS px. */
    pressMoved(distance: number) {
      if (distance <= PREVIEW_MOVE_THRESHOLD_PX) return
      clearTimer()
      pressed = null
      if (!suppressed) hideBuildPreview()
    },
    /** Pointer released: arm the synthetic-click suppression for a shown long press. */
    release(pressKey?: string) {
      clearTimer()
      if (!pressed || !pressed.releaseKey) return
      const key = pressed.releaseKey
      if (pressKey !== undefined && pressKey !== key) return
      suppressed = { key, until: Date.now() + PREVIEW_CLICK_SUPPRESS_MS }
      pressed.releaseKey = undefined
    },
    /**
     * True when a click on `pressKey` is the synthetic click of a long press
     * (same button, within 700ms). The window is consumed by the first such
     * click (the release's own synthetic click), exactly like the classic
     * global long-press handler; a later deliberate tap works again. The
     * release itself arms the window (`release`); the shown long press keeps
     * an already armed window when a scroll/resize hides the card.
     */
    shouldSuppressClick(pressKey: string): boolean {
      if (!suppressed || suppressed.key !== pressKey) return false
      if (Date.now() >= suppressed.until) { suppressed = null; return false }
      suppressed = null
      return true
    },
    /** Scroll: cancel the pending preview and hide the card; a shown touch long press keeps its 700ms release window. */
    scrollAway() {
      clearTimer()
      if (pressed?.releaseKey) armSuppression(pressed.releaseKey)
      hideBuildPreview()
    },
    /** pointerout/focusout/blur leave: cancel the pending preview and hide a shown one.
     * A shown touch long press keeps its release window (the hidden card leaves
     * `pressed.releaseKey` armed), exactly like the classic preview did. */
    leave() { clearTimer(); hideBuildPreview() },
    /** Escape: only hides the preview; a shown touch long press still suppresses its click. */
    hide() { clearTimer(); hideBuildPreview() },
    /** Mode switch, resize, settlement open, action-bar unmount: cancel everything
     * (a shown touch long press that was interrupted still suppresses its release click). */
    cancel() {
      clearTimer()
      if (pressed?.releaseKey) armSuppression(pressed.releaseKey)
      pressed = null
      hideBuildPreview()
    },
    pending: () => pending,
    isPressed: () => pressed,
    isVisible: () => buildPreview.visible,
  }
}

let pageController: ReturnType<typeof createBuildPreviewController> | null = null

/**
 * The one page-level controller (created by ActionBar once the build buttons
 * exist). It owns the 700ms synthetic-click suppression; the classic
 * window.isBuildLongPressClick forward answers from it.
 */
export function installBuildPreviewController(): ReturnType<typeof createBuildPreviewController> {
  if (pageController) return pageController
  const controller = createBuildPreviewController()
  pageController = controller
  return controller
}

export function disposeBuildPreviewController(next?: ReturnType<typeof createBuildPreviewController>): void {
  if (pageController && (!next || pageController === next)) {
    pageController.cancel()
    pageController = null
  }
}

/** Classic compatibility forward: should this click on this build button be swallowed? */
export function isBuildLongPressClick(el: Element | null | undefined): boolean {
  if (!pageController || !el) return false
  const button = el.closest?.('.build-btn') as HTMLElement | null | undefined
  const key = button?.dataset.build
  if (!key) return false
  return pageController.shouldSuppressClick(key)
}
