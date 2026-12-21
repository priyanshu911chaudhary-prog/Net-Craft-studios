# Net-Craft Studio

[![Live Demo](https://img.shields.io/badge/Live_Demo-Visit_Website-00C7B7?logo=netlify&logoColor=white)](https://net-craftt.netlify.app/)

**A motion-led frontend engineering showcase built with React, GSAP and Canvas.**

[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![GSAP 3](https://img.shields.io/badge/GSAP-3-88CE02)](https://gsap.com/)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

Net-Craft Studio explores scroll-driven motion, editorial layouts and responsive rendering in a four-route creative studio concept. The engineering focus is on preserving cinematic desktop interactions while reducing unnecessary media loading on smaller screens and respecting selected accessibility preferences.

[Engineering results](#engineering-results) · [Architecture](#architecture) · [Run locally](#run-locally) · [Validation](#validation)

> **Release status:** The optimized application has been integrated into the main branch. Performance results are based on controlled local benchmarks.

## Engineering results

Measured against the security-corrected, pre-optimization Phase 2B baseline, using production builds and three cold Chromium trials per configuration.

| Metric | Before | Optimized | Reduction |
| --- | ---: | ---: | ---: |
| Mobile hero requests | 300 | 1 | **99.67%** |
| Mobile hero image payload | 45.82 MiB | 30.82 KiB | **99.93%** |
| Mobile resource transfer | 63.68 MiB | 5.84 MiB | **90.83%** |
| Gallery image payload | 17.08 MiB | 5.10 MiB | **70.11%** |
| Mobile preloader completion (median) | 3.581 s | 2.302 s | **35.72%** |
| Desktop resource transfer | 63.68 MiB | 51.71 MiB | **18.80%** |
| Desktop preloader completion (median) | 3.506 s | 2.291 s | **34.65%** |

The full 300-frame desktop sequence is preserved. Reduced-motion desktop visits load one frame and use native scrolling and cursor behavior.

**Validation:** 43/43 checks passed (including one visual-evidence generation check); 15/15 benchmark trials completed. ESLint, production builds and full/production npm audits passed, with zero reported dependency vulnerabilities at validation time.

[Benchmark methodology and raw evidence](docs/engineering-validation.md)

> Measurements are from unthrottled loopback Chromium tests on a local Windows machine, not Lighthouse scores, production CDN results or real-user monitoring. Resource transfer excludes the separate document navigation entry. The benchmark baseline already includes dependency and cursor corrections.

## Features

- **Cinematic hero** — a 300-frame JPEG sequence rendered to Canvas 2D and driven by GSAP ScrollTrigger. Mobile and reduced-motion cold visits request only one frame.
- **Interactive project gallery** — seven illustrative concept studies with scroll-linked counters, pinned layouts and hover reveals; six images compressed under a sampled quality gate.
- **Motion coordination** — shared route-transition overlay, Lenis/GSAP ticker integration and responsive animation setup and cleanup.
- **Readiness-aware preloader** — bounded waiting for critical hero/font readiness, independent of gallery downloads, with session-based completion.
- **Studio concept pages** — brand-reference marquees, illustrative team cards and scroll-linked contact visuals with a live local clock.
- **Enquiry prototype** — four-step, client-side form with basic email validation, guarded step transitions and no persistent form-data writes or submission backend.
- **Targeted accessibility** — native mobile modal, keyboard focus indicators, active-route semantics and selected reduced-motion fallbacks.

## Routes

| Route | Experience |
| --- | --- |
| `/` | Hero, concept gallery and animated footer |
| `/about` | Studio concept, brand references and illustrative team layout |
| `/contact` | Animated contact layout and live clock; contact channels are not connected |
| `/portal` | Interactive enquiry demonstration; use fictional details |

## Architecture

```mermaid
flowchart TD
    App[React application] --> Router[React Router]
    Router --> Home[Home]
    Router --> About[About]
    Router --> Contact[Contact]
    Router --> Portal[Enquiry prototype]
    App --> Shared[Navigation, modal, cursor and route transitions]
    Home --> Motion{Viewport and motion preference}
    Motion -->|Desktop, normal motion| Full[300-frame sequence]
    Motion -->|Mobile or reduced motion| Static[One static frame]
    Full --> Canvas[Canvas 2D]
    Static --> Canvas
    Home --> Gallery[Project gallery]
    Home --> Loader[Bounded preloader]
    Home --> Lenis[Lenis hook]
    Contact --> Lenis
    Lenis --> Ticker[GSAP ticker]
    Ticker --> GSAP[GSAP ScrollTrigger]
    GSAP --> Full
    GSAP --> Gallery
    About --> GSAP
    Contact --> GSAP
    Portal --> State[In-memory form state]
```

```text
src/
  animations/        GSAP timelines and loader logic
  assets/            Image sequences, imagery and typography
  components/        Shared navigation, footer, loader, modal and cursor
  hooks/             Lenis integration
  pages/             Route-level views
  sections/          Home and About sections
  App.jsx            Routing and transition coordination
  index.css          Global styling and font declarations
public/              Static resources and SPA redirect rule
docs/                Engineering methodology and validation evidence
validation/          Standalone Chromium regression and benchmark runners
```

## Technology

| Layer | Stack |
| --- | --- |
| UI | React 19, JavaScript, Tailwind CSS 4, CSS Modules |
| Routing | React Router 7 |
| Motion | GSAP 3, ScrollTrigger, `@gsap/react`, legacy `@studio-freight/lenis` |
| Rendering | HTML Canvas 2D API |
| Build and quality | Vite 8, npm, ESLint |
| Browser validation | Playwright 1.66.1, Chromium |

## Run locally

Validated with Node.js 24 and npm 11. No API keys, database or backend are required.

```bash
git clone https://github.com/priyanshu911chaudhary-prog/Net-Craft-studios.git
cd Net-Craft-studios
npm ci
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`).

```bash
npm run lint
npm run build
npm run preview
```

The production output is `dist/`. Static hosting must serve `index.html` for application routes; the existing `public/_redirects` file provides a Netlify-compatible SPA fallback.

## Validation

See [engineering validation](docs/engineering-validation.md) for test coverage, raw benchmark data and commands to replay the standalone runners without changing application dependencies.

The validation suite covers route navigation, responsive Canvas behavior, animation lifecycle, image decoding, bounded loader fallback, form validation and privacy, keyboard/modal accessibility, selected reduced-motion behavior, and accurate demo content.

## Scope, limitations and asset rights

- This is a frontend engineering concept, not an operating agency, completed client portfolio or enquiry-processing service.
- Third-party reference-reel visuals, brand marks, photos and fonts are not claimed as original work. Third-party asset redistribution rights have not been independently verified.
- The current static poster is the original first frame and is intentionally very dark in the source. A brighter replacement is not yet integrated.
- The normal desktop experience still downloads all 300 frames. The legacy Lenis package is deprecated; migration is not included in the validated candidate.
- Reduced-motion support is targeted rather than comprehensive. Secondary gallery/team pinning and marquee motion remain areas for improvement; no WCAG compliance certification is claimed.
- No repository-wide software license has been declared. Third-party materials may be subject to separate terms.

Developed by [Priyanshu Chaudhary](https://github.com/priyanshu911chaudhary-prog).
