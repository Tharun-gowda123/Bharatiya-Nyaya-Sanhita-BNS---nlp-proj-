import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";

// Exercise the compiled application even on hosts that isolate loopback sockets.
test.beforeEach(async ({ page }) => {
  await page.route("http://127.0.0.1:5173/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const asset = path.startsWith("/assets/") ? path.slice(1) : "index.html";
    const type = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
    }[extname(asset)];
    await route.fulfill({
      body: await readFile(resolve("dist", asset)),
      contentType: type,
    });
  });
});

const api = "http://127.0.0.1:8001";
const long = "परीक्षण ".repeat(80) + "X".repeat(240);
const provision = {
  id: 18,
  act: "BNS",
  number: "99",
  title: "Test provision " + long,
  original_text: "Fixture paragraph one.\n\n" + long,
  source: {
    document: "fixture.pdf",
    edition: "Test edition",
    start_page: 1,
    end_page: 2,
    sha256: "test",
  },
};
const incident = {
  id: "fixture-i",
  original: "मेरी घटना का विवरण।",
  analysis: {
    incident: {
      language: "hi",
      summary: "Fixture summary",
      facts: [],
      entities: [],
      categories: [],
      chronology: [],
      keywords: [],
    },
    matches: [],
    uncertain: true,
    limitations: ["Fixture limitation"],
  },
};
test("Case remains accessible after reload, exports saved revision, and can be forgotten", async ({
  page,
}) => {
  const token = "test-access";
  let draft = {
    id: "fixture-d",
    incident_id: incident.id,
    revision: 1,
    body: "[नाम]",
  };
  const operations = {
    "incidents/analyze": ["post"],
    "incidents/{incident_id}": ["get"],
    "legal/sections": ["get"],
    "legal/sections/{section_id}": ["get"],
    "legal/sections/{section_id}/ipc-mapping": ["get"],
    "complaints/generate": ["post"],
    "complaints/{complaint_id}": ["get", "put"],
    "complaints/{complaint_id}/pdf": ["get"],
  };
  await page.route(api + "/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (path === "/openapi.json")
      return route.fulfill({
        json: {
          paths: Object.fromEntries(
            Object.entries(operations).map(([p, methods]) => [
              "/api/v1/" + p,
              Object.fromEntries(methods.map((m) => [m, {}])),
            ]),
          ),
        },
      });
    if (path.endsWith("/analyze")) {
      expect(request.postDataJSON().description).toBe(incident.original);
      return route.fulfill({
        status: 201,
        json: { ...incident, access_token: token },
      });
    }
    expect(request.headers().authorization).toBe("Bearer " + token);
    if (path.endsWith("/pdf")) {
      expect(draft.revision).toBe(2);
      return route.fulfill({
        contentType: "application/pdf",
        body: "%PDF-test",
      });
    }
    if (request.method() === "PUT") {
      expect(request.postDataJSON().revision).toBe(draft.revision);
      draft = { ...draft, revision: 2, body: request.postDataJSON().body };
    }
    return route.fulfill({
      json: path.includes("/incidents/") ? incident : draft,
    });
  });
  await page.goto("/analyze");
  await page.getByLabel("Your account").fill(incident.original);
  await page.getByRole("button", { name: "Analyze incident" }).click();
  await page.getByRole("button", { name: "Generate complaint draft" }).click();
  await page.getByLabel("Complaint letter").fill("Edited fixture letter");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save and export" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await page.reload();
  await expect(page.getByLabel("Complaint letter")).toHaveValue(
    "Edited fixture letter",
  );
  await page.goto("/history");
  await expect(
    page.getByRole("link", { name: "Continue draft" }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear session history" }).click();
  await page.goto("/drafts/fixture-d");
  await expect(
    page.getByRole("heading", { name: "Session access needed" }),
  ).toBeVisible();
});
test("Unreachable configured API appears in the library", async ({ page }) => {
  test.skip(
    !process.env.BNS_CHECK_OFFLINE,
    "Run when the local API is unavailable.",
  );
  await page.goto("/library");
  await expect(page.getByRole("alert")).toContainText(api, { timeout: 35000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});
for (const width of [360, 768, 1024, 1440]) {
  test("Dashboard, source and editor fit " + width + "px", async ({ page }) => {
    const problems = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.setViewportSize({ width, height: 850 });
    await page.route(api + "/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const fixture = path.endsWith("/ipc-mapping")
        ? { status: "source_unavailable", entries: [] }
        : path.endsWith("/sections")
          ? [provision]
          : path.endsWith("/18")
            ? provision
            : path.includes("/complaints/")
              ? {
                  id: "fixture-d",
                  incident_id: incident.id,
                  revision: 1,
                  body: "[नाम]\n" + long,
                }
              : incident;
      return route.fulfill({ json: fixture });
    });
    await page.goto("/");
    await expect(page.getByText("No session activity yet")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByText("Skip to content")).toBeFocused();
    await page.getByRole("link", { name: "Browse legal sections" }).click();
    await expect(page).toHaveURL(/library$/);
    const sectionLink = page.getByRole("link", { name: /Section 99/ });
    await expect(sectionLink).toHaveAttribute("href", "/library/18");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await sectionLink.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Mapping source unavailable")).toBeVisible();
    const fingerprint = page.getByText("Document fingerprint");
    await fingerprint.focus();
    await page.keyboard.press("Space");
    await expect(page.locator(".law-citation code")).toBeVisible();
    await page.evaluate(
      ({ api, incident }) =>
        sessionStorage.setItem(
          "bns.session.v1:" + api,
          JSON.stringify([
            {
              id: incident.id,
              token: "fixture-token",
              draftId: "fixture-d",
              activity: 1,
            },
          ]),
        ),
      { api, incident },
    );
    for (const [path, selector] of [
      ["/", "h1"],
      ["/library/18", "text=Test edition"],
      ["/drafts/fixture-d", "#letter"],
    ]) {
      await page.goto(path);
      await expect(page.locator(selector).first()).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    expect(problems).toEqual([]);
  });
}
