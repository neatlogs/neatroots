import { describe, expect, it } from "vitest";
import { BUILTIN_RULES, CREDENTIAL_KINDS, redactString } from "../src/relay/redact.js";

// What the hosted LLM and the cloud forward keep redacted by default: the built-in rules whose
// kind is a credential.
const credentials = (text: string) => redactString(text, BUILTIN_RULES.filter((r) => CREDENTIAL_KINDS.includes(r.kind)), "llm", []);

describe("a credential given as key=value, not as a JSON field", () => {
  it("redacts a password or client secret in a form body or a query string", () => {
    for (const t of [
      "curl -d 'username=bob&password=hunter2' https://api.example.com/login",
      "POST /login?user=bob&password=hunter2&remember=1",
      "client_secret=s3cr3t-value&grant_type=client_credentials",
      "pwd=hunter2",
    ]) {
      expect(credentials(t), t).toContain("[redacted:password]");
      expect(credentials(t), t).not.toContain("hunter2");
    }
  });

  it("leaves the grant type, short values and prose alone", () => {
    for (const t of ["grant_type=password&scope=read", "the password field is required", '{"password_hint":"ask the admin"}', "pwd=x"]) {
      expect(credentials(t), t).toBe(t);
    }
  });
});
