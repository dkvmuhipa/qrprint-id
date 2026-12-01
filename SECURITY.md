# Security Policy & Audit Log — Ngeprint (by Gellona Teknologi)

## Audit Log

### 2026-12-01 — Full OWASP Security Audit & Hardening

#### 🟢 Passed Checks
- **Authentication & Sessions (`src/lib/auth.ts`, `src/lib/admin-auth.ts`)**: HMAC-SHA256 signed tokens verified via `crypto.timingSafeEqual`, cookies set with `httpOnly: true`, `sameSite: "lax"`, `secure: true` in production, and fail-closed admin credential verification.
- **Injection & XSS Prevention**: All database access uses Prisma parameterized queries; zero `eval()`, `new Function()`, or `innerHTML` usage; `dangerouslySetInnerHTML` restricted solely to static JSON-LD SEO payloads.
- **Privacy by Design & Anti-IDOR (`src/app/api/jobs/[id]/file/route.ts`)**: Strict `shopId` ownership check, cashier blocked (`403`) from accessing self-service print files (Print Agent only), plus `Content-Security-Policy: sandbox`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.
- **Midtrans Webhook Verification (`src/app/api/webhooks/midtrans/route.ts`)**: Validates `signature_key` before modifying subscription invoices or print jobs.

#### 🔴 Remediated Issues (Fixed on 2026-12-01)
1. **CamScanner Camera Blocked by `Permissions-Policy`** (`next.config.ts`): Updated `Permissions-Policy` from `camera=()` to `camera=(self), microphone=(), geolocation=(self)` so the built-in `/tools` CamScanner works while blocking third-party iframes.
2. **SSRF Redirect Bypass in Google Maps Resolver** (`src/lib/maps-url-resolver.ts`): Replaced `redirect: "follow"` with manual redirect handling (`redirect: "manual"`, max 5 hops) validating every hop's protocol and hostname against `ALLOWED_MAPS_HOSTS`.
3. **QRIS Webhook Race Condition & Key Comparison** (`src/app/api/webhooks/qris-notification/route.ts`): Added rate limiting (`60 req/min`), constant-time secret comparison (`crypto.timingSafeEqual`), and atomic conditional `updateMany` claims for both SaaS invoices (`status: "PENDING"`) and partner PrintJobs (`paymentStatus: "PENDING"`).
4. **Login Account Enumeration** (`src/app/api/auth/login/route.ts`): Unified error message (`"Kode toko/email atau kata sandi salah."`) for unknown accounts and wrong passwords.
5. **Rate-Limit Client IP Header Trust** (`src/lib/rate-limit.ts`): Prioritized trusted reverse-proxy `x-real-ip` before `cf-connecting-ip` and `x-forwarded-for`.

#### 🟡 Known Warnings / Scheduled Maintenance
- **Transitive `prisma` CLI Dependencies (`npm audit --omit=dev`)**: 4 high-severity advisories (`deepmerge-ts <8.0.0`, `effect <=3.22.0`) via `@prisma/config` (CLI/build tooling, not runtime query path). Scheduled for the next major `prisma@7.x` upgrade window.

## Reporting a Vulnerability

If you discover a security vulnerability in Ngeprint, please report it privately to **gellonaindonesia@gmail.com** instead of opening a public issue.
