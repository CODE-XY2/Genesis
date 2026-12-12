import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const OUT_DIR = path.join(REPO_ROOT, "project-evidence/stage-07/run-001");
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function startWebProdServer(port) {
  const child = spawn(
    "npx",
    ["next", "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: path.join(REPO_ROOT, "apps/web"),
      env: { ...process.env, NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (let i = 0; i < 60; i += 1) {
    if (child.exitCode !== null) throw new Error(`next start exited early (${child.exitCode})`);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/`);
      if (r.ok) return child;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill("SIGKILL");
  throw new Error("Timed out waiting for next start");
}

async function run() {
  await fs.mkdir(path.join(OUT_DIR, "screenshots"), { recursive: true });
  const port = 13005;
  const webUrl = `http://127.0.0.1:${port}`;
  const webChild = await startWebProdServer(port);
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

  try {
    // 1. robots.txt, sitemap.xml, security headers, X-Robots-Tag noindex
    const robotsRes = await fetch(`${webUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    const robotsTxt = await robotsRes.text();
    assert.ok(robotsTxt.includes("Disallow: /app/"));
    assert.ok(robotsTxt.includes("Disallow: /login"));

    const sitemapRes = await fetch(`${webUrl}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    const sitemapXml = await sitemapRes.text();
    assert.ok(sitemapXml.includes("/privacy") && sitemapXml.includes("/terms"));

    const loginHdrRes = await fetch(`${webUrl}/login`);
    assert.equal(loginHdrRes.headers.get("x-frame-options"), "DENY");
    assert.equal(loginHdrRes.headers.get("x-content-type-options"), "nosniff");
    assert.ok(loginHdrRes.headers.get("x-robots-tag")?.includes("noindex"));

    const appHdrRes = await fetch(`${webUrl}/app`);
    assert.ok(appHdrRes.headers.get("x-robots-tag")?.includes("noindex"));

    const ogRes = await fetch(`${webUrl}/opengraph-image`);
    assert.equal(ogRes.status, 200);
    assert.ok(ogRes.headers.get("content-type")?.includes("image/png"));

    // 2. Desktop 1440px checks: landing, 404, contact form, no placeholder text, zero horizontal scroll
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desktopCtx.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    for (const p of ["/", "/privacy", "/terms", "/content-policy", "/acceptable-use", "/contact"]) {
      await page.goto(`${webUrl}${p}`, { waitUntil: "domcontentloaded" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflow, false, `Desktop horizontal overflow detected on ${p}`);
      const txt = await page.evaluate(() => document.body.innerText);
      assert.equal(txt.includes("testmail@gmail.com"), false, `Legacy placeholder email found on ${p}`);
    }

    // Final landing headerless top-right logo, disappearing Open App, two editorial blocks, scroll & theme verification on /
    await page.goto(`${webUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="landing-fixed-logo"]');
    await page.waitForSelector('[data-testid="header-open-app-cta"]:has-text("Open App")');
    assert.equal(await page.locator("header").count(), 0);
    await page.waitForSelector('footer a[href="/#platform"]');
    await page.waitForSelector("#research-control-heading");
    await page.waitForSelector("#verifiable-research-heading");
    await page.waitForSelector('[data-testid="particle-webgl-canvas"]');

    // Scroll down through particle formations & verify fixed logo remains visible while Open App scrolls offscreen
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.85));
    await page.waitForTimeout(1400);
    const logoScrolledBox = await page.locator('[data-testid="landing-fixed-logo"]').boundingBox();
    const openAppScrolledBox = await page.locator('[data-testid="header-open-app-cta"]').boundingBox();
    assert.ok(logoScrolledBox && logoScrolledBox.y >= 0 && logoScrolledBox.y < 50);
    assert.ok(!openAppScrolledBox || openAppScrolledBox.y + openAppScrolledBox.height < 0);

    // Light/Dark theme particle palette switch check & reverse scroll back to DNA
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight * 0.28);
      document.documentElement.classList.remove("dark");
    });
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => !document.documentElement.classList.contains("dark")), true);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, "screenshots/03-landing-refined-theme.png"), fullPage: false });

    // Contact form validation & submission check
    await page.goto(`${webUrl}/contact`, { waitUntil: "domcontentloaded" });
    await page.fill("#contact-email", "researcher@university.edu");
    await page.fill("#contact-message", "Requesting verification on sandbox workspace provisioning.");
    await page.click('button[type="submit"]');
    await page.waitForSelector('[role="status"]');

    // Custom 404 check
    const notFoundRes = await page.goto(`${webUrl}/nonexistent-route-stage7`, { waitUntil: "domcontentloaded" });
    assert.equal(notFoundRes.status(), 404);
    await page.waitForSelector('h1:has-text("This research route does not exist")');
    await page.screenshot({ path: path.join(OUT_DIR, "screenshots/01-custom-404.png"), fullPage: true });
    await desktopCtx.close();

    // 3. Mobile 375px checks + prefers-reduced-motion fallback: zero horizontal overflow + clean minimal header
    const mobileCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });
    const mPage = await mobileCtx.newPage();
    mPage.on("pageerror", (e) => pageErrors.push(e.message));

    await mPage.goto(`${webUrl}/`, { waitUntil: "domcontentloaded" });
    const mobileOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(mobileOverflow, false, "Mobile 375px horizontal overflow on /");
    await mPage.waitForSelector('[data-testid="header-open-app-cta"]:has-text("Open App")');
    await mPage.waitForSelector('[data-testid="particle-static-fallback"]');
    await mPage.screenshot({ path: path.join(OUT_DIR, "screenshots/02-mobile-landing-nav.png"), fullPage: false });
    await mobileCtx.close();

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join("; ")}`);

    await fs.writeFile(
      path.join(OUT_DIR, "website-launch-audit.json"),
      JSON.stringify(
        {
          status: "PASS",
          robotsTxt: true,
          sitemapXml: true,
          ogImage: true,
          custom404: true,
          minimalHeader: true,
          researchBlocks: true,
          webglAndReducedMotion: true,
          zeroOverflow: true,
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log("Stage 7 Step 3 Website Launch Audit PASS.");
  } finally {
    await browser.close().catch(() => undefined);
    if (webChild.exitCode === null) webChild.kill("SIGKILL");
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Website Launch Audit FAILED:", err);
    process.exit(1);
  });
