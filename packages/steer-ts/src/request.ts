interface ResponseRequest {
  asResponse(): Promise<Response>;
  withResponse(): Promise<unknown>;
  _thenUnwrap<T>(transform: (data: unknown, props: unknown) => T): unknown;
}

/** Wait for guidance without assimilating the SDK promise or consuming its response body. */
export class SteeredRequest extends Promise<unknown> {
  private parsed?: Promise<unknown>;

  constructor(private readonly request: Promise<{ value: unknown }>) {
    super((resolve) => resolve(undefined));
  }

  private parse(): Promise<unknown> {
    return (this.parsed ??= this.request.then(({ value }) => value));
  }

  override then<T = unknown, U = never>(
    fulfilled?: ((value: unknown) => T | PromiseLike<T>) | null,
    rejected?: ((reason: unknown) => U | PromiseLike<U>) | null,
  ): Promise<T | U> {
    return this.parse().then(fulfilled, rejected);
  }

  override catch<T = never>(rejected?: ((reason: unknown) => T | PromiseLike<T>) | null): Promise<unknown | T> {
    return this.parse().catch(rejected);
  }

  override finally(settled?: (() => void) | null): Promise<unknown> {
    return this.parse().finally(settled);
  }

  _thenUnwrap<T>(transform: (data: unknown, props: unknown) => T): SteeredRequest {
    return new SteeredRequest(this.request.then(async ({ value }) => {
      const v = value as ResponseRequest;
      // When the inner value comes from a plain-promise wrapper (e.g. neatlogs.wrapOpenAI in
      // the documented neatlogs+steer double-wrap), it has no _thenUnwrap.  Apply the transform
      // directly to the awaited value so parse() works through the composition.  The SDK's props
      // (request options, response) aren't available on this path, so transform gets an empty object.
      if (v == null || typeof v._thenUnwrap !== "function") return { value: transform(await (v as unknown), {}) };
      return { value: v._thenUnwrap(transform) };
    }));
  }

  asResponse(): Promise<Response> {
    return this.request.then(({ value }) => {
      const v = value as ResponseRequest;
      // A plain-promise wrapper has already parsed the response, so there is none to return.
      if (v == null || typeof v.asResponse !== "function") {
        throw new Error("asResponse() isn't available: the wrapped client returned a plain promise instead of an SDK request");
      }
      return v.asResponse();
    });
  }

  withResponse(): Promise<unknown> {
    return this.request.then(async ({ value }) => {
      const v = value as ResponseRequest;
      // Same composition guard: if the inner value has no withResponse (e.g. when neatlogs
      // wraps the client first), return a minimal shape so stream().finalMessage() works.
      if (v == null || typeof v.withResponse !== "function") return { data: await (v as unknown), response: undefined };
      return v.withResponse();
    });
  }
}
