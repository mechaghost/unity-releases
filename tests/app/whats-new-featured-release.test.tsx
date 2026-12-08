import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import WhatsNewPage from "../../src/app/whats-new/page";
import PastReleasesPage from "../../src/app/whats-new/past-releases/page";
import { Unity67Preview } from "../../src/app/whats-new/Unity67Preview";
import { getTrackedVersionLines } from "../../src/lib/db/repositories";
import { RELEASE_GUIDES, type ReleaseGuide } from "../../src/lib/release-guides";

const fixtures = vi.hoisted(() => ({ guides: [] as ReleaseGuide[] }));
vi.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }));
vi.mock("../../src/lib/db/repositories", () => ({ getTrackedVersionLines: vi.fn() }));
vi.mock("../../src/lib/last-data-update", () => ({ lastDataUpdate: async () => null }));
vi.mock("../../src/app/whats-new/MoreUpdates", () => ({ MoreUpdates: () => null }));
vi.mock("../../src/app/whats-new/by-feature/EngineFeatureCards", () => ({ EngineFeatureCards: () => null }));
vi.mock("../../src/lib/release-guides", async importOriginal => {
  const actual = await importOriginal<typeof import("../../src/lib/release-guides")>();
  fixtures.guides.push(...actual.RELEASE_GUIDES);
  return { ...actual, RELEASE_GUIDES: fixtures.guides };
});

const trackedLines = vi.mocked(getTrackedVersionLines);

afterEach(() => {
  trackedLines.mockReset();
  vi.restoreAllMocks();
});

async function renderOverview() {
  const $ = load(renderToStaticMarkup(await WhatsNewPage()));
  return $("#release-guides .guide-card");
}

test("features a beta until an indexed final build is available", async () => {
  trackedLines.mockResolvedValue([{ minorLine: "6000.7", latestVersion: "6000.7.0b11", stream: "beta", releaseCount: 1 }]);
  const card = (await renderOverview()).first();
  expect(card.find("h2").text()).toBe("Unity 6.7");
  expect(card.find("a").attr("aria-label")).toBe("Explore the Unity 6.7 beta");
  expect(card.find("a").attr("href")).toBe("/whats-new/unity-6-7");
  expect(card.find(".guide-badge").text()).toBe("Beta");
});

test("keeps the guide featured and links to stable notes after a final build is indexed", async () => {
  trackedLines.mockResolvedValue([{ minorLine: "6000.7", latestVersion: "6000.7.0f1", stream: "LTS", releaseCount: 2 }]);
  const cards = await renderOverview();
  const card = cards.first();
  expect(card.find("h2").text()).toBe("Unity 6.7 LTS");
  expect(card.find("a").attr("href")).toBe("/whats-new/unity-6-7");
  expect(card.find(".guide-badge").text()).toBe("Stable release");
  expect(cards.find('a[href="/whats-new/unity-6-6"]')).toHaveLength(0);

  const preview = load(renderToStaticMarkup(await Unity67Preview()));
  expect(preview('a[href="/releases/6000.7.0f1"]').text()).toBe("Release notes");
  expect(preview(".guide-badges").first().text()).toContain("Long-term support");

  const $ = load(renderToStaticMarkup(await PastReleasesPage()));
  const superseded = $('a[href="/whats-new/unity-6-6"]');
  expect(superseded.find(".guide-badges").text()).toContain("Superseded");
  expect(superseded.find(".guide-card-support").text()).toBe("Replaced by Unity 6.7");
});

test("gives the published Unity 6.7 guide priority over the indexed release", async () => {
  fixtures.guides.unshift({ ...RELEASE_GUIDES[0], version: "6.7", slug: "unity-6-7", kind: "lts" });
  try {
    const cards = await renderOverview();
    expect(cards.first().find("a").attr("href")).toBe("/whats-new/unity-6-7");
    expect(cards.find('a[href="/whats-new/unity-6-7"]')).toHaveLength(1);
    expect(trackedLines).not.toHaveBeenCalled();
  } finally {
    fixtures.guides.shift();
  }
});

test("keeps a stage-neutral overview when the indexed release is unavailable", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  trackedLines.mockRejectedValue(new Error("Offline"));
  const card = (await renderOverview()).first();
  expect(card.find("a").attr("aria-label")).toBe("View what’s new in Unity 6.7");
  expect(card.find(".guide-badge")).toHaveLength(0);
});

test.each([
  { status: "an empty index", lines: [] },
  { status: "an alpha-only index", lines: [{ minorLine: "6000.7", latestVersion: "6000.7.0a6", stream: "alpha", releaseCount: 1 }] }
])("keeps a stage-neutral overview with $status", async ({ lines }) => {
  trackedLines.mockResolvedValue(lines);
  const card = (await renderOverview()).first();
  expect(card.find("a").attr("aria-label")).toBe("View what’s new in Unity 6.7");
  expect(card.find(".guide-badge")).toHaveLength(0);
});
