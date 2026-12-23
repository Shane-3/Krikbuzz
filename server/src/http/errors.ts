/** An error a client caused, or may be told about. Anything else becomes a 500 with no detail. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Every error has this shape (REQUIREMENTS.md section 1). */
export function errorBody(code: string, message: string): { error: { code: string; message: string } } {
  return { error: { code, message } };
}

/** The errors express.json raises carry a `type`; they are the client's fault, not ours. */
export function toHttpError(error: unknown): HttpError | null {
  if (error instanceof HttpError) return error;
  if (typeof error === "object" && error !== null && "type" in error) {
    if (error.type === "entity.too.large") return new HttpError(413, "too_large", "The request body is over 10 KB.");
    if (error.type === "entity.parse.failed") return new HttpError(400, "invalid_json", "The request body is not valid JSON.");
  }
  return null;
}
