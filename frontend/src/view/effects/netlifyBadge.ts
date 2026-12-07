export function removeNetlifyBadge() {
  const badge = document.getElementById('nl-badge-frame')
  if (badge) {
    badge.remove()
    return
  }

  document.querySelector('script[src^="/.netlify/scripts/hud?"]')?.addEventListener('load', () => {
    document.getElementById('nl-badge-frame')?.remove()
  }, { once: true })
}
