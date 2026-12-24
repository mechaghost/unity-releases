const monitors = {
  health: "Production ingestion health",
  links: "Live site links and freshness",
  verification: "Main branch verification"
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

// Record acceptance only after Resend succeeds so later checks retry failed sends.
module.exports = async function reconcile({ github, context, failed, details, monitor = "health", send = sendAlert }) {
  if (!Object.hasOwn(monitors, monitor)) throw new Error("Unknown monitor");
  const title = monitors[monitor];
  const marker = "<!-- unity-releases-" + monitor + "-monitor-v1 -->";
  const sent = "<!-- failure-email-accepted -->";
  const repo = { owner: context.repo.owner, repo: context.repo.repo };
  const api = github.rest.issues;
  const issues = await github.paginate(api.listForRepo, { ...repo, state: "open", per_page: 100 });
  let incident = issues.find(issue => !issue.pull_request && issue.user?.login === "github-actions[bot]" && issue.body?.includes(marker));
  const runUrl = `${context.serverUrl}/${repo.owner}/${repo.repo}/actions/runs/${context.runId}`;
  if (!incident) {
    if (!failed) return;
    const body = `${marker}\n\n${details}\n\n[Check results](${runUrl})\n\nThis issue closes automatically after recovery.`;
    incident = (await api.create({ ...repo, title: title + " needs attention", body })).data;
  }
  const target = { ...repo, issue_number: incident.number };
  const key = "unity-releases-" + monitor + "-" + incident.number;
  if (!incident.body.includes(sent)) {
    await send({ subject: "[Unity Releases] Failed – " + title, key: key + "-failed",
      text: incident.body.replace(marker, "").trim() + "\n\n" + incident.html_url });
    await api.update({ ...target, body: incident.body + "\n" + sent });
  }
  if (!failed) {
    await send({ subject: "[Unity Releases] Recovered – " + title, key: key + "-recovered",
      text: title + " passed again.\n\n" + incident.html_url });
    await api.createComment({ ...target, body: `Recovered. [Successful check](${runUrl})` });
    await api.update({ ...target, state: "closed", state_reason: "completed" });
  }
};
