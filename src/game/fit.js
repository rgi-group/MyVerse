// Small screens: Nova sits under the title however many lines it takes, and the white panel can be
// put away to see the world. Sizes are measured here and handed to the style sheet.
export const foldWords = (folded) => (folded ? { text: 'Show', label: 'Show the panel again' } : { text: 'Hide', label: 'Hide the panel to see more' })

export function fitScreen(doc = document) {
  const root = doc.documentElement, body = doc.body, head = doc.querySelector('header'), fold = doc.getElementById('fold')
  const panels = ['card', 'tools'].map((id) => doc.getElementById(id))
  const folded = () => body.dataset.fold != null
  function measure() {
    const open = panels.find((p) => !p.hidden)
    root.style.setProperty('--head', `${head.offsetHeight}px`)
    root.style.setProperty('--panel', `${folded() ? 0 : open?.offsetHeight ?? 0}px`)
    if (fold.hidden !== !open) fold.hidden = !open
    const words = foldWords(folded())
    fold.textContent = words.text
    fold.setAttribute('aria-label', words.label)
    fold.setAttribute('aria-expanded', String(!folded()))
  }
  fold.onclick = () => { if (folded()) delete body.dataset.fold; else body.dataset.fold = ''; measure() }
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(measure); for (const el of [head, ...panels]) ro.observe(el) }
  new MutationObserver((changes) => {
    // A new place brings its panel back, so nobody is left looking for it.
    if (changes.some((c) => c.target === body && c.attributeName === 'data-view')) delete body.dataset.fold
    if (changes.some((c) => c.target !== fold)) measure()
  }).observe(body, { attributes: true, attributeFilter: ['data-view', 'hidden'], subtree: true })
  addEventListener('resize', measure)
  measure()
}
