// Small rules for the tool panel, kept apart from the page so they can be tested.

// A panel was drawn anew. The focus goes to the button a keyboard player was on, or, when that one
// is gone or can no longer be pressed, to the first button that can. held: the text of the old button.
export const refocus = (buttons, held) => (held == null ? null : buttons.find((b) => b.textContent === held && !b.disabled) ?? buttons.find((b) => !b.disabled) ?? null)

// Nova's look comes from a creature that does not live on this world, so no creature button here
// can take it away again. It may never have been set free at all.
export const strayLook = (look, creatures) => !!look?.genome && !creatures.some((c) => c.genome === look.genome)
