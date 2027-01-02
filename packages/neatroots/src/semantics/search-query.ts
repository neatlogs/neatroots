/** Split a run query into filters and text while keeping the original spelling of each token. */
export function searchTokens(query: string) {
  return Array.from(query.matchAll(/(\w+):("([^"]*)"|\S+)|"([^"]*)"|(\S+)/g),
    ([raw, key, value, quotedValue, quotedText, text]) => ({
      raw,
      filter: key ? { key: key.toLowerCase(), value: quotedValue ?? value } : undefined,
      text: key ? raw : (quotedText ?? text),
    }),
  );
}

const HAS = new Map<string, "problems" | "finding">([
  ["problem", "problems"],
  ["problems", "problems"],
  ["finding", "finding"],
  ["findings", "finding"],
]);

/** `problems` matches open problems; `finding` matches any finding, open or resolved. */
export function normalizeHas(value: string | undefined) {
  return value === undefined ? undefined : HAS.get(value.toLowerCase());
}
