import { issueReportSearchEnabled } from "@/lib/issue-reports/flags";
import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/site";
import { UNITY_EVENTS_PATH } from "@/lib/unite-event-paths";
import { UNITE_EVENTS } from "@/lib/unite-events";
import { getTrackedVersionLines } from "@/lib/db/repositories";
import { describeGeneration, groupTrackedLines } from "@/lib/tracked-versions";
import { productUpdateNavigationEnabled } from "@/lib/product-updates/flags";
import { productUpdatesSchemaReady } from "@/lib/product-updates/repositories";

/**
 * Rendered per request, not prerendered.
 *
 * `revalidate` alone is not enough here: with no request-dependent API in the
 * handler, Next prerenders this route at BUILD time. Railway's build container
 * can't reach the runtime Postgres, so `getTrackedVersionLines()` would throw,
 * the catch below would swallow it, and the built artifact would ship the
 * hard-coded fallback - the exact generation-blind list this section exists to
 * replace - with nothing logged. The `s-maxage` header on the response keeps
 * origin load down instead.
 */
export const dynamic = "force-dynamic";

/**
 * Which Unity lines are indexed, in prose, generated from the database.
 *
 * A hard-coded list here goes stale silently - an LLM reading it would be told
 * Unity 6.7 isn't tracked when it is. Degrades to a generation-neutral sentence
 * if the DB is unreachable rather than asserting a stale list, and logs so the
 * degradation is visible in Railway logs rather than silent.
 */
async function trackedVersionsParagraph(): Promise<string> {
  try {
    const generations = groupTrackedLines(await getTrackedVersionLines());
    if (generations.length === 0) throw new Error("no tracked lines");
    const modern = generations.filter((g) => g.isModern);
    const legacy = generations.filter((g) => !g.isModern);

    const lines = [
      ...modern.map((g) => `- ${g.label}: ${describeGeneration(g)}`),
      ...(legacy.length > 0
        ? [`- Legacy LTS: ${legacy.flatMap((g) => g.lines.map((l) => l.minorLine)).join(", ")}`]
        : [])
    ];
    return `Indexed editor lines (generated from the live index):\n\n${lines.join("\n")}`;
  } catch (error) {
    console.error(
      JSON.stringify({
        route: "/llms.txt",
        event: "tracked_versions_fallback",
        error: error instanceof Error ? error.message : String(error)
      })
    );
    return (
      "Indexed editor lines: Unity 6 and newer (`6000.x` and up), plus the " +
      "legacy LTS lines (`2022.3`, `2021.3`, `2020.3`, `2019.4`)."
    );
  }
}

/**
 * GET /llms.txt
 *
 * Markdown manifest aimed at large language models that have been
 * pointed at this site. Follows the emerging llmstxt.org convention:
 * a short, link-rich description of what the site is and where the
 * LLM-readable resources live.
 *
 * Most importantly, it documents the `/compare.md` endpoint that
 * returns a structured upgrade diff in markdown - the single most
 * useful thing an LLM can fetch from this site.
 */
export async function GET() {
  const origin = siteUrl();
  const trackedVersions = await trackedVersionsParagraph();
  const productUpdates =
    productUpdateNavigationEnabled() && (await productUpdatesSchemaReady())
    ? `
## Secondary product intelligence

These routes are deliberately separate from Editor release and upgrade data:

- [Product Updates](${origin}/updates) - validated Unity Hub, CLI, services,
  monetization, and enterprise product changelogs grouped by priority.
- [Editor Tooling Updates](${origin}/updates/editor-tooling) - Unity Hub and
  Unity CLI histories adjacent to, but not merged into, Editor releases.
- [Product Updates API](${origin}/api/updates) - cursor-paginated normalized
  update summaries. Product events require explicit scope at
  \`${origin}/api/events?scope=product-updates\`.
- [Product Updates Health](${origin}/api/updates/health) - independent source
  and target status; it does not contribute to core Editor health.

`
    : "";
  const reportSearchHelp = issueReportSearchEnabled()
    ? "Release-note search also includes cached public Issue Tracker titles and descriptions where available. GET /api/release-notes?q=linux+file+descriptors&version=6000.3.23f1 returns release notes with issueReports source context. Coverage may be partial. Report content reflects its retrieval date, not the release date. Quoted phrases are limited to 128 word positions."
    : "";
  const body = `# Unity Releases

> Independent release-first intelligence hub for Unity editor releases.
> Diff any two Unity editor versions, see every blocker, breaking
> change, API change, package bump, and known issue between them,
> bucketed by impact. Not affiliated with Unity Technologies - data is
> ingested from Unity's public editor release pages, package registry,
> and blog.

${reportSearchHelp ? reportSearchHelp + "\n\n" : ""}## What this site is for

A Unity developer (or an LLM helping one) deciding whether and when to
upgrade. Unity 6 and newer (\`6000.x\` and up) is the primary focus; the
legacy LTS lines are also indexed for upgrade planning, including the
cross-major jump from any of those to Unity 6. The primary surface is a
lane-bucketed diff between two versions; secondary surfaces list the
underlying releases, packages, and Unity blog posts.

${trackedVersions}

Cross-major diffs (e.g. \`2022.3.50f1\` → \`6000.0.74f1\`) are allowed
because that's the upgrade decision most legacy-LTS users care about,
but the lane contents will mix release notes from two independent
product lines, so the output is noisier than a within-major diff.

## Markdown endpoint for LLMs

The most useful resource on this site for an LLM is a structured
markdown diff between two Unity editor versions:

\`GET ${origin}/compare.md?from=<from-version>&to=<to-version>\`

Example:

\`\`\`
${origin}/compare.md?from=6000.0.50f1&to=6000.0.74f1
\`\`\`

Required query parameters:
- \`from\` - the source Unity editor version (e.g. \`6000.0.50f1\` or
  \`2022.3.40f1\`). Must be one of the indexed editor lines listed above.
- \`to\` - the target Unity editor version. Same constraints as \`from\`;
  same-major or cross-major diffs are both supported.

Optional query parameters:
- \`stream\` - restrict in-between releases to a stream. Repeatable.
  Values: \`LTS\`, \`Update/Supported\`, \`beta\`, \`alpha\`. Defaults to
  \`LTS\` if omitted.

Response: \`text/markdown; charset=utf-8\`. The body is bucketed into
lanes (Active known blockers, Breaking changes, Other known issues,
Security & install impact, Package updates, API changes, Fixes,
Improvements, New features, Other changes), with issue-tracker links and
status suffixes (\`open 6000.x.y\`, \`fixed 6000.x.y\`) on every issue ID. Each
per-release bullet carries the release date inline, e.g.
\`- **6000.0.74f1** (2026-04-29) Fixed editor crash on launch\`, so
chronology is available without a second lookup.

If you only need an upgrade summary, this endpoint is the right
starting point. If you need version metadata or a per-release view,
hit the HTML pages below - they render the same data with more
filtering UI.

## Pages (HTML)

- [What’s new in Unity](${origin}/) - the home page. Explore major-release
  features, practical guides, and official documentation.
- [Events](${origin}${UNITY_EVENTS_PATH}) - Unity conference guides and recordings.
${UNITE_EVENTS.map(event => `- [${event.title}](${origin}${event.path}) - ${event.cardSummary}`).join("\n")}
- [Compare versions](${origin}/compare) - pick two versions
  to diff. Same data as \`/compare.md\` rendered with filtering UI.
- [Editor Releases](${origin}/releases) - every indexed Unity editor
  release. Modern LTS lines and historical Update releases are shown by default; current support is described in release guides;
  the chip row adds Beta / Alpha streams and legacy LTS lines. (See the indexed-lines list above for the exact set.)
- [Per-release notes](${origin}/releases/6000.0.74f1) - replace the
  version segment with any indexed release; the body shows lane-bucketed
  release notes for that single release.
- [Packages](${origin}/packages) - latest versions of tracked official
  Unity packages (Input System, Addressables, URP, HDRP, Cinemachine,
  Burst, etc.) with release histories.
- [Issue Explorer](${origin}/issues) - open/known issues ranked by
  mention count; each issue links to a per-issue page
  (\`/issues/<UUM-id>\`) listing every release note that mentioned it.
- [Activity Feed](${origin}/timeline) - chronological feed of ingested
  releases, package versions, news, and ingestion runs.
- [Release Visualizer](${origin}/visualizer) - charts over the release
  corpus: net-fix heat strip, issue lifespans, domain trends.
- [Staff Discussions](${origin}/discussions) - Unity staff posts
  mirrored from discussions.unity.com.
- [Unity GitHub](${origin}/github) - activity across Unity's public
  GitHub repos.
- [News](${origin}/news) - mirror of the official Unity blog. Secondary
  to release intelligence; included for completeness.
- [Resources](${origin}/resources) - official Unity 6 ebooks, videos,
  webinars, and articles.
- [Site Stats](${origin}/stats) - live artifact counts and per-source
  ingestion freshness.
- [Unity Pipeline features and updates](${origin}/whats-new/unity-pipeline) - Editor automation, package changes, and command references.
- [Unity CLI features and updates](${origin}/whats-new/unity-cli) - terminal workflows, CLI changes, and setup.
- [Agentic Coding with Unity guide](${origin}/guides/agentic-coding-with-unity) - coding agents, CLI/Pipeline setup, gameplay tests, CI/CD, deployment, and maintenance workflows.
- [FAQ](${origin}/faq) - explanations of the impact lanes, risk levels,
  data sources, refresh cadence, and filter semantics.

${productUpdates}## Operational

- [Sitemap](${origin}/sitemap.xml)
- [Robots](${origin}/robots.txt)
- [Health](${origin}/api/health) - JSON: data freshness per source

## Conventions

- Issue IDs follow Unity's tracker format (e.g. \`UUM-12345\`) and link
  out to Unity’s source issue URL when available, or
  \`https://issuetracker.unity.com/?q=<id>\` when only an issue ID is known.
- Versions follow Unity's editor scheme: \`<major>.<minor>.<patch><tag>\`
  where \`<tag>\` is \`f<n>\` (final), \`b<n>\` (beta), or \`a<n>\` (alpha).
  Since Unity 6 the major is the generation times 1000, so \`6000.7\` is
  Unity 6.7 and \`7000.0\` would be Unity 7.0; majors below 6000 are the
  older year-based scheme (\`2022.3\`).
- "Lane" = the impact bucket a release-note row falls into (one of the
  ten lanes listed above). "Risk" = independent severity axis (blocker,
  caution, review, info).

## Disclaimer

This site is not affiliated with, endorsed by, or sponsored by Unity
Technologies. "Unity" and the Unity logo are trademarks of Unity
Technologies. For anything authoritative - licensing, support, official
roadmaps - see [unity.com](https://unity.com).
`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=3600"
    }
  });
}
