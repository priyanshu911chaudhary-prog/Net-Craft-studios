# Engineering validation

## Accepted checkpoint

The locally validated Phase 5 candidate is derived from original commit `8e513c4435d07b682e8b31198d4c74477d2da768`. Phase 2B is the security/cursor-corrected performance baseline. Phase 4C is the optimized application replayed in Phase 5. The original repository has not yet been updated with the candidate.

## Evidence

- [Regression report](evidence/report.json) — 43 successful checks, including one poster-comparison evidence generation check; no uncaught page errors or failed requests.
- [Paired benchmark](evidence/benchmark.json) — 15 individual trials, medians and reductions.

SHA256 values reported by the Phase 5 runner:

```text
report.json     E6C97EA39753D6D6CAECA930018D01490C566BF28EA9EED3EAA960A7A773D389
benchmark.json  A6DDE2E2694A4C0616DDAD024439DF21AF5F40B23AF88CF6AFE1667457C60554
```

## Methodology

Both application variants were reconstructed from the pinned Git baseline and verified candidate files, then built with the same security-corrected dependency lock. Tests used Chromium 161.0.8219.4 via Playwright, a loopback production-build server, `Cache-Control: no-store`, and a fresh browser context per trial. Desktop viewport was 1440 × 900; mobile used iPhone 13 emulation (390 CSS pixels wide). Each configuration was run three times, alternating baseline/candidate order between trials. The performance timing buffer was set to 2,000 entries, and every expected hero image and all seven gallery images were required to complete before final resource metrics were captured.

| Configuration | Hero requests / completions | Hero payload (bytes) | Gallery payload (bytes) | Resource transfer (bytes) | Loader median (ms) | Settled median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline mobile | 300 / 300 | 48,041,748 | 17,905,788 | 66,774,868 | 3,581 | 3,654 |
| Candidate mobile | 1 / 1 | 31,556 | 5,351,901 | 6,120,057 | 2,302 | 2,364 |
| Baseline desktop | 300 / 300 | 48,041,748 | 17,905,788 | 66,774,868 | 3,506 | 3,512 |
| Candidate desktop | 300 / 300 | 48,041,748 | 5,351,901 | 54,219,949 | 2,291 | 2,297 |
| Candidate reduced-motion desktop | 1 / 1 | 31,556 | 5,351,901 | 6,120,057 | 207 | 645 |

The HTML navigation transfer (1,289 bytes per trial) was reported separately. Payload uses `encodedBodySize`; resource transfer uses `transferSize`. Loader timing measures the observed session-completion flag, not LCP or full page load. Settlement includes readiness checks, overlay dismissal where applicable and polling. No network throttling or production hosting was used. Timing results are specific to this environment and three trials per configuration; the reduced-motion desktop row has no matched reduced-motion baseline.

## Regression coverage

The exact check identities and observations are included in the raw report. Coverage spans all four routes, responsive hero frame loading, breakpoint switching, animation remounts, image decoding, delayed-resource fallback, portal input and privacy behavior, keyboard and modal accessibility, selected reduced-motion behavior, reference content disclosures and network/runtime errors.

The security audits reported zero known vulnerabilities at the time of testing; this is not a guarantee against future advisories or all security issues. The gallery compression used sampled PSNR and a side-by-side visual review, not a pixel-perfect full-resolution comparison.

## Replay locally (PowerShell)

From the repository root, build the application and copy the standalone runners into a disposable tool workspace. The runners use a locally installed Playwright package rather than adding it to the application's dependency tree.

```powershell
npm ci
npm run lint
npm run build
$dist = (Resolve-Path .\dist).Path
$tools = Join-Path $env:TEMP ('netcraft-validation-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tools | Out-Null
Copy-Item .\validation\regression.cjs, .\validation\benchmark.cjs -Destination $tools
Push-Location $tools
try {
    npm init -y
    npm install --save-dev --save-exact @playwright/test@1.66.1
    npx playwright install chromium
    node .\regression.cjs $dist (Join-Path $tools 'regression-evidence')
} finally {
    Pop-Location
}
```

The regression runner targets the validated Phase 4C/5 implementation; assertions must be deliberately updated and revalidated if assets or behavior change. It also creates local screenshots and a poster contact sheet; do not publish those outputs until asset permissions are verified.

For paired benchmarking, supply a production `dist` directory from the matching Phase 2B baseline and one from the candidate. From the disposable workspace:

```powershell
node .\benchmark.cjs 'C:\path\to\baseline\dist' 'C:\path\to\candidate\dist' (Join-Path $tools 'benchmark-evidence')
```

The baseline must contain the historical security-corrected lock and cursor changes; merely checking out the original commit does not reconstruct that baseline. The raw evidence documents the exact historical run. Future results may differ by browser version, hardware, dependencies and timing.
