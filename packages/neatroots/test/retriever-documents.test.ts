import { describe, expect, it } from "vitest";
import { buildView } from "../src/semantics/view.js";
import { hex, s, span } from "./helpers.js";

// Retrievers write their documents as indexed attributes (`neatlogs.retriever.documents.{i}.content`)
// from the orchestration decorator, supermemory and the langchain integration. The view only read a
// serialized blob under the bare key and OpenInference's prefix, so those spans showed an empty list
// in the span sheet while the documents sat in the attributes.
function retriever(attrs: ReturnType<typeof s>[]) {
  return buildView(span({ traceId: hex(16), name: "search", kind: "RETRIEVER", attrs: [s("neatlogs.span.kind", "RETRIEVER"), ...attrs] }), []);
}

describe("RETRIEVER documents in the span view", () => {
  it("reads our own indexed document attributes", () => {
    const v = retriever([
      s("neatlogs.retriever.query", "billing lock"),
      s("neatlogs.retriever.document_count", 2),
      s("neatlogs.retriever.documents.0.id", "doc-a"),
      s("neatlogs.retriever.documents.0.content", "the lock is org level"),
      s("neatlogs.retriever.documents.0.score", 0.82),
      s("neatlogs.retriever.documents.1.id", "doc-b"),
      s("neatlogs.retriever.documents.1.content", "jobs never start"),
    ]);
    expect(v.input).toBe("billing lock");
    const docs = v.output as Record<string, unknown>[];
    expect(docs).toHaveLength(2);
    expect(docs[0]).toEqual({ id: "doc-a", content: "the lock is org level", score: 0.82 });
    expect(docs[1]).toEqual({ id: "doc-b", content: "jobs never start" });
  });

  it("still reads OpenInference's retrieval.documents prefix", () => {
    const v = retriever([
      s("retrieval.documents.0.document.id", "d1"),
      s("retrieval.documents.0.document.content", "one"),
    ]);
    const docs = v.output as Record<string, unknown>[];
    expect(docs).toHaveLength(1);
    expect(docs[0]).toEqual({ document: { id: "d1", content: "one" } });
  });

  it("keeps dspy's serialized documents blob working", () => {
    const v = retriever([s("neatlogs.retriever.documents", '[{"content":"a"},{"content":"b"}]')]);
    expect(v.output).toEqual([{ content: "a" }, { content: "b" }]);
  });

  it("leaves a retriever with no documents as an empty list", () => {
    expect(retriever([s("neatlogs.retriever.query", "nothing found")]).output).toEqual([]);
  });
});
