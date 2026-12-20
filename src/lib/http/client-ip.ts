/**
 * Caller's address for rate limits. The edge in front of Render sets cf-connecting-ip itself; x-forwarded-for can be started
 * by the caller, so it is only the fallback. '' when neither exists (local development).
 */
export function clientIp(request: Request): string {
  return (request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || '').trim().slice(0, 64)
}
