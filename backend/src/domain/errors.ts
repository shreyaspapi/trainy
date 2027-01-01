/** Error codes of the HTTP contract. */
export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'not_found'
  | 'not_running'
  | 'conflict'
  | 'rate_limited'
  | 'upstream_unavailable'
  | 'internal';

const HTTP_STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  not_found: 404,
  not_running: 404,
  conflict: 409,
  rate_limited: 429,
  upstream_unavailable: 503,
  internal: 500,
};

/**
 * Base class of every expected failure. `message` is a plain sentence that is
 * safe to show to an app user: no upstream details, no secrets, no full PNRs.
 */
export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }

  get httpStatus(): number {
    return HTTP_STATUS[this.code];
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('bad_request', message, options);
  }
}

/** Missing, unknown or expired sign-in, or an Apple token that does not check out. */
export class UnauthorizedError extends AppError {
  constructor(message = 'Please sign in again.', options?: { cause?: unknown }) {
    super('unauthorized', message, options);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('not_found', message, options);
  }
}

/**
 * The train exists but does not leave on the date asked for. Its own code so
 * the app keeps a saved date instead of moving to another run.
 */
export class NotRunningError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('not_running', message, options);
  }
}

/** What the request would replace changed since the client read it (a backup saved by another phone). */
export class ConflictError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('conflict', message, options);
  }
}

/** The upstream quota (ours or the provider's) is exhausted. */
export class RateLimitedError extends AppError {
  constructor(message = 'The rail data quota is used up for now. Please try again later.', options?: { cause?: unknown }) {
    super('rate_limited', message, options);
  }
}

/** The upstream provider failed, timed out or answered with something we cannot read. */
export class UpstreamUnavailableError extends AppError {
  constructor(message = 'The rail data provider is not responding right now.', options?: { cause?: unknown }) {
    super('upstream_unavailable', message, options);
  }
}

/**
 * The provider refused us as a customer: bad or revoked key, no credits left,
 * account blocked (401/402/403, or a 429 that says the quota is gone). Asking
 * again soon will not help, so the router opens that provider's circuit for
 * `retryAfterMs` and moves on to the next provider.
 */
export class ProviderBlockedError extends UpstreamUnavailableError {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number, options?: { cause?: unknown }) {
    super('The rail data provider is not accepting our requests right now.', options);
    this.retryAfterMs = Math.max(0, retryAfterMs);
  }
}

/**
 * The provider cannot answer this kind of question at all (e.g. it has no
 * track geometry). The router skips it without counting a failure.
 */
export class UnsupportedCapabilityError extends UpstreamUnavailableError {
  constructor(message = 'That information is not available from the rail data provider.', options?: { cause?: unknown }) {
    super(message, options);
  }
}

export function httpStatusFor(code: ErrorCode): number {
  return HTTP_STATUS[code];
}
