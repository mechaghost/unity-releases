import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const sharp = createRequire(import.meta.url)("sharp");
import { describe, expect, test } from "vitest";
import { formatGuideDate, findReleaseGuide, guideHref, guideNotesHref, guideStatus, guideSupportLines, RELEASE_GUIDES } from "../../src/lib/release-guides";
const at = (day: string) => new Date(`${day}T12:00:00Z`);
const get = (version: string) => RELEASE_GUIDES.find(g => g.version === version)!;

describe("release guides", () => {
  test("launch and review dates keep their published calendar day", () => {
    expect(formatGuideDate("2026-09-01")).toBe("Sep 1, 2026");
    expect(formatGuideDate("2026-10-24")).toBe("Oct 24, 2026");
  });
  test("all eight released Unity 6 families have complete sourced guides", () => {
    expect(RELEASE_GUIDES.map(g => g.version).sort()).toEqual(["6.0", "6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7"]);
    expect(new Set(RELEASE_GUIDES.map(g => g.slug)).size).toBe(RELEASE_GUIDES.length);
    for (const guide of RELEASE_GUIDES) {
      expect(guide.highlights.length).toBeGreaterThan(0);
      expect(guide.source).toMatch(/^https:\/\/(unity\.com|discussions\.unity\.com|docs\.unity\.com)\//);
      expect(guide.reviewed >= guide.released).toBe(true);
      expect(findReleaseGuide(guide.slug)).toBe(guide);
      expect(guideHref(guide)).toBe(`/whats-new/${guide.slug}`);
      expect(guideNotesHref(guide)).toBe(`/explorer?minorLine=6000.${guide.version.split(".")[1]}`);
      for (const item of guide.highlights) {
        expect(item.benefit.length).toBeGreaterThan(20);
        if (item.limitation) expect(item.limitation.length).toBeGreaterThan(10);
      }
      if (guide.kind === "lts") {
        expect(guide.supportThrough).toMatch(/^\d{4}-\d{2}$/);
        expect(guide.extendedThrough! > guide.supportThrough!).toBe(true);
      }
    }
  });
  test("every feature has a distinct, decodable local image with an official source", async () => {
    const features = RELEASE_GUIDES.flatMap(g => g.highlights);
    expect(new Set(features.map(f => f.image.src)).size).toBe(features.length);
    for (const { image } of features) {
      expect(image.alt.length).toBeGreaterThan(10);
      expect(image.source).toMatch(/^https:\/\/(unity\.com|discussions\.unity\.com|docs\.unity(?:3d)?\.com|github\.com\/Unity-Technologies)\//);
      expect(image.original).toMatch(/^https:\/\//);
      expect(image.src).toMatch(/^\/images\/release-guides\/6\.[0-7]-\d+\.webp$/);
      const buffer = readFileSync(resolve("public", image.src.slice(1)));
      const metadata = await sharp(buffer).metadata();
      expect(metadata.format).toBe("webp");
      expect(metadata.width).toBe(image.width);
      expect(metadata.height).toBe(image.height);
      expect(buffer.byteLength).toBeLessThan(300_000);
    }
  });
  test("older Updates are superseded while both LTS lines can remain supported", () => {
    for (const version of ["6.1", "6.2", "6.4", "6.5"]) expect(guideStatus(get(version), at("2026-10-24")).label).toBe("Superseded");
    for (const version of ["6.0", "6.3", "6.6"]) expect(guideStatus(get(version), at("2026-10-24")).label).toBe("Supported now");
  });
  test("month-level LTS deadlines expire without changing the release type", () => {
    expect(guideStatus(get("6.0"), at("2026-10-31")).active).toBe(true);
    expect(guideStatus(get("6.0"), at("2026-11-01"))).toMatchObject({ active: false, label: "Standard support ended" });
    expect(guideStatus(get("6.0"), at("2026-11-01")).detail).toContain("Enterprise and Industry support through October 2027");
    expect(get("6.0").kind).toBe("lts");
  });
  test("an Update cannot claim current support indefinitely without review", () => {
    const guide = { ...get("6.6"), released: "2026-12-12", reviewed: "2026-12-12" };
    const lastReviewed = Date.parse(`${guide.reviewed}T00:00:00Z`);
    const fresh = new Date(lastReviewed + 30 * 86_400_000);
    const stale = new Date(lastReviewed + 31 * 86_400_000);
    expect(guideStatus(guide, fresh).label).toBe("Supported now");
    expect(guideSupportLines(guide, fresh)).toEqual(["Supported until the next stable version releases"]);
    expect(guideStatus(guide, stale).label).toBe("Check current support");
    expect(guideSupportLines(guide, stale)).toEqual([`Support last checked ${formatGuideDate(guide.reviewed)}`]);
  });
  test("a future release is not presented as available", () => {
    expect(guideStatus(get("6.6"), at("2026-08-31")).label).toBe("Upcoming");
    expect(findReleaseGuide("6000.6.0f1")).toBeUndefined();
    expect(findReleaseGuide("unity-99-0")).toBeUndefined();
  });
});

test("support lines separate plans and keep the published LTS months", () => {
  expect(guideSupportLines(get("6.7"), at("2026-12-09"))).toEqual([
    "Personal / Pro: supported through Dec 2028",
    "Enterprise / Industry: supported through Dec 2029"
  ]);
  expect(guideSupportLines(get("6.3"), at("2026-10-24"))).toEqual([
    "Personal / Pro: supported through Dec 2027",
    "Enterprise / Industry: supported through Dec 2028"
  ]);
  expect(guideSupportLines(get("6.0"), at("2026-11-01"))).toEqual([
    "Personal / Pro: support ended Oct 2026",
    "Enterprise / Industry: supported through Oct 2027"
  ]);
});
test("update support ends at the first stable successor, not the newest release", () => {
  expect(guideSupportLines(get("6.6"), at("2026-12-09"))).toEqual(["Support ended Dec 2026"]);
  expect(guideSupportLines(get("6.1"), at("2026-10-24"))).toEqual(["Support ended Aug 2025"]);
  expect(guideSupportLines(get("6.5"), at("2026-08-31"))).toEqual(["Supported until the next stable version releases"]);
  expect(guideSupportLines(get("6.5"), at("2026-09-01"))).toEqual(["Support ended Sep 2026"]);
});
