// Why the robot stopped, in Nova's own words. Said by the base station and shown in the companion.
const GO = 'press the small go button on my back.' // not the power button
export const STOPS = {
  stair: 'I stopped at an edge.',
  near: 'Something is in my way.',
  tilt: `I fell over or got picked up. Stand me on the floor and ${GO}`,
  stall: `My wheel is stuck. Please ask a grown-up to check it for hair or string. Then ${GO}`,
  fault: `One of my sensors is not working. Please ask a grown-up to help me. Then ${GO}`,
  power: `My wheels lost their power. Please ask a grown-up to help me. Then ${GO}`,
  restart: `I got mixed up, so I stopped. Please ${GO}`,
  link: 'My brain and my wheels lost touch, so I stopped. Please try again.',
  tag: 'I cannot find your wrist tag. Come closer to me.',
}
// After these the wheels, head, ears and tail all stay off until someone presses the go button.
export const NEEDS_BUTTON = new Set(['tilt', 'stall', 'fault', 'power', 'restart'])
