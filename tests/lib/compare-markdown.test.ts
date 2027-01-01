import { describe, expect, test } from "vitest";

import { compareToMarkdown } from "../../src/lib/compare-markdown";

const noStatuses = new Map();

describe("compareToMarkdown", () => {
  test.each(["by-release", "by-issue"] as const)("preserves real source slugs in %s exports", mode => {
    const source = "https://issuetracker.unity3d.com/issues/crash-on-mono-log-write-logfile-when-more-than-one-copy-of-bee-backend-is-running";
    const md = compareToMarkdown({fromVersion:"6000.3.26f1",toVersion:"6000.3.27f1",lanes:[{id:"fixes",title:"Fixes",mode,totalCount:1,rows:[{version:"6000.3.27f1",body:"Crash fixed",issue_ids:["UUM-142773"],issue_links_json:[{id:"UUM-142773",url:source}],release_date:null}]}]});
    expect(md).toContain(`[UUM-142773](${source})`);
    expect(md).not.toContain("?q=");
  });

  test.each(["by-release", "by-issue"] as const)("keeps UUM-85399 without its removed tracker link in %s exports", mode => {
    const url = "https://issuetracker.unity3d.com/issues/the-player-does-not-receive-gamepad-input-when-the-window-is-in-the-background";
    const row = {
      version: "6000.1.0b4", body: "Changed canRunInBackground to false for Windows Gaming Input gamepads.",
      issue_ids: ["UUM-85399"], issue_links_json: [{ id: "UUM-85399", url }], release_date: null
    };
    const md = compareToMarkdown({
      fromVersion: "6000.1.0b1", toVersion: row.version,
      lanes: [{ id: "changes", title: "Changes", mode, totalCount: 1, rows: [row] }]
    });
    expect(md).toContain(row.body);
    expect(md).toContain("UUM-85399 (Source unavailable)");
    expect(md).not.toContain(url);
  });

  test.each(["by-release", "by-issue"] as const)("keeps UUM-15361 without its removed tracker link in %s exports", mode => {
    const url = "https://issuetracker.unity3d.com/issues/unable-to-get-textureoverridesettings-from-buildpipeline-dot-getbuildtargetname-when-trying-to-pass-in-the-platform-string";
    const row = {
      version: "2021.3.14f1", body: "Fixed an issue where TextureImporter.GetPlatformTextureSettings would not perform fix-up on the platform string argument correctly.",
      issue_ids: ["UUM-15361"], issue_links_json: [{ id: "UUM-15361", url }], release_date: null
    };
    const md = compareToMarkdown({
      fromVersion: "2021.3.13f1", toVersion: row.version,
      lanes: [{ id: "fixes", title: "Fixes", mode, totalCount: 1, rows: [row] }]
    });
    expect(md).toContain(row.body);
    expect(md).toContain("UUM-15361 (Source unavailable)");
    expect(md).not.toContain(url);
  });

  test("explains the limit of cross-line comparisons", () => {
    const md = compareToMarkdown({ fromVersion: "6000.0.85f1", toVersion: "6000.3.0f1", lanes: [] });
    expect(md).toContain("A listed fix is not proof it was included in the target version");
    const sameLine = compareToMarkdown({ fromVersion: "6000.0.84f1", toVersion: "6000.0.85f1", lanes: [] });
    expect(sameLine).not.toContain("across Editor lines");
  });

  test("renders the version range header and skips empty lanes", () => {
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      lanes: [],
      issueStatuses: noStatuses
    });
    expect(md).toContain("# Unity 6000.0.43f1 → 6000.0.74f1");
    expect(md).toContain("_No notable changes in this range._");
  });

  test("renders by-issue lanes with deduped bullets and seen-in range", () => {
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: new Map(),
      lanes: [
        {
          id: "blockers",
          title: "Active known blockers",
          mode: "by-issue",
          totalCount: 1,
          rows: [
            {
              version: "6000.0.61f1",
              body: "Crash on tlsf_free (UUM-141061)",
              issue_ids: ["UUM-141061"],
              release_date: "2026-04-01"
            },
            {
              version: "6000.0.74f1",
              body: "Crash on tlsf_free (UUM-141061)",
              issue_ids: ["UUM-141061"],
              release_date: "2026-04-29"
            }
          ]
        }
      ]
    });
    expect(md).toContain("## Active known blockers (1)");
    expect(md).toContain("- Crash on tlsf_free");
    expect(md).toContain("[UUM-141061](https://issuetracker.unity.com/?q=UUM-141061)");
    expect(md).toContain("seen 6000.0.61f1 → 6000.0.74f1 (2 mentions)");
  });

  test("appends the derived issue status when provided", () => {
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: new Map([
        [
          "UUM-100218",
          {
            kind: "regressed" as const,
            knownVersion: "6000.0.64f1",
            knownReleaseDate: "2025-12-10",
            lastFixedVersion: "6000.2.0f1",
            lastFixedReleaseDate: "2025-08-12"
          }
        ]
      ]),
      lanes: [
        {
          id: "known",
          title: "Other known issues",
          mode: "by-issue",
          totalCount: 1,
          rows: [
            {
              version: "6000.0.64f1",
              body: "Silent crash when opening a specific project",
              issue_ids: ["UUM-100218"],
              release_date: "2025-12-10"
            }
          ]
        }
      ]
    });
    expect(md).toContain("(regressed 6000.0.64f1)");
  });

  test("renders by-release lanes with version-prefixed bullets", () => {
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: noStatuses,
      lanes: [
        {
          id: "fix",
          title: "Fixes",
          mode: "by-release",
          totalCount: 1,
          rows: [
            {
              version: "6000.0.74f1",
              body: "Fixed editor crash on launch",
              issue_ids: [],
              release_date: "2026-04-29"
            }
          ]
        }
      ]
    });
    expect(md).toContain("- **6000.0.74f1** (2026-04-29) Fixed editor crash on launch");
  });

  test("omits the date suffix when release_date is null", () => {
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: noStatuses,
      lanes: [
        {
          id: "fix",
          title: "Fixes",
          mode: "by-release",
          totalCount: 1,
          rows: [
            {
              version: "6000.0.74f1",
              body: "Fixed something",
              issue_ids: [],
              release_date: null
            }
          ]
        }
      ]
    });
    expect(md).toContain("- **6000.0.74f1** Fixed something");
    expect(md).not.toMatch(/\(\)/);
  });

  test("renders by-package lanes as one bullet per unique package", () => {
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: noStatuses,
      lanes: [
        {
          id: "package",
          title: "Package updates",
          mode: "by-package",
          totalCount: 2,
          rows: [
            {
              version: "6000.0.74f1",
              body: "",
              issue_ids: [],
              package_names: ["com.unity.inputsystem", "com.unity.addressables"],
              release_date: "2026-04-29"
            },
            {
              version: "6000.0.73f1",
              body: "",
              issue_ids: [],
              package_names: ["com.unity.inputsystem"],
              release_date: "2026-04-22"
            }
          ]
        }
      ]
    });
    expect(md).toContain("- `com.unity.inputsystem` updated in 6000.0.74f1 (2026-04-29)");
    expect(md).toContain("- `com.unity.addressables` updated in 6000.0.74f1 (2026-04-29)");
    // Same package mentioned again should not produce a duplicate bullet.
    expect(md.match(/com\.unity\.inputsystem/g)?.length).toBe(1);
  });

  test("renders every row when rowsPerLane is null (full export)", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      version: `6000.0.${60 + i}f1`,
      body: `Fix ${i}`,
      issue_ids: [],
      release_date: null
    }));
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: noStatuses,
      rowsPerLane: null,
      lanes: [
        {
          id: "fix",
          title: "Fixes",
          mode: "by-release",
          totalCount: 12,
          rows
        }
      ]
    });
    for (let i = 0; i < 12; i += 1) {
      expect(md).toContain(`Fix ${i}`);
    }
    expect(md).not.toContain("more not shown");
  });

  test("caps each lane at rowsPerLane and notes the truncation", () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
      version: `6000.0.7${i}f1`,
      body: `Fix ${i}`,
      issue_ids: [],
      release_date: null
    }));
    const md = compareToMarkdown({
      fromVersion: "6000.0.43f1",
      toVersion: "6000.0.74f1",
      issueStatuses: noStatuses,
      rowsPerLane: 2,
      lanes: [
        {
          id: "fix",
          title: "Fixes",
          mode: "by-release",
          totalCount: 5,
          rows
        }
      ]
    });
    expect(md).toContain("Fix 0");
    expect(md).toContain("Fix 1");
    expect(md).not.toContain("Fix 2");
    expect(md).toContain("_…3 more not shown._");
  });
});
