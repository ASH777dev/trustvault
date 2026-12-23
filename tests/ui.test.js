jest.mock("../src/config/db", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  closePool: jest.fn(),
}));

const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");

const htmlPath = path.join(__dirname, "..", "public", "index.html");
const jsPath = path.join(__dirname, "..", "public", "app.js");

describe("TrustVault v2.1 UI, CSP & Static Asset Contracts", () => {
  test("serves index.html, styles.css, app.js, and vendored pdf.js with CSP headers", async () => {
    const indexRes = await request(app).get("/");
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(indexRes.headers["content-security-policy"]).toContain("object-src 'none'");
    expect(indexRes.text).toContain("/styles.css?v=2.1");
    expect(indexRes.text).toContain("/app.js?v=2.1");

    const cssRes = await request(app).get("/styles.css");
    expect(cssRes.status).toBe(200);

    const jsRes = await request(app).get("/app.js");
    expect(jsRes.status).toBe(200);

    const pdfMinRes = await request(app).get("/vendor/pdfjs/pdf.min.js");
    expect(pdfMinRes.status).toBe(200);

    const pdfWorkerRes = await request(app).get("/vendor/pdfjs/pdf.worker.min.js");
    expect(pdfWorkerRes.status).toBe(200);
  });

  test("enforces strict CSP markup: zero inline scripts or inline event handlers", () => {
    const html = fs.readFileSync(htmlPath, "utf8");
    const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
    for (const tag of scriptTags) {
      expect(tag).toMatch(/\bsrc=/i);
    }
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });

  test("every static DOM ID referenced by public/app.js exists in public/index.html", () => {
    const html = fs.readFileSync(htmlPath, "utf8");
    const js = fs.readFileSync(jsPath, "utf8");

    const referencedIds = new Set();
    for (const match of js.matchAll(/\$\(\s*["']([^"'`$]+)["']\s*\)/g)) {
      referencedIds.add(match[1]);
    }

    const missingIds = [];
    for (const id of referencedIds) {
      const idPattern = new RegExp(`id=["']${id}["']`);
      if (!idPattern.test(html)) {
        missingIds.push(id);
      }
    }

    expect(missingIds).toEqual([]);
  });
});