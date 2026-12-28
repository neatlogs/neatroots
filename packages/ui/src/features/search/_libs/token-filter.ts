/** A search box's tokens, as the quick chips compare them.
 *
 * `has:` values are case-insensitive everywhere else (`/api/search/runs` lowercases them), so the
 * chips have to match the same way: `has:PROBLEMS` in the box is the `has:problems` chip.
 */
export function hasToken(query: string, token: string): boolean {
  const want = token.toLowerCase();
  return query.split(/\s+/).some((word) => word.toLowerCase() === want);
}

/** Add the token when the box does not carry it in any case; drop every case variant when it does. */
export function toggleToken(query: string, token: string): string {
  const want = token.toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  if (words.some((word) => word.toLowerCase() === want)) {
    return words.filter((word) => word.toLowerCase() !== want).join(" ");
  }
  return [...words, token].join(" ");
}
