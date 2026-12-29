# ADR 0039: Marketing Site stays in Next.js; signed-in features move to an Expo App

## Status
Accepted (2026-12-08, #344). Supersedes ADR-0005.

## Context
EatForkful is one Next.js app on Vercel. Steve wants it on iPhone (then Android) from one codebase, while public pages keep their SEO. ADR-0005 rejected a separate marketing app as over-engineering, when no native client was planned. PrimeReact and SCSS do not run in React Native.

## Decision
- **Two apps, one repo.** Bun workspaces: `apps/web` (Next.js), `apps/app` (Expo), `packages/core` (types, domain rules, zod request schemas per ADR-0035, Zustand stores, the typed API client). `packages/core` imports no Next.js, React DOM, PrimeReact, SCSS, database or server module, and lint enforces it.
- **Marketing Site (Next.js, eatforkful.com):** marketing pages, blog, legal, Waitlist, public Recipe pages (Signup Wall, Crawler Exemption and JSON-LD per ADR-0020, server-rendered), and Admin.
- **App (Expo, Expo Router):** every signed-in feature, on iOS first, then the web at `app.eatforkful.com`, then Android.
- **One backend.** The API stays in the Next.js route handlers. The App calls it over HTTPS with an Access Token (ADR-0040). There is no separate API service.
- **Moving screens.** Each screen is ported in turn. Once a screen ships in the App, its Next.js version gets bug fixes only and new UI goes to the App. When the App's web version reaches parity, the old path redirects 1:1 to `app.eatforkful.com`. The Next.js screen is then removed.
- **UI.** The App uses NativeWind and its own small component set, with colours only from tokens generated from `--fork-*` and the raw-colour lint carried over. PrimeReact stays only in Admin. Public Recipe pages drop it.
- **Release.** EAS Build and Submit, iOS builds on approval, EAS Update for JS-only fixes, internal TestFlight before store release.

## Considered Options
- **Keep one Next.js app and wrap it in a WebView:** rejected. Poor native feel, App Store review risk, and no native camera, keychain or photo picker without bridges anyway.
- **Expo for everything, including public pages:** rejected. Expo web's static rendering is weaker for SEO, and the server-side Signup Wall (ADR-0020) needs per-request server logic.
- **A separate API service:** rejected. Cron, webhooks, the Access Lock and the session seam already live in Next.js route handlers. A second deploy target would add cost and nothing else.
- **Separate repos:** rejected. Shared types and rules would need publishing, and a change would span several PRs.
- **Tamagui or a UI kit instead of NativeWind:** rejected. Tailwind is well known to the agents, runs on web and native, and maps cleanly to our tokens.

## Consequences
- The rule "new UI only in the App" means the App must keep pace, or ported features stall on the web until Expo web reaches parity.
- Rules the web UI enforced only in views must move to the server or `packages/core` (#496), because the App relies on server errors.
- Screens that read only through Server Components need GET routes before they can be ported.
- QA gains Maestro for iOS (after a spike). Playwright stays for web.
- An App Store launch requires in-app account deletion (Apple 5.1.1(v)) and Sign in with Apple (Apple 4.8). Both are scheduled before public release.
- #233 (PrimeReact 11) is closed. Admin stays on PrimeReact 10.


## Amendment (2026-12, #526)
The App Store launch adds Recipes (browse, search, view, save), Shopping List, account creation, Account Deletion, Shared Pantries and Lists, and in-app purchase. Writing and importing Recipes and managing Households stay on the website at first.
