// The check before the grown-up screen: a sum most young children cannot do in their heads.
// It keeps small hands out; the grown-up PIN inside is what protects the settings.
export function question(random = Math.random) {
  const a = 12 + Math.floor(random() * 8), b = 6 + Math.floor(random() * 4)
  return { words: `${a} × ${b}`, answer: a * b }
}
export const passes = (q, typed) => /^\d{1,4}$/.test(String(typed).trim()) && +String(typed).trim() === q.answer
