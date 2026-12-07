# Invite, waitlist and sign-up flow

How an email gets from the public Waitlist to an Invite, and how an Invite becomes a User through the sign-up form or OAuth. Covers `waitlist_entries`, `invites`, `oauth_accounts` and `login_attempts`. Decisions are in ADR-0032 (invite-only access, amended by #374 for the `invite-only-access` flag); domain terms (Waitlist Entry, Invite, Waitlisted User) are in `CONTEXT.md`.

Last verified: 2026-11-25, against 524861d

Key code: `src/lib/inviteOnly.ts` (`isInviteOnly`), `src/lib/access.ts` (`hasAccess`, `emailHasInvite`), `src/lib/waitlist.ts`, `src/lib/invites.ts`, `src/lib/waitlistResponse.ts`, `src/lib/oauthSignIn.ts`, `src/lib/oauth.ts`, `src/auth.ts`, `src/lib/users.ts` (`login`, `trackLoginAttempt`), `app/api/users/route.ts`, `app/api/waitlist/`, `app/api/admin/waitlist/`.

## Joining the waitlist and being invited

```mermaid
flowchart TD
    Visitor([Visitor gives an email]) --> Entry{"Which entry point?"}
    Entry -->|"Waitlist form"| PostWaitlist["POST /api/waitlist"]
    Entry -->|"Sign-up form"| PostUsers["POST /api/users"]
    Entry -->|"Google or Apple sign-in"| OAuthPath["resolveOAuthSignIn<br/>(see OAuth below)"]

    PostUsers --> Flag{"isInviteOnly()?<br/>flag invite-only-access,<br/>fails closed to on"}
    Flag -->|"Off: open sign-up"| OpenSignUp["openSignUp:<br/>signUp creates the User,<br/>admin email sent"]
    Flag -->|"On"| HasInvite{"Invite for this email?"}
    HasInvite -->|"No"| Join
    HasInvite -->|"Yes"| RedeemPath["Redeem code<br/>(see Sign-up below)"]

    PostWaitlist --> Join["respondJoinWaitlist"]
    Join --> Insert["joinWaitlist: insert waitlist_entries<br/>(email lowercased, ON CONFLICT DO NOTHING)"]
    Insert --> Created{"New entry?"}
    Created -->|"Yes"| Notify["Admin notification email<br/>(sent after the response)"]
    Created -->|"No: duplicate"| Same
    Notify --> Same["Same response either way: ok true<br/>(never reveals invited, waitlisted or has account)"]

    Same --> AdminList["Admin: GET /api/admin/waitlist<br/>lists entries plus entry-less invites"]
    AdminList --> Invite["Admin: POST /api/admin/waitlist/invites<br/>with entryId or email"]
    Invite --> CreateInvite["createInvite: generate 256-bit code,<br/>insert invites row with SHA-256 codeHash"]
    CreateInvite --> Dup{"Already invited?"}
    Dup -->|"Yes"| Conflict["409 Already invited"]
    Dup -->|"No"| SendEmail["Send invite email with the code<br/>(10 s timeout, failure does not roll back)"]
    SendEmail --> Once["201 returns the raw code once,<br/>Cache-Control no-store"]

    AdminList --> Revoke["Admin: revoke invite<br/>revokeInvite deletes the row"]
    Revoke --> Locked["hasAccess false on the user's next request<br/>(nothing is cached)"]
    AdminList --> DelEntry["Admin: delete entry<br/>turns off the matching user's marketing opt-in only<br/>never touches an Invite"]
```

## Sign-up with an Invite, and the access check

```mermaid
flowchart TD
    Submit["POST /api/users<br/>email, username, password, code"] --> Lookup["getInviteByEmail"]
    Lookup --> Valid{"Username 3+ chars,<br/>password 8+ chars?"}
    Valid -->|"No"| Bad400["400 with the field error"]
    Valid -->|"Yes"| Check{"Invite exists, code unused,<br/>constant-time hash match?"}
    Check -->|"No"| Invalid["400 invalid_invite<br/>(same message for wrong, used or missing code)"]
    Check -->|"Yes"| Tx["Transaction"]
    Tx --> Redeem["UPDATE invites SET code_used_at<br/>WHERE id and code_used_at IS NULL"]
    Redeem --> Won{"Row updated?"}
    Won -->|"No: concurrent request won"| Invalid
    Won -->|"Yes"| Create["signUp inserts users row<br/>(bcrypt password, passwordChangedAt now)"]
    Create --> Taken{"Insert fails, e.g. username taken?"}
    Taken -->|"Yes"| Rollback["Transaction rolls back,<br/>code stays unused, 400"]
    Taken -->|"No"| Done["201 User created,<br/>invite-accepted admin event recorded"]

    Done --> Login["Credentials login: authorize()"]
    Login --> Rate{"login(): under 5 failed attempts<br/>in the last hour for the IP and for the user?"}
    Rate -->|"No"| Limited["Error: too many failed attempts"]
    Rate -->|"Yes"| Pass{"Username and password match?"}
    Pass -->|"No"| Fail["login_attempts row: successful 0<br/>Invalid username or password"]
    Pass -->|"Yes"| Access{"hasAccess(userId)?<br/>admin, flag off, or an Invite for the email"}
    Access -->|"No"| Waitlisted["WaitlistedError: no session,<br/>Waitlisted User sees /waitlist"]
    Access -->|"Yes"| Ok["login_attempts row: successful 1<br/>session issued"]
```

## OAuth sign-in

```mermaid
flowchart TD
    Start(["Google or Apple callback"]) --> Verified{"email_verified explicitly false?"}
    Verified -->|"Yes"| Deny["Denied (false)"]
    Verified -->|"No or absent"| Existing{"Existing account?<br/>by oauth_accounts link, else by email"}

    Existing -->|"Yes"| Acc{"hasAccess?"}
    Acc -->|"No: Waitlisted User"| ToWait["Redirect to /waitlist, no session"]
    Acc -->|"Yes"| Link["Link provider if new (oauth_accounts),<br/>reactivate if deactivated"]
    Link --> In(["Signed in"])

    Existing -->|"No"| HasEmail{"Email present?"}
    HasEmail -->|"No: Apple omits it"| Deny
    HasEmail -->|"Yes"| Inv{"emailHasInvite?<br/>(true for everyone when flag is off)"}
    Inv -->|"Yes: no code needed"| Create["findOrCreateOAuthUser:<br/>users row (password null) + oauth_accounts row"]
    Create --> Evt["invite-accepted admin event<br/>(only if an Invite exists)"]
    Evt --> In
    Inv -->|"No"| Wl["joinWaitlist: one waitlist_entries row,<br/>no users or oauth_accounts row"]
    Wl --> WlMail["Admin notification if the entry is new"]
    WlMail --> ToWait
```

## Leaving the waitlist

```mermaid
flowchart TD
    Link([Visitor opens the leave link<br/>/waitlist/leave?token=...]) --> Verify{"Token signature valid?"}
    Verify -->|"No"| Invalid["This link is invalid<br/>nothing changes"]
    Verify -->|"Yes"| Lookup["Page looks up the account for the token email"]
    Lookup --> Kind{"Account for this email?"}
    Kind -->|"Active User, no Invite"| Deact["Page says leaving deactivates the account<br/>no marketing checkbox"]
    Kind -->|"Active invited User with<br/>marketing_email_opt_in true"| Offer["Page shows checkbox<br/>Also stop marketing emails<br/>checked by default"]
    Kind -->|"No account, or already opted out"| Plain["Plain confirm page<br/>no checkbox"]
    Deact --> Post
    Offer --> Post
    Plain --> Post
    Post["Visitor presses the button:<br/>POST /api/waitlist/leave<br/>token, optOutMarketing"] --> Leave["leaveWaitlist"]
    Leave --> Del["Delete the waitlist_entries row"]
    Del --> OptOut{"optOutMarketing is true?"}
    OptOut -->|"Yes"| Off["Set users.marketing_email_opt_in = false<br/>for that email, nothing else on the User"]
    OptOut -->|"No"| Keep["Opt-in left as is"]
    Off --> DeactStep
    Keep --> DeactStep
    DeactStep{"Active User with no Invite?"} -->|"Yes"| Deactivate["deactivateAccount"]
    DeactStep -->|"No"| Resend
    Deactivate --> Resend["Remove the Resend contact after the response"]
```

## Notes

- A Waitlist Entry never creates a User, and a User never gets a status copied from an Invite. Access is derived from "this email has an Invite" on every request (`getSessionUser` and `proxy.ts` both call `hasAccess`).
- Invites never expire and the code is single-use; Google and Apple sign-in skip the code because the provider already verified the email.
- The sign-up route decides "no Invite" before it looks at the username or password, so an uninvited email always gets the waitlist response.
- A "leave the waitlist" link (`/waitlist/leave`, `app/api/waitlist/leave`) deletes the entry and deactivates a Waitlisted User with no Invite; drawn above. An invited User who is opted in is offered "Also stop marketing emails" (checked by default); pressing the button with it checked turns off only `marketing_email_opt_in`.
- `login_attempts` also records password-reset requests (rows with `successful` 1 and no user); see `password-reset.md`.

## Unsubscribing in a Resend email

A person who clicks Unsubscribe in a Resend broadcast gets `unsubscribed: true` on their contact (global; the topic subscription stays `opt_in`). Resend then sends a `contact.updated` webhook to `POST /api/webhooks/resend` (`app/api/webhooks/resend/route.ts`, `src/lib/waitlistUnsubscribe.ts`), signed with Svix headers and checked against `RESEND_WEBHOOK_SECRET`.

```mermaid
flowchart TD
    Click([Person clicks Unsubscribe in a Resend email]) --> Flag["Resend sets contact.unsubscribed = true"]
    Flag --> Hook["Resend POSTs contact.updated<br/>to /api/webhooks/resend"]
    Hook --> Sig{"Secret set and<br/>svix signature and<br/>timestamp valid?"}
    Sig -->|"No"| R401["401, nothing changes"]
    Sig -->|"Yes"| Type{"contact.updated with<br/>unsubscribed true?"}
    Type -->|"No: other type, contact.deleted,<br/>or re-subscribe (false)"| R200a["200, ignored"]
    Type -->|"Yes"| Opt["optOutMarketingByEmail(lowercased email)"]
    Opt --> Rows["Set marketing_email_opt_in = false on<br/>waitlist_entries and users with that email<br/>(only rows that are currently true)"]
    Rows --> R200b["200 either way: an unknown email<br/>or a repeat changes nothing and looks the same"]
```

- Re-subscribing in Resend (`unsubscribed: false`) never turns opt-in back on; consent comes only from our own UI.
- `contact.deleted` is ignored on purpose: our own leave flow deletes the contact, and that must not change a User's opt-in.
- A person who opts in again in our app is not re-subscribed in Resend: `addContact` looks the contact up first and leaves an unsubscribed one alone (the sync script does the same), so they stay unsubscribed there until they resubscribe through Resend.

## "Remove me" link in broadcasts (#628)

Each contact carries a `leave_url` property: the same signed link the waitlist notice email uses (`waitlistLeaveUrl` in `src/lib/waitlistLeaveLink.ts`). The broadcast template footer links to it, so the leave page above opens from a broadcast.

```mermaid
flowchart TD
    Add["addContact(email)<br/>request path or sync script"] --> Look["Look the contact up in Resend"]
    Look -->|"Not found"| Ensure1["Ensure the leave_url property exists<br/>once per process, failure only logged"]
    Ensure1 --> Create["Create contact with properties.leave_url<br/>no unsubscribed flag"]
    Look -->|"Found"| Same{"leave_url already<br/>the right value?"}
    Same -->|"Yes"| Done["Nothing to do"]
    Same -->|"No"| Ensure2["Ensure the property exists"]
    Ensure2 --> Update["Update only properties.leave_url<br/>unsubscribed never sent, even if unsubscribed"]
    Create --> Footer
    Update --> Footer
    Done --> Footer
    Footer(["Broadcast footer: Remove me from the waitlist<br/>links to the contact's leave_url"]) --> Link["Leave flow above"]
```

- If the property can't be created, the waitlist join and leave flows still succeed; the failure goes to Sentry (no address or link) and if Resend rejects the create because of it, the contact is created without the property; the next call tries again. Re-running the sync backfills contacts that missed it.
