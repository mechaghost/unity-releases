import { expect, test, vi } from "vitest";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const reconcile = require("../../scripts/health-incident.cjs");
const moduleUrl = new URL("../../scripts/check-health.mjs", import.meta.url).href;

test("HTTP 200 stale, missing coverage, old timestamps and network errors fail monitoring", async () => {
  const { checkHealth } = await import(moduleUrl);
  const now = Date.parse("2026-11-04T12:00:00Z");
  const valid = { status: "ok", checkedAt: new Date(now).toISOString(), databaseConfigured: true, ingestion: [{}], configured: true, ingestionEnabled: true, sources: [{}] };
  expect((await checkHealth("https://example.test", async () => Response.json(valid), now)).status).toBe("ok");
  for (const bad of [{ ...valid, status: "stale" }, { ...valid, ingestion: [] }, { ...valid, ingestionEnabled: false }, { ...valid, checkedAt: "2026-01-01" }]) {
    expect((await checkHealth("https://example.test", async () => Response.json(bad), now)).status).toBe("failed");
  }
  expect((await checkHealth("https://example.test", async () => { throw new Error("offline"); }, now)).status).toBe("failed");
});

function setup() {
  const issues: any[] = [];
  const api = {
    listForRepo: vi.fn(),
    create: vi.fn(async args => {
      const data = { ...args, user: { login: "github-actions[bot]" }, number: issues.length + 1, html_url: "https://example.test/issue" };
      issues.push(data);
      return { data };
    }),
    createComment: vi.fn(),
    update: vi.fn(async args => Object.assign(issues[args.issue_number - 1], args))
  };
  const github = { rest: { issues: api }, paginate: async () => issues.filter(i => i.state !== "closed") };
  const context = { repo: { owner: "test", repo: "repo" }, serverUrl: "https://github.com", runId: 1 };
  const send = vi.fn();
  const check = (failed: boolean, monitor = "health") =>
    reconcile({ github, context, failed, monitor, send, details: "poll-resources failed" });
  return { issues, api, send, check };
}

test("only one email per transition, with independent incidents for each monitor", async () => {
  const { issues, api, send, check } = setup();
  issues.push({ user: { login: "someone" }, body: "<!-- unity-releases-health-monitor-v1 -->" });
  await check(false);
  await check(true);
  await check(true);
  expect(send).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("poll-resources failed") }));
  await check(true, "links");
  await check(false);
  await check(false);
  expect(api.create).toHaveBeenCalledTimes(2);
  expect(api.createComment).toHaveBeenCalledOnce();
  expect(issues.map(i => i.state)).toEqual([undefined, "closed", undefined]);
  expect(send.mock.calls.map(([mail]) => mail.key)).toEqual([
    "unity-releases-health-2-failed", "unity-releases-links-3-failed", "unity-releases-health-2-recovered"
  ]);
});

test("mail errors leave the issue open for the next run to retry", async () => {
  const { api, send, check } = setup();
  send.mockRejectedValueOnce(new Error("offline"));
  await expect(check(true)).rejects.toThrow("offline");
  expect(api.update).not.toHaveBeenCalled();
  await check(true);
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  send.mockRejectedValueOnce(new Error("offline"));
  await expect(check(false)).rejects.toThrow("offline");
  expect(api.createComment).not.toHaveBeenCalled();
  await check(false);
  expect(send.mock.calls[2]).toEqual(send.mock.calls[3]);
  expect(api.create).toHaveBeenCalledOnce();
  expect(api.createComment).toHaveBeenCalledOnce();
});
