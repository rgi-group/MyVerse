// Why the robot stopped, in Nova's own words. Said by the base station and shown in the companion.
const AGAIN = 'switch me off with my power button, count to ten, and switch me on again.'
export const STOPS = {
  stair: 'I stopped at an edge.',
  near: 'Something is in my way.',
  tilt: `I fell over or got picked up. Stand me on the floor. Then ${AGAIN}`,
  stall: 'My wheel is stuck. Please ask a grown-up to switch me off with my power button, check for hair or string, count to ten, and switch me on again.',
  fault: `One of my sensors is not working. Please ask a grown-up to help me. Then ${AGAIN}`,
  power: `My wheels lost their power. Please ask a grown-up to help me. Then ${AGAIN}`,
  restart: `I got mixed up, so I stopped. Please ${AGAIN}`,
  link: 'My brain and my wheels lost touch, so I stopped. Please try again.',
  tag: 'I cannot find your wrist tag. Come closer to me.',
}
// After these the wheels, head, ears and tail all stay off until the power button is switched off and on.
export const NEEDS_POWER_OFF = new Set(['tilt', 'stall', 'fault', 'power', 'restart'])
