/** True when the text uses the term. Russian words match in any case form:
 * «Покупатель» is used in "уведомить Покупателя". */
export function usesTerm(text: string, term: string): boolean {
  if (text.includes(term)) return true
  if (!/\p{Script=Cyrillic}/u.test(term)) return false
  const lower = text.toLocaleLowerCase()
  const words = term.toLocaleLowerCase().split(/\s+/)
  // "день" turns into "дней", so a short word beside a longer one is no guide.
  const long = words.filter(word => word.length > 4)
  return (long.length ? long : words).every(word => lower.includes(word.length > 5 ? word.slice(0, -2) : word))
}
