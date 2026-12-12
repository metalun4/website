// Optional browser QA against the disposable fixtures from test:access.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

async function testNativeCoachForms(browser, origin, storageState, examId) {
  const context = await browser.newContext({ baseURL: origin, storageState, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    async function save(path, field, value) {
      await page.goto(path);
      const input = page.locator(`[name="${field}"]`);
      const form = page.locator("form").filter({ has: input });
      assert.match(await form.getAttribute("method"), /^post$/i);
      await input.fill(value);
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().isNavigationRequest() && r.request().method() === "POST"),
        form.locator('button[type="submit"]').click(),
      ]);
      assert.equal(response.status(), 200);
      assert.ok(!new URL(response.url()).searchParams.has(field));
      await page.goto(path);
      assert.equal(await input.inputValue(), value);
    }
    await save("/yks27/tyt/dashboard", "targetNet", "80");
    await save("/yks27/tyt/dashboard", "targetNet", "");
    await save(`/yks27/tyt/${examId}`, "note", "Deneme notu");
    await save(`/yks27/tyt/${examId}`, "note", "");
  } finally {
    await context.close();
  }
}

export async function testAdminBrowser({ origin, cookie, examId, examName }) {
  const { chromium } = require(process.env.YKS_PLAYWRIGHT_MODULE || "@playwright/test");
  const channel = process.env.YKS_BROWSER_CHANNEL || undefined;
  const browser = await chromium.launch({ headless: true, channel });
  const firstSubmission = Promise.withResolvers();

  try {
    const context = await browser.newContext({
      viewport: { width: 320, height: 800 },
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    const separator = cookie.indexOf("=");
    const name = cookie.slice(0, separator), value = cookie.slice(separator + 1);
    await context.addCookies([{ name, value, domain: new URL(origin).hostname, path: "/", httpOnly: true, secure: true }]);
    await testNativeCoachForms(browser, origin, await context.storageState(), examId);
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    let posts = 0;
    await page.route("**/yks27/admin", async route => {
      if (route.request().method() === "POST") {
        posts += 1;
        if (posts === 1) await firstSubmission.promise;
        if (posts === 2) return route.abort("connectionreset");
      }
      await route.continue();
    });
    await page.goto(origin + "/yks27/admin");

    const pinTriggerName = "Test viewer: Erişimi iptal et";
    const pinTrigger = page.getByRole("button", { name: pinTriggerName, exact: true });
    await pinTrigger.press("Enter");
    const pinDialog = page.getByRole("alertdialog", { name: "İzleyici erişimi iptal edilsin mi?" });
    await pinDialog.waitFor();
    assert.match(await pinDialog.innerText(), /Test viewer adlı PIN ve bu PIN ile açılan oturumlar iptal edilecek/);
    await page.waitForFunction(() => document.activeElement?.textContent === "Vazgeç");
    await page.keyboard.press("Escape");
    await pinDialog.waitFor({ state: "hidden" });
    await page.waitForFunction(label => document.activeElement?.getAttribute("aria-label") === label, pinTriggerName);
    assert.equal(posts, 0, "Escape closes without submitting the PIN form");

    const examTriggerName = `${examName}: Denemeyi sil`;
    const examTrigger = page.getByRole("button", { name: examTriggerName, exact: true });
    const formId = await examTrigger.evaluate(button => button.form.getAttribute("id"));
    assert.ok(formId, "The confirmation button can target the server-rendered form");
    const idInput = page.locator(`form[id="${formId}"] input[name="id"]`);
    await examTrigger.evaluate(button => button.form.requestSubmit());
    assert.equal(posts, 0, "The closed form has no implicit destructive submission");

    await examTrigger.press("Enter");
    const examDialog = page.getByRole("alertdialog", { name: "Deneme silinsin mi?" });
    await examDialog.waitFor();
    assert.ok((await examDialog.innerText()).includes(examName));
    assert.match(await examDialog.innerText(), /soru sonuçları kalıcı olarak silinecek/);
    assert.ok(await examDialog.evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && Boolean(dialog.closest(".yks"));
    }), "The modal fits a 320px viewport and inherits the YKS theme");
    await page.waitForFunction(() => document.activeElement?.textContent === "Vazgeç");
    await page.keyboard.press("Enter");
    await examDialog.waitFor({ state: "hidden" });
    await page.waitForFunction(label => document.activeElement?.getAttribute("aria-label") === label, examTriggerName);
    assert.equal(posts, 0, "Enter on the initially focused cancel button leaves the record intact");

    await examTrigger.press("Enter");
    const confirm = examDialog.getByRole("button", { name: "Denemeyi sil", exact: true });
    await confirm.waitFor();
    await idInput.evaluate(input => { input.value = "invalid-id-for-retry"; });
    await confirm.evaluate(button => {
      button.form.requestSubmit(button);
      button.form.requestSubmit(button);
    });
    await examDialog.getByRole("status").filter({ hasText: "Deneme siliniyor…" }).waitFor();
    assert.equal(await confirm.isDisabled(), true, "Pending confirmation is disabled");
    firstSubmission.resolve();
    await examDialog.getByRole("alert").filter({ hasText: "Geçersiz kayıt." }).waitFor();
    assert.equal(await confirm.isEnabled(), true, "The same dialog offers a retry after failure");

    await idInput.evaluate((input, id) => { input.value = id; }, examId);
    await confirm.click();
    await examDialog.getByRole("alert").filter({ hasText: "İşlem tamamlanmış olabilir." }).waitFor();
    assert.equal(await confirm.isEnabled(), true, "A network interruption offers a retry");
    await examDialog.getByRole("button", { name: "Vazgeç" }).click();
    await examDialog.waitFor({ state: "hidden" });
    await page.waitForFunction(label => document.activeElement?.getAttribute("aria-label") === label, examTriggerName);

    await examTrigger.press("Enter");
    await confirm.click();
    await examDialog.waitFor({ state: "hidden" });
    await examTrigger.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.id === "exam-records-heading");
    assert.equal(posts, 3, "Two rapid submissions produce one request, followed by one request per retry");

    await page.getByRole("button", { name: /: Denemeyi sil$/ }).first().press("Enter");
    await context.clearCookies();
    await confirm.click();
    await page.waitForURL(url => url.pathname === "/yks27/login" && url.searchParams.get("returnTo") === "/yks27/admin");
    assert.equal(posts, 4, "A confirmation after session loss preserves the server action redirect");
    assert.deepEqual(pageErrors, [], "No hydration or browser exceptions in the destructive flows");
    console.log("PASS: admin alert dialogs, server and network failure recovery, duplicate submission guard, focus recovery, and auth redirect.");
  } finally {
    firstSubmission.resolve();
    await browser.close();
  }
}

export async function testAytUpload({ origin, cookie, fixture }) {
  const { chromium } = require(process.env.YKS_PLAYWRIGHT_MODULE || "@playwright/test");
  const browser = await chromium.launch({ headless: true, channel: process.env.YKS_BROWSER_CHANNEL || undefined });
  try {
    const context = await browser.newContext();
    const separator = cookie.indexOf("=");
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1),
      domain: new URL(origin).hostname, path: "/", httpOnly: true, secure: true }]);
    const page = await context.newPage();
    await page.goto(origin + "/yks27/admin");
    await page.locator("#exam-pdf").setInputFiles(fixture);
    await page.getByRole("button", { name: "PDF’yi önizle" }).click();
    const preview = page.getByRole("region", { name: "İçe aktarma önizlemesi" });
    await preview.waitFor();
    const summary = await preview.innerText();
    assert.match(summary, /11,50 \/ 80 net · 154,87 puan/);
    assert.match(summary, /17,75 \/ 80 net · 174,29 puan/);
    await preview.getByRole("rowheader", { name: "Fizik", exact: true }).waitFor();
    await preview.getByRole("radio", { name: "Eşit Ağırlık" }).click();
    await preview.getByRole("rowheader", { name: "Tarih-1", exact: true }).waitFor();
    assert.equal(await preview.getByRole("rowheader", { name: "Fizik", exact: true }).count(), 0);
    await preview.getByRole("button", { name: "Onayla ve içe aktar" }).click();
    await page.getByRole("link", { name: "Denemeleri görüntüle" }).waitFor();
    assert.match(await page.getByRole("status").filter({ hasText: "Deneme içe aktarıldı" }).innerText(), /120 soru/);
    console.log("PASS: admin selects AYT PDF, switches the preview track and confirms the import.");
  } finally {
    await browser.close();
  }
}
