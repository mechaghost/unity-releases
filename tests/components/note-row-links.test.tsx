import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { NoteRow, type NoteRowData } from "../../src/app/_components/NoteRow";

vi.mock("../../src/lib/db/client", () => ({
  query: vi.fn(async () => ({ rows: [{version:"6000.3.27f1"}] }))
}));
vi.mock("../../src/app/_components/HoverInfo", () => ({
  HoverInfo: ({children}: {children: React.ReactNode}) => <>{children}</>
}));

function note(overrides: Partial<NoteRowData> = {}): NoteRowData {
  return {id:1,version:"6000.3.27f1",section:"Fixes",area:null,body:"Fixed in 6000.3.27f1; backported to 7000.0.0a13.",impact_kind:"fix",risk_level:"info",platforms:[],package_names:[],issue_ids:[],issue_links_json:[],...overrides};
}

describe("release-note links only target indexed builds", () => {
  test("inline known versions link while future/unindexed builds stay readable text", async () => {
    const html=renderToStaticMarkup(await NoteRow({row:note()}));
    expect(html).toContain('href="/releases/6000.3.27f1"');
    expect(html).toContain('7000.0.0a13');
    expect(html).not.toContain('href="/releases/7000.0.0a13"');
  });
  test("known-issue leading versions and backport area lists use the same guard", async () => {
    const html=renderToStaticMarkup(await NoteRow({row:note({section:"Known Issues",impact_kind:"known_issue",body:"7000.0.0a13: Crash while building.",area:"6000.3.27f1,7000.0.0a14"})}));
    expect(html).toContain('href="/releases/6000.3.27f1"');
    expect(html).toContain('7000.0.0a13');
    expect(html).toContain('7000.0.0a14');
    expect(html).not.toMatch(/href="\/releases\/7000\./);
  });
});

test("UUM-54561's stored release-note text and history survive its unavailable source", async () => {
  const url = "https://issuetracker.unity3d.com/issues/particles-calling-setdirty-from-a-thread-causes-crashes";
  const body = "Fixed regression that was causing a crash in ParticleSystem Stop() when called outside of main thread.";
  const row = note({version:"2022.3.13f1",body,area:"Particles",issue_ids:["UUM-54561"],issue_links_json:[{id:"UUM-54561",url}]});
  const original = JSON.stringify(row);
  const html = renderToStaticMarkup(await NoteRow({row}));
  expect(html).toContain(body);
  expect(html).toContain("UUM-54561");
  expect(html).toContain("Source unavailable");
  expect(html).toContain(`Original URL: ${url}`);
  expect(html).not.toContain(`href="${url}"`);
  expect(html).toContain('href="/issues/UUM-54561"');
  expect(JSON.stringify(row)).toBe(original);
});


test.each([
  {
    issueId: "UUM-15361", version: "2021.3.14f1", area: "Editor",
    section: "Fixes", impact_kind: "fix",
    url: "https://issuetracker.unity3d.com/issues/unable-to-get-textureoverridesettings-from-buildpipeline-dot-getbuildtargetname-when-trying-to-pass-in-the-platform-string",
    body: "Fixed an issue where TextureImporter.GetPlatformTextureSettings would not perform fix-up on the platform string argument correctly."
  },
  {
    issueId: "UUM-15361", version: "2020.3.42f1", area: "Editor",
    section: "Fixes", impact_kind: "fix",
    url: "https://issuetracker.unity3d.com/issues/unable-to-get-textureoverridesettings-from-buildpipeline-dot-getbuildtargetname-when-trying-to-pass-in-the-platform-string",
    body: "Fixed an issue where TextureImporter.GetPlatformTextureSettings would not perform fix-up on the platform string argument correctly."
  },
  {
    issueId: "UUM-85399", version: "6000.1.0b4", area: "Editor",
    section: "Changes", impact_kind: "change",
    url: "https://issuetracker.unity3d.com/issues/the-player-does-not-receive-gamepad-input-when-the-window-is-in-the-background",
    body: "Changed canRunInBackground to false for Windows Gaming Input gamepads since they cannot be used while the application is in background."
  },
  {
    issueId: "UUM-67108", version: "6000.0.0b12", area: "License",
    section: "Known Issues", impact_kind: "known_issue",
    url: "https://issuetracker.unity3d.com/issues/hub-crashes-if-the-user-is-marked-as-non-compliant-in-the-genesis-backend",
    body: "Hub crashes if the user is marked as non-compliant in the genesis backend"
  },
  {
    issueId: "UUM-37468", version: "2022.3.3f1", area: "Shaders",
    section: "Fixes", impact_kind: "fix",
    url: "https://issuetracker.unity3d.com/issues/incompatible-keyword-states-error",
    body: 'Fixed "State comes from an incompatible keyword space" error when using dynamic branching with use pass or fallbacks.'
  }
])("$issueId preserves historical content and provenance for its missing source", async ({issueId, url, body, ...fields}) => {
  const row = note({...fields, body, issue_ids: [issueId], issue_links_json: [{id: issueId, url}]});
  const original = JSON.stringify(row);
  const html = renderToStaticMarkup(await NoteRow({row}));
  expect(html).toContain(body.replaceAll('"', "&quot;"));
  expect(html).toContain(issueId);
  expect(html).toContain("Source unavailable");
  expect(html).toContain(`Original URL: ${url}`);
  expect(html).not.toContain(`href="${url}"`);
  expect(html).toContain(`href="/issues/${issueId}"`);
  expect(JSON.stringify(row)).toBe(original);
});
