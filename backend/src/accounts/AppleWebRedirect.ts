/**
 * Sign in with Apple on Android: Apple's web flow ends with Apple POSTing the
 * result (`application/x-www-form-urlencoded`, `response_mode=form_post`) to
 * our return URL. The server does not sign anyone in here: it hands the
 * result back to the app through its `trainy://auth/apple` deep link, and the
 * app then calls `POST /v1/auth/apple` with the identity token and code, as on
 * iOS.
 *
 * Only `id_token`, `code`, `state` and `error` are passed on. Apple's `user`
 * field (name and email, first sign-in only) is dropped: no name or email is
 * kept, and it should not travel in a URL.
 */
import { z } from 'zod';

export const ANDROID_APPLE_CALLBACK = 'trainy://auth/apple';

const field = (max: number) => z.string().max(max).optional().catch(undefined);

const AppleFormPost = z.object({
  id_token: field(8192),
  code: field(1024),
  state: field(512),
  error: field(200),
});

/** `trainy://auth/apple?…` for what Apple posted; `error=invalid_response` when it is unusable. */
export function androidAppleRedirect(body: unknown): string {
  const parsed = AppleFormPost.safeParse(body ?? {});
  const form = parsed.success ? parsed.data : {};
  const params: Array<[string, string]> = [];
  if (form.error || !form.id_token) {
    params.push(['error', form.error || 'invalid_response']);
  } else {
    params.push(['id_token', form.id_token]);
    if (form.code) params.push(['code', form.code]);
  }
  if (form.state) params.push(['state', form.state]);
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${ANDROID_APPLE_CALLBACK}?${query}`;
}

/** Fastify body parser for Apple's form post: the fields as a plain object (the last of repeated ones). */
export function parseFormBody(body: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(body));
}
