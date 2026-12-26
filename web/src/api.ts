const LIMIT_MS = 10_000;

/** An error answer in the shape of the contract, or status 0 if no answer came at all. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Written for the fan, so it can be shown as it is. */
    message: string,
    readonly retryAfterS: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface CallOptions {
  token?: string;
  /** With a body it is a POST, without one a GET. */
  body?: unknown;
}

export type CallApi = (path: string, options?: CallOptions) => Promise<unknown>;

export const callApi: CallApi = async (path, { token, body } = {}) => {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(LIMIT_MS),
    });
  } catch {
    throw new ApiError(0, "no_connection", "No connection. Try again when you are back online.");
  }
  const answer = (await response.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (response.ok && answer !== null) return answer;
  const error = answer?.error;
  if (error === undefined) throw new ApiError(response.status, "unreadable", "The server did not answer properly. Try again.");
  const wait = response.headers.get("retry-after");
  throw new ApiError(response.status, error.code, error.message, wait === null ? null : Number(wait));
};
