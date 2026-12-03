import { seedIssueReportFixture } from "./issue-report-fixture";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { testSearchPath } from "./test-extensions";
import { baseDatabaseUrl, E2E_SCHEMA } from "./test-database";

const { Client } = pg;

export async function setupE2eDatabase() {
  const client = new Client({ connectionString: baseDatabaseUrl() });
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS ${E2E_SCHEMA} CASCADE`);
    await client.query(`CREATE SCHEMA ${E2E_SCHEMA}`);
    await client.query(`SET search_path TO ${await testSearchPath(client, E2E_SCHEMA)}`);

    const schema = await readFile(join(process.cwd(), "src/lib/db/schema.sql"), "utf8");
    const fixture = await readFile(join(process.cwd(), "tests/e2e/core-regression.sql"), "utf8");
    const historyFixture = await readFile(join(process.cwd(), "tests/e2e/audit-history.sql"), "utf8");
    await client.query(schema);
    await client.query(fixture);
    await client.query(historyFixture);
    if (process.env.ISSUE_REPORT_SEARCH_ENABLED === "true") await seedIssueReportFixture(client);
    console.log(`E2E database fixture ready in schema ${E2E_SCHEMA}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setupE2eDatabase().then(async () => {
    // Next keeps cached query results across builds, even when fixtures change.
    if (process.env.NEXT_DIST_DIR === ".next-e2e") {
      await rm(join(process.cwd(), ".next-e2e", "cache", "fetch-cache"), { recursive: true, force: true });
    }
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
