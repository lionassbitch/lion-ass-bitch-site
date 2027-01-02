// Read-only visual and usability check for a website.
//
//   node scripts/site-check.mjs [baseUrl] [outDir] [path ...]
//   node scripts/site-check.mjs https://lionassbitch.com ./site-check / /shop
//
// Opens each page on a desktop and a phone screen, saves one screenshot per
// section, and writes report.json. It never submits forms or clicks buy links.
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("Playwright is not available. Install it outside this project, or run in a cloud session where it is preinstalled.");
  process.exit(2);
}

const [base = "https://lionassbitch.com", out = "site-check", ...given] = process.argv.slice(2);
const paths = given.length ? given : ["/", "/shop", "/join"];
const screens = [
  { name: "desktop", viewport: { width: 1440, height: 900 } },
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();

async function check({ name, ...options }, path) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems = new Set();
  page.on("pageerror", (e) => problems.add(`script error: ${e.message.slice(0, 160)}`));
  page.on("response", (r) => r.status() >= 400 && problems.add(`${r.status()} ${r.url().slice(0, 160)}`));
  try {
    const response = await page.goto(new URL(path, base).href, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(3000);
    const facts = await page.evaluate(() => {
      const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
      const label = (e) => (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40);
      const hasText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const sections = [...document.querySelectorAll("section, footer")]
        .filter((e) => !e.parentElement.closest("section") && e.getBoundingClientRect().height > 80)
        .map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.tagName.toLowerCase(), top: Math.round(r.top + scrollY), screens: +(r.height / innerHeight).toFixed(1) }; });
      return {
        title: document.title,
        description: document.querySelector("meta[name=description]")?.content ?? null,
        canonical: document.querySelector("link[rel=canonical]")?.href ?? null,
        shareImage: document.querySelector("meta[property='og:image']")?.content ?? null,
        h1Count: document.querySelectorAll("h1").length,
        pageScreens: +(document.documentElement.scrollHeight / innerHeight).toFixed(1),
        sidewaysOverflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        imagesMissingAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
        textUnder12px: [...document.querySelectorAll("body *")].filter((e) => hasText(e) && visible(e) && parseFloat(getComputedStyle(e).fontSize) < 12).length,
        // WCAG 2.2 minimum is 24px; 44px is the comfortable touch size.
        targetsUnder24px: [...document.querySelectorAll("a, button, select, input")].filter((e) => visible(e) && e.getBoundingClientRect().height < 24).map(label),
        sections,
      };
    });
    const slug = path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
    for (const [i, s] of facts.sections.entries()) {
      await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), s.top);
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(out, `${slug}-${name}-${String(i + 1).padStart(2, "0")}-${s.id.replace(/[^\w-]/g, "_")}.png`) });
    }
    return { path, screen: name, status: response?.status(), ...facts, problems: [...problems] };
  } catch (e) {
    return { path, screen: name, failed: e.message.split("\n")[0], problems: [...problems] };
  } finally {
    await context.close();
  }
}

const report = [];
for (const path of paths) report.push(...(await Promise.all(screens.map((s) => check(s, path)))));
await browser.close();
await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
for (const r of report) {
  console.log(`\n${r.path} (${r.screen})`);
  if (r.failed) { console.log(`  FAILED: ${r.failed}`); continue; }
  console.log(`  length: ${r.pageScreens} screens | sideways overflow: ${r.sidewaysOverflowPx}px | H1s: ${r.h1Count}`);
  console.log(`  text under 12px: ${r.textUnder12px} | tap targets under 24px: ${r.targetsUnder24px.length} | images missing alt: ${r.imagesMissingAlt}`);
  console.log(`  canonical: ${r.canonical ?? "missing"} | share image: ${r.shareImage ?? "missing"}`);
  if (r.problems.length) console.log(`  problems: ${r.problems.join("; ")}`);
}
console.log(`\nScreenshots and report.json saved in ${out}`);
if (report.some((r) => r.failed)) process.exitCode = 1;
