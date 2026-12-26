// Launch only against an isolated single-node replica set, never a running customer installation.
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { strict as assert } from "node:assert";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
const root = fileURLToPath(new URL("../../front-end/", import.meta.url));
const appOrigin = "http://127.0.0.1:3300";
const apiHost = "http://127.0.0.1:3310";
const replica = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: "wiredTiger" },
  instanceOpts: [{ args: ["--nounixsocket"] }],
});
const secret = () => randomBytes(32).toString("hex");
const env = {
  ...process.env,
  NODE_ENV: "production",
  MONGODB_URI: replica.getUri("growth2_browser"),
  APP_ORIGIN: appOrigin,
  API_HOST: apiHost,
  BACKEND_PORT: "3310",
  ENCRYPTION_KEY: secret(),
  JWT_SECRET: secret(),
  GROWTH2_SIGNING_SECRET: secret(),
  CRON_ENABLED: "0",
  DISABLE_TELEMETRY: "true",
  DISABLE_PYTHON_MONITOR: "true",
  GB_STATS_ENGINE_MIN_POOL_SIZE: "0",
};
const processes = [];
let browser;
async function ready(url) {
  const started = Date.now();
  while (Date.now() - started < 60000) {
    if (processes.some((p) => p.exitCode !== null))
      throw new Error("Application process stopped before startup.");
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) return;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED" && error.name !== "TimeoutError")
        throw error;
    }
    await delay(500);
  }
  throw new Error("Server did not become ready at " + url);
}
try {
  const apiDir = fileURLToPath(new URL("../", import.meta.url));
  processes.push(
    spawn(process.execPath, ["dist/server.js"], {
      cwd: apiDir,
      env,
      stdio: "inherit",
    }),
  );
  processes.push(
    spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "-H",
        "127.0.0.1",
        "-p",
        "3300",
      ],
      { cwd: root, env, stdio: "inherit" },
    ),
  );
  await Promise.all([
    ready(apiHost + "/healthz"),
    ready(apiHost + "/auth/hasorgs"),
    ready(appOrigin + "/api/init"),
  ]);
  browser = await chromium.launch({
    executablePath: process.env.GROWTH2_CHROMIUM,
    headless: true,
  });
  const context = await browser.newContext();
  const registration = await context.request.post(apiHost + "/auth/firsttime", {
    headers: { origin: appOrigin },
    data: {
      email: "operator@example.org",
      companyname: "Test workspace",
      name: "Operator",
      password: "Test!" + secret(),
    },
  });
  assert.ok(
    registration.ok(),
    "Fresh installation registration returned " + registration.status(),
  );
  const errors = [];
  function monitor(page) {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (res) => {
      if (
        res.status() >= 400 &&
        res.url().startsWith(apiHost + "/api/v2/growth2_0/")
      )
        errors.push(res.status() + " " + new URL(res.url()).pathname);
    });
    page.setDefaultTimeout(45000);
    return page;
  }
  const page = monitor(await context.newPage());
  await page.goto(appOrigin + "/growth2", { waitUntil: "domcontentloaded" });
  await page.getByText("80 of 80 features").waitFor();
  assert.equal(
    await page.locator('main a[href*="/growth2/batch-"]').count(),
    80,
  );
  const installed = readdirSync(new URL("./growth2/", import.meta.url)).filter(
    (name) => /^r16F[0-9]{2}\.analysis\.test\.ts$/.test(name),
  );
  assert.ok(installed.length, "No analysis suites");
  for (const entry of installed) {
    const id = "R16-F" + entry.slice(4, 6);
    const href = await page
      .locator("main a")
      .filter({ hasText: id + " · Batch" })
      .getAttribute("href");
    assert.ok(href);
    const run = monitor(await context.newPage());
    await run.goto(appOrigin + href, { waitUntil: "domcontentloaded" });
    const action = (name) => run.getByRole("button", { name, exact: true });
    await action("Run analysis").click();
    await run.getByText("Enter Name.").waitFor();
    await action("Load analysis example").click();
    await action("Run analysis").click();
    await run.getByText("Analysis complete.").waitFor();
    await run.getByRole("region", { name: "Analysis result" }).waitFor();
    await run.reload({ waitUntil: "domcontentloaded" });
    await action("View result").click();
    await run.getByText("Result loaded.").waitFor();
    await action("Archive result").click();
    await action("Restore result").click();
    await action("Archive result").waitFor();
    run.once("dialog", (dialog) => dialog.accept());
    await action("Delete result").click();
    await run.getByText("Result deleted.").waitFor();
    await run.getByText("No saved analyses on this page.").waitFor();
    await run.close();
    assert.deepEqual(errors, []);
    console.log("Analysis passed", id);
  }
  await page.close();
  for (let batch = 1; batch <= 16; batch++) {
    const page = monitor(await context.newPage());
    await page.goto(appOrigin + "/growth2/batch-" + batch, {
      waitUntil: "domcontentloaded",
    });
    await page.getByText("No saved configurations on this page.").waitFor();
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Load example").click();
    await button("Save configuration").click();
    await page.getByText("Configuration saved.").waitFor();
    await button("Archive").click();
    await page.getByText("ARCHIVED · v2").waitFor();
    await button("Restore").click();
    await page.getByText("ACTIVE · v3").waitFor();
    await button("Pause execution").click();
    await button("Resume execution").click();
    await button("Pause execution").waitFor();
    page.once("dialog", (dialog) => dialog.accept());
    await button("Delete").click();
    await page.getByText("No saved configurations on this page.").waitFor();
    await page.close();
    assert.deepEqual(errors, []);
    console.log("Batch", batch, "passed");
  }
} finally {
  await browser?.close();
  await Promise.all(
    processes.map(async (p) => {
      if (p.exitCode === null && p.signalCode === null) {
        const done = once(p, "exit");
        p.kill("SIGTERM");
        await done;
      }
    }),
  );
  await replica.stop();
}
