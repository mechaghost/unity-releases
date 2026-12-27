# Unity Releases site review

**December 27, 2026** | [Production](https://unityreleases.com/) | [Visual report](index.html) | [Page checks](coverage.csv) | [Lighthouse](performance.csv) | [Slow network](slow-network.csv) | [Browser evidence](checks.json)

The site loads quickly in standard lab tests. Fix the places where someone can lose their selection or miss information first. Keep the current release cards, visual examples and support dates. The biggest speed opportunity for first visits is font delivery.

## Fix first

1. **Compare drops an edited version.** On [this comparison](https://unityreleases.com/compare?from=6000.3.31f1&to=6000.7.1f1), change From to `6000.7.0f1` and press Swap. To reverts to `6000.3.31f1`. The swap link is built from the last submitted values. On a fresh comparison it stays disabled even after both versions are set. Use current form values and preserve stream scope. Reproduced at 390 and 1440px. See `src/app/_components/ComparePicker.tsx:67–151`.
2. **Issue notes are clipped on phones.** [UUM-123124](https://unityreleases.com/issues/UUM-123124) needs 400px inside a 364px area at 390px. At 320px, 106px is hidden. The last column contains the actual note. Give it a full row at narrow widths. Chromium, WebKit and Firefox reproduced the 390px failure. See `src/app/issues/[issueId]/page.tsx:188` and `src/app/styles.css:1548`.
3. **Two pages break when the sidebar appears.** At 1025px, [Editor Tooling](https://unityreleases.com/updates/editor-tooling) overflows by 41px and the first action group intrudes into the second card. On [Packages](https://unityreleases.com/packages), 55 of 197 identifiers extend into the version column. Size the tool grid to available content width and wrap long identifiers. See `src/app/styles.css:1014,3499,3929,4769`.
4. **Investigate intermittent client rebuilds.** Two of six controlled desktop loads of the populated comparison raised [React error 418](https://react.dev/errors/418) and replaced the app shell. The page recovered. Compare the streamed HTML with the initial client render before choosing a fix. No specific component has been established as the cause.

## What to keep and improve

- The first release card starts 99px down on desktop and 177px on a 390px phone. The guide shows its first feature at 151px and 187px, respectively. Preserve that short path.
- At 390px the blockers section starts 1,419px down the comparison. A [browser preview](images/trial-diff.webp) puts the jump to blockers at 600px and the section at 893px. Keep the distinction between mentions and unique issues.
- Give mobile charts a readable list or a detail view. The comparison axis scales to 3.7px. The Visualizer puts 119 links into 324px. Fix the duplicated release links, the comparison SVG's accessible structure and dark-mode 404 contrast.
- The [visual report](index.html) includes five comparisons of the live page with browser-only layout trials, task results, performance charts, code locations and checks for each proposed fix.

## Performance

| Page | Mobile LCP | Transfer | Desktop LCP |
| --- | ---: | ---: | ---: |
| Home | 2.12 s | 751 KiB | 0.57 s |
| Release list | 1.08 s | 619 KiB | — |
| Release detail | 2.01 s | 806 KiB | — |
| Comparison with results | 1.70 s | 746 KiB | 0.39 s |
| Packages | 1.43 s | 670 KiB | 0.35 s |
| Unity 6.7 guide | 2.11 s | 814 KiB | — |
| Visualizer | 2.30 s | 849 KiB | — |

Medians of three cold Lighthouse runs per page and device. LCP measures when the largest visible content paints. At a separate 1 Mbps network setting, home and the Unity 6.7 guide took about 2.7–2.8 seconds. These are lab tests. Real visitor response time and Core Web Vitals pass rates remain unknown.

Start with Inter. A local Latin subset was 107,452 bytes versus 350,244 bytes for the full file. Keep extended character coverage through separate font ranges. Also review the closed version dialog rendered on every page, pre-generate small versions of guide images and profile the Visualizer’s 1.13 MiB decoded document.

## Scope

Production ran `4e6515d`. Reviewed the same UI on `main` at `8b48a38`. Sampled all 36 page templates and three extra states, covering six widths, both themes at two widths, 57 Lighthouse runs and 12 additional throttled loads. The screenshot trials changed only isolated browser sessions. This report makes no application, infrastructure or deployment changes.
