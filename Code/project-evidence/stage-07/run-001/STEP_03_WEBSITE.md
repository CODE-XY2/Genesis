# STEP 3 — WEBSITE FINALIZATION & HOMEPAGE VISUAL REFINEMENT

- **Date:** 2026-12-12
- **Scope:** Public website polish, minimal header & footer navigation, particle animations & scroll transitions, two lightweight homepage editorial sections, SEO/launch assets, accessibility, and responsive verification.

---

## 1. Website & Homepage Improvements Implemented

- **Landing Header Removal & Floating Brand (`apps/web/src/app/page.tsx`):**
  - Removed the horizontal `<header>` navigation bar completely on `/`, pinning only the clickable Genesis mark (`[data-testid="landing-fixed-logo"]`, `BrandMark` + desktop `Genesis` label) cleanly at the extreme top-right corner during scroll without any boxed container and with horizontal gutters (`px-9 sm:px-12 lg:max-w-[1140px]`) preventing content overlap.
  - Placed one non-sticky **Open App** CTA (`[data-testid="header-open-app-cta"]`) at the top (`href` -> `/app` or `/login?next=%2Fapp`) that disappears naturally as the user scrolls down, while retaining `Platform`, `Workflow`, `Documentation / Resources`, policies, and `Contact / Support` in `PublicFooter`.
  - Secondary info/policy routes (`not-found.tsx`, `/contact`, `/privacy`, `/terms`, `/content-policy`, `/acceptable-use`) continue using `PublicHeader` from `PublicHeaderFooter.tsx`.
- **Particle Animations & Scroll Transitions (`apps/web/src/components/landing/ParticleMorphStage.tsx`, `apps/web/src/app/page.tsx`):**
  - Increased organic drift speed (`driftTime = t * 1.15`, `rotation.y = t * 0.17 + p * 0.95`) with ~1.3x individual particle vibration amplitude (`0.020` mobile / `0.033` desktop) across three incommensurate sine/cosine harmonics (`1.0x`, `1.63x`, `2.37x`).
  - Extended scroll-synchronized morph ranges (`0.05..0.31` Sphere -> DNA, `0.34..0.60` DNA -> Flask, `0.63..0.89` Flask -> Atom) with `1 - Math.exp(-dt * 1.9)` (~1.5–2.0s gradual transition, symmetrical forward/reverse) and outward swirl dispersal.
  - Tilted **DNA Helix** diagonally by `~30°` from vertical with axial spin in WebGL (and `-30°` in `StaticParticleSvgFallback`); configured **Atom** (`ATOM_RINGS`) with three distinct inclined orbital planes (`0.52`, `-0.64`, `1.44`) featuring independent continuous revolution, independent ring-plane rotation, and plane precession centered on a breathing nucleus.
  - Synced light/dark particle palettes dynamically via `MutationObserver`, cleaned up `requestAnimationFrame`, resize listener, and Three.js resources, and connected OS `prefers-reduced-motion` (`reduceMotion || systemReduceMotion`) in `page.tsx`.
- **Two Homepage Editorial Sections (`apps/web/src/app/page.tsx`):**
  - Added **Research Control** (`#research-control`) and **Verifiable Research** (`#verifiable-research`) between the feature grid and closing CTA, each with a short summary and three concise cards.
- **Dummy / placeholder removal (`PublicHeaderFooter.tsx`, `apps/web/src/app/contact/page.tsx`, `apps/web/src/app/terms/page.tsx`):**
  - Removed all occurrences of `testmail@gmail.com`, `"Support placeholder"`, `"Temporary Demo Contact Placeholder"`, and `"placeholder legal structure"`.
  - Added clickable `mailto:support@genesis-research.local`, institutional email & message validation, double-submit prevention, honeypot `_gotcha` spam trap, accessible `role="alert"` errors, and confirmation banner on `/contact`.
- **Launch metadata, SEO & indexing protection (`apps/web/src/app/layout.tsx`, `apps/web/src/app/robots.ts`, `apps/web/src/app/sitemap.ts`, `apps/web/next.config.ts`):**
  - Configured `metadataBase`, page title template (`%s | Genesis Research Lab`), Open Graph (`summary_large_image` Twitter + OG cards), `robots.ts`, `X-Robots-Tag: noindex, nofollow, noarchive` on `/app/:path*`, `/login`, `/signup`, `/forgot-password`, and `sitemap.ts`.
- **Icons, OG preview & Custom 404 (`apps/web/src/app/icon.svg`, `apps/web/src/app/opengraph-image.tsx`, `apps/web/src/app/not-found.tsx`):**
  - Added emerald SVG mark (`#080B0A` / `#28C76F`), dynamic `1200x630` PNG Open Graph image, and custom `not-found.tsx` (`HTTP 404`) with `Return Home` and `Open Workspace` actions.
- **Analytics/Cookie banner decision:** Zero third-party analytics or non-essential tracking cookies exist; Better Auth uses strictly functional session cookies only.

---

## 2. Automated Verification (`tests/stage-7/website-launch-audit.mjs`)

- **`NODE_ENV=production npm run build -w @genesis/web`:** PASS (19/19 routes built cleanly).
- **`npm run typecheck && npm run lint`:** PASS across all workspaces.
- **Playwright Desktop (`1440x900`) & Mobile (`375x812`):** **PASS** (`website-launch-audit.json`)
  - Landing page verified with zero `<header>` bar, fixed extreme top-right Genesis logo (`[data-testid="landing-fixed-logo"]`) staying visible while scrolling without covering content, non-sticky **Open App** CTA disappearing cleanly on scroll, and footer navigation preserved.
  - `#research-control` & `#verifiable-research` sections rendered cleanly.
  - WebGL particle canvas active across scroll fractions, Light/Dark themes verified, and `prefers-reduced-motion` static SVG `-30°` DNA fallback verified cleanly on mobile (`[data-testid="particle-static-fallback"]`).
  - `/robots.txt`, `/sitemap.xml`, `/opengraph-image`, `X-Robots-Tag: noindex`, contact validation, custom `404`, and zero horizontal overflow across `/`, `/privacy`, `/terms`, `/content-policy`, `/acceptable-use`, `/contact` at desktop (`1440px`) and mobile (`375px`), with zero page errors.
