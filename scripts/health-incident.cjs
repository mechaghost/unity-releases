const monitors = {
  health: "Production ingestion health",
  links: "Live site links and freshness",
};

async function sendAlert({ subject, text, key }) {
  const { ALERT_RESEND_KEY, ALERT_TO } = process.env;
  if (!ALERT_RESEND_KEY || !ALERT_TO) throw new Error("Missing monitoring email secrets");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + ALERT_RESEND_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": key
    },
    body: JSON.stringify({ from: "Unity Releases <alerts@unityreleases.com>", to: [ALERT_TO], subject, text }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok || !(await response.json()).id) throw new Error("Alert delivery failed, HTTP " + response.status);
}

const { readFile, writeFile, appendFile } = require("node:fs/promises");

// A rotating sample or a blocked request cannot prove that a reported link recovered.
function linkFindings(report, previous) {
  const origin = report.origin;
  const health = new Set(["/api/health", "/api/updates/health"].map(path => origin + path));
  const results = new Map(report.results.map(row => [row.url, row]));
  const links = new Map();
  const prior = new Map((previous.links ?? []).map(row => [row.url, row]));
  for (const row of report.results) {
    if (health.has(row.url)) continue; // The health monitor owns these alerts.
    if (row.result === "broken" || (row.result === "blocked" && new URL(row.url).origin === origin)) {
      // External service outages must survive both retries and a later daily check.
      const transient = new URL(row.url).origin !== origin && (row.status === 408 || row.status >= 500);
      links.set(row.url, { ...row, pending: transient && !prior.has(row.url) });
    }
  }
  for (const old of previous.links ?? []) {
    if (links.has(old.url)) continue;
    const current = results.get(old.url);
    if (current?.result === "reachable") continue;
    const base = new URL(old.url);
    base.hash = "";
    if (!current && old.reason === "Missing fragment target" && results.get(base.href)?.result === "reachable") continue;
    // A fresh crawl may find that the referring pages no longer contain this link.
    if (!current && old.references.length && old.references.every(ref => results.get(ref)?.result === "reachable")) continue;
    links.set(old.url, old);
  }
  return [...links.values()];
}

async function reconcile({ monitor, report, previous = {}, runId, runUrl, send = sendAlert }) {
  if (!Object.hasOwn(monitors, monitor)) throw new Error("Unknown monitor");
  const links = monitor === "links" ? linkFindings(report, previous) : [];
  const problems = monitor === "health"
    ? report.checks.filter(c => !c.ok).map(c => c.path + " " + c.error)
    : links.filter(r => !r.pending).map(r => [r.status, r.url, r.reason, "linked from", ...r.references].filter(Boolean).join(" "));
  const failed = problems.length > 0;
  const previousUrls = new Set((previous.links ?? []).filter(r => !r.pending).map(r => r.url));
  const newLinks = links.some(r => !r.pending && !previousUrls.has(r.url));
  const incident = previous.incident || runId;
  if (failed !== Boolean(previous.incident) || newLinks) {
    const subject = "[Unity Releases] " + (failed ? "Failed" : "Recovered") + " – " + monitors[monitor];
    const summary = failed ? problems.slice(0, 10).join("\n") : monitors[monitor] + " passed again.";
    await send({ subject, text: summary + "\n\n" + runUrl,
      key: "unity-releases-" + monitor + "-" + (failed ? runId : incident) + (failed ? "-failed" : "-recovered") });
  }
  return { incident: failed ? incident : null, links };
}

async function main() {
  const { MONITOR: monitor, GITHUB_RUN_ID: runId, GITHUB_SERVER_URL, GITHUB_REPOSITORY } = process.env;
  const runUrl = GITHUB_SERVER_URL + "/" + GITHUB_REPOSITORY + "/actions/runs/" + runId;
  const path = ".artifacts/state.json";
  let previous = {};
  try { previous = JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const file = monitor === "health" ? "health.json" : "link-check.json";
  const report = JSON.parse(await readFile(".artifacts/" + file, "utf8"));
  const state = await reconcile({ monitor, report, previous, runId, runUrl });
  await writeFile(path, JSON.stringify(state));
  const message = state.incident ? "Confirmed problem. See the attached report." : "No open alerts.";
  if (state.incident) console.log("::warning::" + message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, "\n" + message + "\n");
}

module.exports = reconcile;
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
