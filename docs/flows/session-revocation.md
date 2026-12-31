# Cookie session revocation flow

How a password change or reset signs out the other cookie sessions, and how every request is checked with one lookup. Covers `users.sessions_revoked_at` and `users.password_reset_required` (stored here, enforced in PW3). Decision records: ADR-0043, ADR-0040, ADR-0032.

Key code: `src/lib/access.ts` (`getAccountGate`), `src/lib/auth.ts` (`getSessionUser`), `src/lib/sessionRevoke.ts` (`revokeSessions`, `canRefreshSession`), `src/auth.ts` (jwt callback), `src/lib/users.ts` (the password writers).

## Check a request

```mermaid
flowchart TD
    Req(["API request or page"]) --> Kind{"Authorization: Bearer?"}
    Kind -->|"Yes"| Tok["verifyAccessToken (token row checks)"]
    Kind -->|"No"| Cookie["Auth.js cookie session"]
    Tok --> Gate["getAccountGate(userId): ONE users lookup<br/>left join invites"]
    Cookie --> Gate
    Gate --> Ok{"User exists, active (date_deleted null),<br/>and invited (admin, Invite, or open sign-up)?"}
    Ok -->|"No"| R401["No session user: 401 or signed out"]
    Ok -->|"Yes"| Which{"Cookie session?"}
    Which -->|"No (bearer)"| Done(["Session user"])
    Which -->|"Yes"| Rev{"sessions_revoked_at set?"}
    Rev -->|"No"| Done
    Rev -->|"Yes"| Claim{"sessionStartedAt claim present<br/>and at or after sessions_revoked_at?"}
    Claim -->|"Yes"| Done
    Claim -->|"No (older, or a legacy cookie with no claim)"| R401
```

## The API gate in front of the check

`proxy.ts` runs `checkApiGate` on every `/api/*` request before the route does. It only handles the password-reset flag (ADR-0043); the 401s above still come from the route's own `getSessionUser`. It never throws: if its lookup fails it lets the request through, and the route applies the same flag. The reset-exempt page paths (`/reset-password`, `/forgot-password`, `/login`, `/logout`) are handled by the page branch of the proxy, not this gate. The same diagram is in [Access Token flow](access-tokens.md); keep the two in step.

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

## Change or reset a password

```mermaid
flowchart TD
    Start(["Reset by email, forced reset or in-app change"]) --> Tx["Transaction: update password and password_changed_at"]
    Tx --> Rev["revokeSessions(userId, keepTokenId?)"]
    Rev --> Col["users.sessions_revoked_at = now"]
    Rev --> Tok["revokeAccessTokens: every live token except keepTokenId"]
    Col --> Cur{"Web change from a signed-in browser?"}
    Cur -->|"Yes"| Proof["Success response to THAT caller only carries refreshProof =<br/>HMAC(AUTH_SECRET, context:userId:sessions_revoked_at), never logged"]
    Proof --> Upd["Client calls session update with passwordChangedAt and refreshProof"]
    Upd --> Can{"canRefreshSession: proof matches the current<br/>sessions_revoked_at (constant time) AND revoked within 2 minutes?"}
    Can -->|"Yes"| Stamp["jwt callback sets sessionStartedAt = now:<br/>this browser stays signed in"]
    Can -->|"No (a cut-off cookie has no proof)"| Stay["Claim unchanged: stays signed out"]
    Cur -->|"No (email link)"| Out["No proof is issued: every cookie session is signed out on its next request"]
```
