// A thumb pad for touch screens: hold and slide it to walk, drive or steer. It gives a direction
// only, so it does just what the arrow keys do. x is right, y is forward, each from -1 to 1.
export const stick = { x: 0, y: 0 }

// Where the thumb is, measured from the middle of the pad. Close to the middle is rest.
export function stickPush(dx, dy, radius) {
  const far = Math.hypot(dx, dy)
  if (!(radius > 0) || !(far > radius * 0.22)) return { x: 0, y: 0 }
  const reach = Math.min(far, radius)
  return { x: dx / far * reach / radius, y: -dy / far * reach / radius }
}

export function createStick(pad, doc = document) {
  const knob = pad.firstElementChild
  let finger = null
  const set = (x, y) => {
    stick.x = x
    stick.y = y
    knob.style.transform = `translate(${x * 30}px, ${-y * 30}px)`
  }
  const rest = () => { finger = null; set(0, 0) }
  const move = (e) => {
    if (e.pointerId !== finger) return
    const box = pad.getBoundingClientRect(), push = stickPush(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2, box.width / 2)
    set(push.x, push.y)
  }
  pad.addEventListener('pointerdown', (e) => { finger = e.pointerId; pad.setPointerCapture?.(finger); move(e); e.preventDefault() })
  pad.addEventListener('pointermove', move)
  for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(kind, (e) => { if (e.pointerId === finger) rest() })
  // Leaving the place, or the window, lets go of the pad.
  new MutationObserver(rest).observe(doc.body, { attributes: true, attributeFilter: ['data-view'] })
  addEventListener('blur', rest)
  return rest
}
