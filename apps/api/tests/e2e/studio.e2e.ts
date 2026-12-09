import { randomUUID } from "node:crypto";
import { PostgresGenerationJobs } from "../../src/discovery/generation-jobs.js";
import { VoiceStore } from "../../src/voice/store.js";
import { config } from "../voice-fixtures.js";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import {
  studioArtifactsSchema,
  studioClaimsSchema,
  studioInterviewSchema,
} from "@handovr/contracts";
import {
  dispatchArtifacts,
  exceptionText,
  followUp,
  signedInterview,
  studioFixture,
} from "../studio-fixture.js";

let fixture: Awaited<ReturnType<typeof studioFixture>>;
test.beforeEach(async () => {
  fixture = await studioFixture(4301);
});
test.afterEach(async () => {
  await fixture?.close();
});

async function signIn(page: Page, credentials = fixture.credentials) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(credentials.username);
  await page.getByLabel("Password").fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}
async function shot(page: Page, info: TestInfo, name: string, redact = false) {
  const folder = process.env.STUDIO_SCREENSHOTS_DIR;
  if (folder) await mkdir(folder, { recursive: true });
  await page.evaluate("window.scrollTo(0, 0)");
  await page.screenshot({
    path: folder ? join(folder, name + ".png") : info.outputPath(name + ".png"),
    fullPage: false,
    animations: "disabled",
    ...(redact && {
      mask: [page.locator(".invite-code")],
      maskColor: "#546d66",
    }),
  });
}
async function setupProject(page: Page, info?: TestInfo) {
  await page.getByRole("link", { name: "+ New project", exact: true }).click();
  await page.getByLabel("Project name").fill("Supplier onboarding");
  await page
    .getByLabel("Business objective")
    .fill(
      "Capture supplier checks, emergency exceptions, approvals, and expiry ownership.",
    );
  if (info) await shot(page, info, "02-project-setup");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(
    page.getByText("Project created.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "+ Add participant", exact: true })
    .click();
  await page.getByLabel("Participant name").fill("Alex Morgan");
  await page
    .getByRole("button", { name: "Add participant", exact: true })
    .click();
  await expect(
    page.getByText("Participant added.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "+ Create interview", exact: true })
    .click();
  await expect(page.getByLabel("Duration in seconds")).toHaveValue("240");
  await page
    .getByRole("button", { name: "Create interview", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Interview with Alex Morgan" }),
  ).toBeVisible();
  const url = page.url();
  const id = decodeURIComponent(new URL(url).pathname.split("/").at(-1)!);
  return { url, id };
}
async function issue(page: Page, replace = false, info?: TestInfo) {
  await page
    .getByRole("button", {
      name: replace ? "Replace invitation" : "Issue invitation",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Confirm issuance", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Invitation issued" });
  await expect(dialog).toBeVisible();
  if (info) await shot(page, info, "03-invitation", true);
  const code = await dialog.locator(".invite-code").textContent();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  if (!code) throw new Error("No ephemeral invitation code");
  return code;
}

test("authenticates, reloads a scoped dashboard and invalidates logout", async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByText("No activity yet")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("navigation", { name: "Primary navigation" }),
  ).toBeVisible();
  expect(
    await page.evaluate<number>("document.documentElement.scrollWidth"),
  ).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to Studio" }),
  ).toBeVisible();
  await page.goto("/projects");
  await expect(
    page.getByRole("heading", { name: "Sign in to Studio" }),
  ).toBeVisible();
  expect((await page.request.get("/api/projects")).status()).toBe(401);
});

test("persists the browser-to-Relay-to-artifacts, review, regeneration and history journey", async ({
  page,
  browser,
}, info) => {
  await signIn(page);
  const { url, id } = await setupProject(page, info);
  const original = await issue(page, false, info);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Replace invitation" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    await (
      await page.request.get("/api/interviews/" + encodeURIComponent(id))
    ).text(),
  ).not.toContain(original);
  const active = await issue(page, true);
  await signedInterview(fixture.app, active);
  expect(await dispatchArtifacts(fixture.app)).toBe("succeeded");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Discovery coverage" }),
  ).toBeVisible();
  await expect(page.getByText(followUp, { exact: true })).toBeVisible();
  await shot(page, info, "04-interview-coverage");
  const status = studioInterviewSchema.parse(
    await (
      await page.request.get("/api/interviews/" + encodeURIComponent(id))
    ).json(),
  );
  expect(status.consentStatus).toBe("granted");
  expect(status.status).toBe("completed");
  expect(status.generation?.status).toBe("succeeded");
  const workspace = page.getByRole("navigation", {
    name: "Interview workspace",
    exact: true,
  });
  await workspace.getByRole("link", { name: "Artifacts", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Knowledge document", exact: true }),
  ).toBeVisible();
  const firstArtifact = studioArtifactsSchema.parse(
    await (
      await page.request.get(
        "/api/interviews/" + encodeURIComponent(id) + "/artifacts",
      )
    ).json(),
  );
  expect(firstArtifact.items).toHaveLength(6);
  const evidence = page.getByRole("dialog", { name: "Supporting evidence" });
  await page
    .locator("article")
    .filter({ hasText: "expires after 30 days" })
    .getByRole("button", { name: /View evidence/ })
    .click();
  await expect(
    evidence.getByText(exceptionText, { exact: true }),
  ).toBeVisible();
  await shot(page, info, "05-knowledge-document-evidence");
  await evidence.getByRole("link", { name: /SME turn/ }).click();
  await expect(page.locator(".selected-turn > .verbatim")).toHaveText(
    exceptionText,
  );
  await workspace.getByRole("link", { name: "Artifacts", exact: true }).click();
  const tabs = page.getByRole("navigation", {
    name: "Artifact types",
    exact: true,
  });
  for (const [name, filename] of [
    ["Business rules", "06-business-rules"],
    ["Process workflow", "07-process-workflow"],
    ["Knowledge graph", "08-knowledge-graph"],
    ["Gap report", "09-gap-report"],
    ["Transcript", "10-transcript"],
  ] as const) {
    await tabs.getByRole("link", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Version 1", { exact: true }).first(),
    ).toBeVisible();
    if (name === "Process workflow" || name === "Knowledge graph")
      await expect(page.locator(".react-flow__node").first()).toBeVisible();
    if (name === "Business rules" || name === "Knowledge graph") {
      await page
        .getByRole("button", { name: /View evidence/ })
        .first()
        .click();
      await expect(
        evidence.getByRole("heading", { name: "Source turns" }),
      ).toBeVisible();
      await evidence.getByRole("button", { name: "Close dialog" }).click();
    }
    await shot(page, info, filename);
  }

  const claim = studioClaimsSchema.parse(
    await (
      await page.request.get(
        "/api/interviews/" + encodeURIComponent(id) + "/claims",
      )
    ).json(),
  );
  expect(claim.items).toHaveLength(5);
  await workspace
    .getByRole("link", { name: "Claim review", exact: true })
    .click();
  await page.getByRole("link", { name: /expires after 30 days/ }).click();
  await expect(
    page.getByRole("heading", { name: "Source turns" }),
  ).toBeVisible();
  await shot(page, info, "11-claim-review");
  const staleContext = await browser.newContext();
  const stalePage = await staleContext.newPage();
  try {
    await signIn(stalePage);
    await stalePage.goto(page.url());
    await expect(
      stalePage.getByRole("heading", { name: "Source turns" }),
    ).toBeVisible();
    await stalePage
      .getByLabel("Review explanation")
      .fill("Retain this unsaved note.");
    await page
      .getByRole("button", { name: "Record review", exact: true })
      .click();
    await expect(page.getByText(/Review recorded/)).toBeVisible();
    await stalePage
      .getByRole("button", { name: "Record review", exact: true })
      .click();
    await expect(
      stalePage.getByText("Revision conflict", { exact: true }),
    ).toBeVisible();
    await expect(stalePage.getByLabel("Review explanation")).toHaveValue(
      "Retain this unsaved note.",
    );
    await stalePage
      .getByRole("button", { name: "Load current revision" })
      .click();
    await expect(
      stalePage.getByRole("button", { name: "Record review", exact: true }),
    ).toBeEnabled();
  } finally {
    await staleContext.close();
  }
  await workspace.getByRole("link", { name: "Artifacts", exact: true }).click();
  await expect(
    page.getByText("Source knowledge changed", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Authorize regeneration", exact: true }),
  ).toBeVisible();
  await shot(page, info, "13-regeneration");
  expect(fixture.invocations).toBe(1);
  await page
    .getByRole("button", { name: "Authorize regeneration", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm regeneration", exact: true })
    .click();
  await expect(page.getByText(/Regeneration authorized/)).toBeVisible();
  expect(await dispatchArtifacts(fixture.app)).toBe("succeeded");
  await page.reload();
  await expect(
    page.getByText("Version 2", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("link", { name: /Version 1/ }).click();
  await expect(page.getByText("Historical", { exact: true })).toBeVisible();
  await page
    .locator("article")
    .filter({ hasText: "expires after 30 days" })
    .getByRole("button", { name: /View evidence/ })
    .click();
  await expect(
    evidence.getByText("Historical claim revision", { exact: true }),
  ).toBeVisible();
  await evidence.getByRole("button", { name: "Close dialog" }).click();
  await shot(page, info, "12-artifact-history");
  await workspace
    .getByRole("link", { name: "Execution trace", exact: true })
    .click();
  await page
    .getByRole("link", { name: "View attempts", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Token usage unknown", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Question selected", { exact: true }).first(),
  ).toBeVisible();
  await shot(page, info, "14-execution-trace");
  await page.goto(url);
  await expect(
    page.getByRole("heading", { name: "Interview with Alex Morgan" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Dashboard", exact: true })
    .click();
  await expect(
    page
      .getByRole("link", { name: "Supplier onboarding", exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByText("Regeneration authorized", { exact: true }),
  ).toBeVisible();
  await shot(page, info, "01-dashboard");
  for (const [statement, decision] of [
    ["expires after 45 days", "reject"],
    ["requires both Finance and Procurement", "request_clarification"],
    ["checks SAP for duplicates", "edit"],
  ] as const) {
    await page.goto(url + "/review");
    await page.getByRole("link", { name: new RegExp(statement) }).click();
    await page.getByLabel("Decision").selectOption(decision);
    if (decision === "reject")
      await page
        .getByLabel("Review explanation")
        .fill("Competing statement requires verification.");
    if (decision === "edit")
      await page
        .getByLabel("Uncertainty")
        .fill("Confirm who performs this check outside business hours.");
    await page
      .getByRole("button", { name: "Record review", exact: true })
      .click();
    await expect(page.getByText(/Review recorded/)).toBeVisible();
    if (decision === "edit") {
      await page.getByRole("link", { name: "Open corrected claim" }).click();
      await expect(
        page.getByText(
          "Uncertainty · Confirm who performs this check outside business hours.",
          { exact: true },
        ),
      ).toBeVisible();
    }
  }
  expect(fixture.invocations).toBe(2);
});

test("reports generation failure, denies another manager and keeps deletion scoped", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { id, url } = await setupProject(page);
  await signedInterview(fixture.app, await issue(page));
  fixture.failGeneration();
  expect(await dispatchArtifacts(fixture.app)).toBe("failed");
  await page.reload();
  const workspace = page.getByRole("navigation", {
    name: "Interview workspace",
    exact: true,
  });
  await workspace.getByRole("link", { name: "Artifacts", exact: true }).click();
  await expect(page.getByText("No version available")).toBeVisible();
  await expect(page.getByText("Generation status · Failed")).toBeVisible();
  const context = await browser.newContext();
  try {
    const outsider = await context.newPage();
    await signIn(outsider, fixture.outsider);
    const other = await setupProject(outsider);
    await outsider.goto(url + "/artifacts");
    await expect(outsider.getByRole("alert")).toContainText(
      "The requested resource is unavailable.",
    );
    expect(
      (
        await outsider.request.get(
          "/api/interviews/" + encodeURIComponent(id) + "/transcript",
        )
      ).status(),
    ).toBe(404);
    await outsider.goto(other.url);
    await expect(
      outsider.getByRole("heading", { name: "Interview with Alex Morgan" }),
    ).toBeVisible();
    await removeProject(page, id);
    await outsider.reload();
    await expect(
      outsider.getByRole("heading", { name: "Interview with Alex Morgan" }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

async function removeProject(page: Page, id: string) {
  const { projectId } = studioInterviewSchema.parse(
    await (
      await page.request.get("/api/interviews/" + encodeURIComponent(id))
    ).json(),
  );
  await page.goto("/projects/" + encodeURIComponent(projectId));
  await page
    .getByRole("button", { name: "Delete project", exact: true })
    .click();
  await page.getByLabel(/Type .* to confirm/).fill("Supplier onboarding");
  await page
    .getByRole("button", { name: "Permanently delete", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
  expect(
    (
      await page.request.get("/api/interviews/" + encodeURIComponent(id))
    ).status(),
  ).toBe(404);
}

test("presents a persisted uncertain attempt and removes evidence after consent withdrawal", async ({
  page,
}) => {
  await signIn(page);
  const { id, url } = await setupProject(page);
  const call = await signedInterview(fixture.app, await issue(page));
  const item = studioInterviewSchema.parse(
    await (
      await page.request.get("/api/interviews/" + encodeURIComponent(id))
    ).json(),
  );
  const job = item.generation?.id;
  expect(job).toBeTruthy();
  if (!job) throw new Error("Missing interview generation job");
  await expect
    .poll(async () => {
      const { rows } = await fixture.db.pool.query<{ ready: boolean }>(
        "SELECT available_at<=clock_timestamp() AS ready FROM handovr_m1.generation_jobs WHERE id=$1",
        [job],
      );
      return rows[0]?.ready;
    })
    .toBe(true);
  const jobs = new PostgresGenerationJobs(fixture.db.pool, {
    projectId: item.projectId,
    interviewId: id,
  });
  const leaseToken = randomUUID();
  expect(
    (
      await jobs.claim({
        jobId: job,
        type: "generate_artifacts",
        leaseOwner: "studio-browser-fixture",
        leaseToken,
        now: new Date().toISOString(),
        leaseExpiresAt: new Date(Date.now() + 90000).toISOString(),
      })
    ).ok,
  ).toBe(true);
  // The accepted worker's acknowledgement-loss behavior has separate PostgreSQL tests.
  // A test-only observation exercises how Studio presents unresolved publication.
  expect(
    await jobs.recordAttempt(job, leaseToken, {
      publication: "uncertain",
      reconciliation: "unresolved",
      usage: "unknown",
    }),
  ).toBe(true);
  await page.goto(url + "/artifacts");
  await expect(
    page.getByText("Generation status · Publication uncertain"),
  ).toBeVisible();
  const { rows } = await fixture.db.pool.query<{
    session_sid: string;
    revision: number;
    state: { startedAt: string };
    live_until: Date;
    trace_id: string;
  }>(
    `SELECT i.session_sid,i.revision,i.state,i.live_until,c.trace_id FROM handovr_m1.interviews i
      JOIN handovr_m1.calls c ON c.sid=i.call_sid WHERE i.id=$1`,
    [id],
  );
  const row = rows[0];
  if (!row) throw new Error("Missing signed session");
  const voice = new VoiceStore(
    fixture.db.pool,
    config.INVITATION_VERIFIER_SECRET,
    5,
    true,
  );
  expect(
    await voice.withdrawConsent(
      {
        projectId: item.projectId,
        interviewId: id,
        callSid: call,
        sessionSid: row.session_sid,
        traceId: row.trace_id,
        revision: row.revision,
        startedAt: Date.parse(row.state.startedAt),
        liveUntil: row.live_until.getTime(),
      },
      9998,
    ),
  ).toBe(true);
  await page.reload();
  await expect(
    page.getByText("Consent withdrawn", { exact: true }),
  ).toBeVisible();
  expect(fixture.invocations).toBe(0);
});
