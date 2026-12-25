/** "spell J O H N" -> "John". Lets the user get round a word the recogniser keeps mishearing. */
export function applySpelling(text: string): string {
  const match = text.trim().match(/^spell\s+(.+?)[.!?]*$/i)
  if (!match) return text
  const rest = match[1]
  // Email addresses: the email normaliser already joins the letters.
  if (/@|\b(at|dot)\b/i.test(rest)) return rest
  return rest
    .split(/\bspace\b/i)
    .map((word) => word.replace(/[^a-z']/gi, '').toLowerCase())
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ')
}
