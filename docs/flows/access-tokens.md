# Access Token flow

How the native App signs in with a username and password and then calls the API with a bearer token. Covers `access_tokens`. Decision record: ADR-0040. Related: ADR-0032 (the Access Lock is checked on every request).

Last verified: 2026-12-09, against the #655 branch.

Key code: `app/api/auth/token/route.ts`, `src/lib/accessTokens.ts` (`issueAccessToken`, `verifyAccessToken`), `src/lib/auth.ts` (`getSessionUser`), `src/lib/users.ts` (`login`, `trackLoginAttempt`), `src/lib/access.ts` (`hasAccess`).

Signing: HS256 with `ACCESS_TOKEN_SECRET` (falls back to `AUTH_SECRET` while unset or empty; one helper, `accessTokenSecret.ts`, picks it for signing and verifying), issuer `forkful`, audience `forkful-access-token`. The audience keeps these tokens apart from every other use of the secret. Claims: `sub` = user id, `jti` = `access_tokens.id`, `exp` = 30 days. No token secret is stored.

## Issue a token

```mermaid
flowchart TD
    Start(["App posts username and password"]) --> Post["POST /api/auth/token"]
    Post --> Body{"Both are non-empty strings?"}
    Body -->|"No"| R400["400"]
    Body -->|"Yes"| Login["login(): same check as the web login"]
    Login --> Limit{"5 or more failed attempts in the last hour<br/>for this IP or this user? (login_attempts)"}
    Limit -->|"Yes"| R429["429 Too many failed login attempts"]
    Limit -->|"No"| Pw{"Right password?"}
    Pw -->|"No"| Fail["Insert failed login_attempts row"] --> R401["401 Invalid username or password"]
    Pw -->|"Yes"| Dead{"Account deactivated?"}
    Dead -->|"Yes"| R403D["403 ACCOUNT_DEACTIVATED, no row"]
    Dead -->|"No"| Lock{"hasAccess(user)? (Invite or admin)"}
    Lock -->|"No"| R403W["403 WAITLISTED, no row"]
    Lock -->|"Yes"| Ok["Insert successful login_attempts row"]
    Ok --> Row["taskRunner.run: insert access_tokens row<br/>(expires_at now + 30 days)"]
    Row --> Sign["Sign JWT with sub, jti = row id, exp"]
    Sign --> R200["200 token and expiresAt"]
```

## Use a token

```mermaid
flowchart TD
    Req(["Any API request"]) --> Hdr{"Authorization: Bearer header?"}
    Hdr -->|"No"| Cookie["Auth.js cookie session<br/>(unchanged)"]
    Hdr -->|"Yes"| Sig{"Signature, issuer, audience and exp valid?"}
    Sig -->|"No"| R401["No session user: the route answers 401<br/>(never falls back to the cookie)"]
    Sig -->|"Yes"| Row{"access_tokens row exists for the jti,<br/>belongs to sub, revoked_at null,<br/>expires_at in the future, user not deactivated?"}
    Row -->|"No"| R401
    Row -->|"Yes"| Touch["Set last_used_at if null or older than 1 minute"]
    Touch --> Lock{"getAccountGate(user): active and invited? (ADR-0032, every request)"}
    Cookie --> Lock
    Lock -->|"No"| R401
    Lock -->|"Yes"| Next(["Session user returned: the route runs unchanged"])
```

## The API gate in front of a request

`proxy.ts` runs `checkApiGate` on every `/api/*` request before the route does. It only handles the password-reset flag (ADR-0043); the 401s in the diagram above still come from the route's own `getSessionUser`. It never throws: if its lookup fails it lets the request through, and the route applies the same flag. The reset-exempt page paths (`/reset-password`, `/forgot-password`, `/login`, `/logout`) are handled by the page branch of the proxy, not this gate. The same diagram is in [Session revocation](session-revocation.md); keep the two in step.

```mermaid
flowchart TD
    Req(["Request to /api/*"]) --> Ex{"Path under /api/auth?"}
    Ex -->|"Yes"| Pass(["Passes to the route"])
    Ex -->|"No"| Who{"Bearer header, else a session cookie?"}
    Who -->|"Neither"| Pass
    Who -->|"Yes"| Id["User id from the verified token or cookie (no database for a bearer)"]
    Id --> Gate["getAccountGate(userId)"]
    Gate --> Flag{"password_reset_required set?"}
    Flag -->|"Yes"| R403["403 password_reset_required"]
    Flag -->|"No"| Pass
    Gate -.->|"Lookup fails: fail open"| Pass
    Pass --> Route["Route calls getSessionUser: revoked, cut-off, deactivated or invalid sessions get 401"]
```

## Revoke a token (sign-out)

```mermaid
flowchart TD
    Out(["App signs out"]) --> Del["DELETE /api/auth/token with Authorization: Bearer"]
    Del --> Has{"Bearer header present?"}
    Has -->|"No"| R204["204, nothing changed"]
    Has -->|"Yes"| Sig{"Signature, issuer and audience valid?"}
    Sig -->|"No"| R204
    Sig -->|"Yes"| Upd["taskRunner.run auth.token_revoke:<br/>set revoked_at where id = jti and revoked_at is null"]
    Upd --> R204
```

Always 204 (idempotent), so a repeat DELETE, a bad token or no token reveals nothing. Expiry is not checked, so an expired token's row is still marked revoked.

## Revoke all tokens (Account Deactivation)

```mermaid
flowchart TD
    Start(["User deactivates, or leaves the waitlist"]) --> Fn["deactivateAccount(userId)"]
    Fn --> Soft["Set users.date_deleted"]
    Soft --> Rev["taskRunner.run auth.token_revoke_all:<br/>set revoked_at on every active access_tokens row of the user"]
    Rev --> Mail["Send goodbye email (best effort)"]
    Rev --> Next(["Later bearer requests: 401"])
```

Account Deletion hard-deletes the user, and the `access_tokens` rows go with it (ON DELETE CASCADE).

## Not in this slice

The Google and Apple token routes are later slices of #344.
