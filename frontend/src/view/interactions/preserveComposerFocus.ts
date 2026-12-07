export function preserveComposerFocus(event: PointerEvent) {
  if (event.button === 0 && document.activeElement?.matches('[data-composer] textarea')) {
    event.preventDefault()
  }
}
