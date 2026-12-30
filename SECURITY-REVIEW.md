# Security Review Summary

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | fak.py | 34, 88, 101 | Guest identities used for voting and skip-voting are client-provided `clientId` values, so a guest can create arbitrary identities and repeatedly alter vote membership. | 9/10 |
| 2 | 🟡 MEDIUM | http_handler.py | 131-134, 807-812 | Rotating an invite does not revoke previous invite secrets because `join_token_previous` remains accepted indefinitely. | 9/10 |
| 3 | 🟡 MEDIUM | http_handler.py | 69-90, 189-209, 1219-1228 | HTML, JSON, and SSE responses do not set frame-blocking or CSP headers, leaving authenticated pages potentially exposed to clickjacking. | 8/10 |

## Positive security properties

- Room passwords use salted Scrypt and `secrets.compare_digest`.
- Persisted room state is encrypted and authenticated with Fernet.
- Host and admin bearer tokens are stored as SHA-256 hashes, not plaintext.
- Authentication cookies are HttpOnly and use Secure/SameSite protections where applicable.
- Legacy plaintext passwords and host tokens are migrated to hashed or encrypted representations.
- Password login attempts have room-scoped brute-force protection.
- YouTube video IDs are regex-validated and external lyric URLs are allowlisted.
- Server-rendered user-controlled fields are generally escaped before use in HTML.

## Recommended actions

1. Bind guest voting and skip-voting identities to server-issued session identities or nonces.
2. Stop accepting previous invite secrets after rotation; use short-lived rejoin cookies or nonces for existing listeners.
3. Add `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`, or an approved same-origin frame policy.
