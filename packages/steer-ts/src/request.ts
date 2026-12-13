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
    return new SteeredRequest(this.request.then(({ value }) => ({
      value: (value as ResponseRequest)._thenUnwrap(transform),
    })));
  }

  asResponse(): Promise<Response> {
    return this.request.then(async ({ value }) => {
      const v = value as ResponseRequest;
      // Same composition guard as _thenUnwrap and withResponse: a plain-promise inner (the
      // documented neatlogs+steer double-wrap) has no APIPromise surface, so there is no
      // upstream Response to hand back. Build one from the resolved data instead of throwing;
      // the upstream status and headers are not recoverable from a plain promise.
      if (v == null || typeof v.asResponse !== "function") {
        return new Response(JSON.stringify(await (v as unknown)), { status: 200, headers: { "content-type": "application/json" } });
      }
      return v.asResponse();
    });
  }

  withResponse(): Promise<unknown> {
    return this.request.then(({ value }) => (value as ResponseRequest).withResponse());
  }
}
