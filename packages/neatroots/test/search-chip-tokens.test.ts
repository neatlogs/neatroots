import { describe, expect, it } from "vitest";
import { hasToken, toggleToken } from "../../ui/src/features/search/_libs/token-filter";

// The quick chips compare their token against the search box. `has:` values are case-insensitive
// on the server, so the chip must match `has:PROBLEMS` the same as `has:problems`; an exact
// comparison left the chip inactive and appended a duplicate when it was clicked.
describe("search quick chips", () => {
  it("matches a token whatever case the box has", () => {
    expect(hasToken("has:PROBLEMS", "has:problems")).toBe(true);
    expect(hasToken("has:Problems", "has:problems")).toBe(true);
    expect(hasToken("has:problems", "has:problems")).toBe(true);
  });

  it("does not match a different token", () => {
    expect(hasToken("has:problems status:failed", "has:finding")).toBe(false);
  });

  it("adds the token when the box does not carry it", () => {
    expect(toggleToken("", "has:problems")).toBe("has:problems");
    expect(toggleToken("agent", "has:problems")).toBe("agent has:problems");
  });

  it("removes every case variant instead of appending a duplicate", () => {
    expect(toggleToken("has:PROBLEMS", "has:problems")).toBe("");
    expect(toggleToken("has:PROBLEMS agent", "has:problems")).toBe("agent");
    expect(toggleToken("has:Problems has:problems", "has:problems")).toBe("");
  });
});
