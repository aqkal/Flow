/**
 * The one error shape the UI understands.
 *
 * The server raised `HTTPException(status, detail)` and the client turned the
 * response back into this. With both halves in the same process the middle step
 * is gone, but the status codes are kept: the interface already branches on
 * them, and a 409 on a replayed deposit is a different event from a 422 on a
 * number somebody mistyped.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
