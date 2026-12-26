// Both docks keep their original layout while the item under the mouse lifts.
export function bindDockHover(dock: HTMLElement, selector: string) {
  const items = () => dock.querySelectorAll<HTMLElement>(selector)
  const reset = () => items().forEach(item => {
    item.style.removeProperty('--dock-scale')
    item.style.removeProperty('--dock-lift')
  })
  function move(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion:reduce)').matches) return reset()
    for (const item of items()) {
      const box = item.getBoundingClientRect()
      const proximity = Math.max(0, 1 - Math.abs(event.clientX - box.x - box.width / 2) / 125)
      item.style.setProperty('--dock-scale', String(1 + proximity * .075))
      item.style.setProperty('--dock-lift', `${-proximity * 6}px`)
    }
  }
  dock.addEventListener('pointermove', move)
  dock.addEventListener('pointerleave', reset)
  dock.addEventListener('focusout', reset)
  return () => {
    dock.removeEventListener('pointermove', move)
    dock.removeEventListener('pointerleave', reset)
    dock.removeEventListener('focusout', reset)
  }
}
