import type { Request, Response, NextFunction } from 'express';

// Baseline response headers applied by the Express app (including API, HTML,
// and static responses). HSTS starts at one day without includeSubDomains or
// preload so it can be raised gradually once every subdomain is confirmed to
// be HTTPS-only.
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=86400',
  // The landing page, dashboard, and /mcp-check use inline scripts/styles and
  // inline event handlers, and all fetches are same-origin. The policy allows
  // those existing inline assets while blocking external scripts, framing,
  // object embedding, base-tag hijacking, and cross-origin form posts.
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '),
};

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
  next();
}
