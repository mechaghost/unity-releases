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

test("health retries clear a transient failure and stop after three bad reads", async () => {
  const { confirmHealth } = await import(moduleUrl);
  const check = vi.fn().mockResolvedValueOnce({ status: "failed" }).mockResolvedValueOnce({ status: "ok" })
    .mockResolvedValue({ status: "failed" });
  expect((await confirmHealth(check, vi.fn())).status).toBe("ok");
  expect(check).toHaveBeenCalledTimes(2);
  expect((await confirmHealth(check, vi.fn())).status).toBe("failed");
  expect(check).toHaveBeenCalledTimes(5);
});

const origin = "https://unityreleases.com";
const url = "https://issuetracker.unity.com/api/v1.0/redirects/guid/UUM-159175";
const link = { url, status: 404, result: "broken", references: [origin + "/releases/7000.0.0a22"] };
const run = { monitor: "links", runId: "15", runUrl: "https://github.com/test" };

test("only confirmed link transitions send mail and an unverified URL cannot trigger recovery", async () => {
  const send = vi.fn();
  let previous = {};
  for (const result of ["broken", "broken", "blocked", "unverified", "reachable", "reachable"]) {
    previous = await reconcile({ ...run, previous, send, report: { origin, results: [{ ...link, result }] } });
    if (result !== "reachable") expect(send).toHaveBeenCalledOnce();
  }
  expect(send.mock.calls.map(([mail]) => mail.key)).toEqual(["unity-releases-links-15-failed", "unity-releases-links-15-recovered"]);
  expect(send.mock.calls[0][0].text).toContain(link.references[0]);
  expect(send.mock.calls[0][0].text).toContain(url);
});

test("health owns ingestion alerts and failed email delivery cannot advance state", async () => {
  const send = vi.fn().mockRejectedValueOnce(new Error("offline"));
  await reconcile({ ...run, send, report: { origin, results: [{ ...link, url: origin + "/api/health" }] } });
  expect(send).not.toHaveBeenCalled();
  const args = { ...run, send, monitor: "health", report: { checks: [{ path: "/api/health", ok: false, error: "poll-resources failed" }] } };
  await expect(reconcile(args)).rejects.toThrow("offline");
  const previous = await reconcile(args);
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  await reconcile({ ...args, previous, report: { checks: [{ ok: true }] } });
  expect(send.mock.calls[2][0].subject).toContain("Recovered");
});

test("a temporary Unity outage is queued, confirmed on a later run, and never silently cleared", async () => {
  const send = vi.fn();
  const report = { origin, results: [{ ...link, status: 503 }] };
  const first = await reconcile({ ...run, send, report });
  expect(first.links[0].pending).toBe(true);
  expect(send).not.toHaveBeenCalled();
  const ok = { origin, results: [{ ...link, status: 200, result: "reachable" }] };
  expect((await reconcile({ ...run, send, report: ok, previous: first })).links).toEqual([]);
  expect(send).not.toHaveBeenCalled();
  const second = await reconcile({ ...run, runId: "16", send, report, previous: first });
  expect(send).toHaveBeenCalledOnce();
  await reconcile({ ...run, runId: "17", send, report, previous: second });
  expect(send).toHaveBeenCalledOnce();
  await reconcile({ ...run, runId: "18", send, report: ok, previous: second });
  expect(send).toHaveBeenCalledTimes(2);
});
