// Optional browser QA invoked by test:access with YKS_RUN_BROWSER=1.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

export async function testAytBrowser({ origin, cookie, examId }) {
  const { chromium } = require(process.env.YKS_PLAYWRIGHT_MODULE || "@playwright/test");
  const browser = await chromium.launch({ headless: true, channel: process.env.YKS_BROWSER_CHANNEL || undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const separator = cookie.indexOf("=");
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), domain: new URL(origin).hostname, path: "/", httpOnly: true, secure: true }]);
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.goto(`${origin}/yks27/ayt?track=say`);
    const switcher = page.getByRole("navigation", { name: "AYT puan türü" });
    const say = switcher.getByRole("link", { name: "Sayısal", exact: true });
    await say.waitFor();
    assert.equal(await say.getAttribute("aria-current"), "page");
    await switcher.getByRole("link", { name: "Eşit Ağırlık", exact: true }).click();
    await page.waitForURL(url => url.searchParams.get("track") === "ea");
    await page.locator(`a[href="/yks27/ayt/${examId}?track=ea"]`).first().click();
    await page.locator('[data-question^="ayt_literature-"]').first().waitFor({ state: "attached" });
    assert.equal(await page.locator("[data-question]").count(), 80);
    assert.equal(await page.locator('[data-question^="ayt_physics-"]').count(), 0);
    assert.match(await page.locator("main").innerText(), /174,29/);
    assert.equal(await page.locator('form [name="note"]').count(), 0);

    await page.goto(`${origin}/yks27/ayt/dashboard?track=say&range=5`);
    const lostNet = page.getByRole("region", { name: "Kaybedilen net" });
    const priority = page.getByRole("region", { name: "Çalışma önceliği" });
    for (const [track, label, subject] of [["say", "Fizik", "ayt_physics"], ["ea", "Türk Dili ve Edebiyatı", "ayt_literature"]]) {
      const row = lostNet.getByRole("button", { name: label, exact: true });
      await row.waitFor();
      assert.equal(await row.getAttribute("aria-pressed"), "false");
      await row.click();
      assert.equal(await row.getAttribute("aria-pressed"), "true");
      assert.ok((await priority.getByRole("status").textContent()).startsWith(`${label}.`));
      assert.equal(await priority.locator(".yks-priority-item").count(), 0, "The AYT upload fixture has only one exam");
      await priority.getByText(/geçerli soru gerekir\.$/).last().waitFor();
      const href = new URL(await priority.getByRole("link", { name: "Dersin konularını net kaybına göre sırala" }).getAttribute("href"), origin);
      assert.equal(href.pathname, "/yks27/ayt/topics");
      assert.equal(href.searchParams.get("track"), track);
      assert.equal(href.searchParams.get("subject"), subject);
      assert.equal(href.searchParams.get("range"), "5");
      if (track === "say") {
        await switcher.getByRole("link", { name: "Eşit Ağırlık", exact: true }).click();
        await page.waitForURL(url => url.searchParams.get("track") === "ea");
      }
    }
    assert.deepEqual(pageErrors, []);
    console.log("PASS: AYT track switch, selected-track detail, and dashboard priority filters in a mobile viewport.");
  } finally {
    await browser.close();
  }
}

async function testDashboardPriority(page, origin) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/yks27/tyt/dashboard?range=5`);
  const lostNet = page.getByRole("region", { name: "Kaybedilen net" });
  const priority = page.getByRole("region", { name: "Çalışma önceliği" });
  const topicLinks = priority.locator(".yks-priority-item a");
  const topicUrls = async () => (await topicLinks.evaluateAll(links => links.map(link => link.href))).map(href => new URL(href));
  await topicLinks.first().waitFor();
  const initial = (await topicUrls()).map(url => url.searchParams.get("topic"));
  assert.equal(initial.length, 3);
  const turkish = lostNet.getByRole("button", { name: "Türkçe", exact: true });
  assert.equal(await turkish.getAttribute("aria-pressed"), "false");
  await turkish.press("Space");
  assert.equal(await turkish.getAttribute("aria-pressed"), "true");
  assert.match(await priority.getByRole("status").textContent(), /^Türkçe/);
  const filtered = await topicUrls();
  assert.equal(filtered.length, 3);
  assert.ok(filtered.some(url => !initial.includes(url.searchParams.get("topic"))), "Filtering considers topics outside the overall top three");
  for (const url of filtered) {
    assert.equal(url.pathname, "/yks27/tyt/topics");
    assert.equal(url.searchParams.get("range"), "5");
    assert.equal(url.searchParams.get("subject"), "tyt_turkish");
    assert.equal(url.searchParams.get("sort"), "impact");
    assert.equal(url.searchParams.get("questions"), "missed");
  }
  await lostNet.getByRole("link", { name: "Çalışma önceliğine git" }).click();
  await page.waitForURL(url => url.hash === "#study-priority-heading");
  await priority.getByRole("button", { name: "Filtreyi kaldır" }).click();
  assert.equal(await turkish.getAttribute("aria-pressed"), "false");
  assert.ok(await turkish.evaluate(element => element === document.activeElement));
  assert.deepEqual((await topicUrls()).map(url => url.searchParams.get("topic")), initial);
  await turkish.click();
  await turkish.click();
  assert.equal(await turkish.getAttribute("aria-pressed"), "false");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Dashboard filters fit the mobile viewport");
}

async function placeLink(link, top) {
  await link.waitFor({ state: "visible" });
  return link.evaluate((element, targetTop) => {
    window.scrollBy({ top: element.getBoundingClientRect().top - targetTop, behavior: "instant" });
    return element.getBoundingClientRect().top;
  }, top);
}

async function waitForRestoredLink(page, link, top) {
  const id = await link.getAttribute("id");
  assert.ok(id, "The return link has a stable identity");
  try {
    await page.waitForFunction(({ id, top }) => {
      const link = document.getElementById(id);
      return link === document.activeElement && Math.abs(link.getBoundingClientRect().top - top) <= 3;
    }, { id, top });
  } catch (cause) {
    const actual = await page.evaluate(id => ({
      url: location.href,
      active: document.activeElement?.id || document.activeElement?.tagName,
      top: document.getElementById(id)?.getBoundingClientRect().top,
      scroll: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      viewportHeight: window.innerHeight,
      stored: history.state?.yksTopicNavigation,
    }), id);
    throw new Error(`Expected focus on ${id} at ${top}px. Observed ${JSON.stringify(actual)}`, { cause });
  }
}

export async function testTopicRestoration(page, origin) {
  const topics = `${origin}/yks27/tyt/topics`;
  const heading = page.locator("#konu-detayi-baslik");
  const close = page.getByRole("link", { name: "Konu detayını kapat" });
  const recommendation = page.locator('a[id^="konu-oneri-"]');
  const questions = page.locator('a[id^="konu-soru-"]');
  async function waitForHeading() {
    await heading.waitFor();
    await page.waitForFunction(() => {
      const heading = document.getElementById("konu-detayi-baslik");
      if (!heading || heading !== document.activeElement) return false;
      const { top, bottom } = heading.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight;
    });
  }

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${topics}?view=detail`);
    const disclosure = page.locator('button[aria-controls^="alt-konular-"]').last();
    await disclosure.click();
    const groupId = await disclosure.getAttribute("aria-controls");
    const row = page.locator(`[id="${groupId}"] a[id^="konu-satir-"]`).last();
    await row.focus();
    const rowTop = await placeLink(row, 315);
    const rowId = await row.getAttribute("id");
    const exactRow = page.locator(`[id="${rowId}"]`);
    await page.keyboard.press("Enter");
    await waitForHeading();
    await page.goBack();
    await waitForRestoredLink(page, exactRow, rowTop);
    await page.goForward();
    await waitForHeading();
    await close.click();
    await waitForRestoredLink(page, exactRow, rowTop);
    await page.goBack();
    await waitForHeading();
    await page.goForward();
    await waitForRestoredLink(page, exactRow, rowTop);

    const hasRecommendation = await recommendation.isVisible();
    const trigger = hasRecommendation ? recommendation : exactRow;
    const triggerTop = await placeLink(trigger, 280);
    await trigger.click();
    await waitForHeading();
    const all = page.getByRole("link", { name: "Tüm soruları göster" });
    if (hasRecommendation && await all.isVisible()) {
      await all.click();
      await page.getByRole("link", { name: "Kaçırılan soruları göster" }).waitFor();
      await waitForHeading();
      assert.equal(new URL(page.url()).searchParams.get("questions"), null);
    }
    const drilldownUrl = page.url();
    const question = questions.last();
    await question.focus();
    const questionTop = await placeLink(question, 400);
    const examUrl = new URL(await question.getAttribute("href"), origin);
    await page.keyboard.press("Enter");
    await page.waitForURL(examUrl.href);
    await page.locator(`[id="${examUrl.hash.slice(1)}"]`).waitFor();
    await page.goBack();
    await page.waitForURL(drilldownUrl);
    await waitForRestoredLink(page, question, questionTop);
    await page.goForward();
    await page.waitForURL(examUrl.href);
    await page.locator(`[id="${examUrl.hash.slice(1)}"]`).waitFor();
    await page.goBack();
    await waitForRestoredLink(page, question, questionTop);
    await page.reload();
    await close.click();
    await waitForRestoredLink(page, trigger, triggerTop);

    // A fresh shared URL has no origin. Closing it returns to the report heading.
    await page.goto(drilldownUrl);
    await waitForHeading();
    await question.focus();
    const sharedQuestionTop = await placeLink(question, 380);
    await page.keyboard.press("Enter");
    await page.waitForURL(examUrl.href);
    await page.goBack();
    await waitForRestoredLink(page, question, sharedQuestionTop);
    await close.click();
    await page.waitForFunction(() => document.activeElement?.id === "yks-content");
  }

  await page.goto(`${topics}?view=detail`);
  await page.getByRole("heading", { name: "Bu sayılar neyi ölçer?", exact: true }).waitFor();
  const rankLinks = page.locator('a[id^="konu-siralama-"]');
  if (await rankLinks.count()) {
    const rank = rankLinks.last();
    const rankTop = await placeLink(rank, 350);
    await rank.click();
    await waitForHeading();
    await close.click();
    await waitForRestoredLink(page, rank, rankTop);
  }
}

export async function testTopicFilters(page, origin) {
  const topics = `${origin}/yks27/tyt/topics`;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${topics}?view=detail`);
  const search = page.getByRole("searchbox", { name: "Grup veya konu ara" });
  const subject = page.getByRole("combobox", { name: "Ders", exact: true });
  const sort = page.getByRole("combobox", { name: "Sıralama", exact: true });
  const apply = page.getByRole("button", { name: "Uygula", exact: true });
  const noMatch = page.getByRole("heading", { name: "Bu aramada konu bulunamadı" });
  const firstDisclosure = page.locator('button[aria-controls^="alt-konular-"]').first();
  await firstDisclosure.click();
  const contentId = await firstDisclosure.getAttribute("aria-controls");
  const content = page.locator(`#${contentId}`);
  await content.waitFor();
  assert.equal(await content.count(), 1, "A detailed disclosure controls a single row group");

  await content.getByRole("link").first().click();
  const drilldown = page.locator("#konu-detayi");
  await drilldown.waitFor();
  const selectedTopic = new URL(page.url()).searchParams.get("topic");
  assert.ok(selectedTopic);
  const term = "zz-eşleşmeyecek-konu-zz";
  await search.fill(term);
  await subject.selectOption("tyt_math");
  await sort.selectOption("name");
  await apply.click();
  await noMatch.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("topic"), null);
  assert.equal(await drilldown.count(), 0);
  assert.equal(await page.getByRole("heading", { name: "Öne çıkan konular" }).count(), 0);
  assert.equal(await page.locator('a[href="#gruplanmamis"]').count(), 0);

  await page.goBack();
  await drilldown.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("topic"), selectedTopic);
  assert.equal(await search.inputValue(), "");
  assert.equal(await subject.inputValue(), "");
  assert.equal(await sort.inputValue(), "performance");
  await page.goForward();
  await noMatch.waitFor();
  assert.equal(await search.inputValue(), term);
  assert.equal(await subject.inputValue(), "tyt_math");
  assert.equal(await sort.inputValue(), "name");

  await page.getByRole("link", { name: "Filtreleri temizle" }).click();
  await page.waitForURL(`${topics}?view=detail`);
  await firstDisclosure.waitFor();
  assert.equal(await search.inputValue(), "");
  assert.equal(await subject.inputValue(), "");
  assert.equal(await sort.inputValue(), "performance");
  await apply.click();
  assert.equal(await noMatch.count(), 0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(topics);
  const more = page.getByRole("button", { name: "Filtreler", exact: true });
  await more.waitFor();
  assert.ok(await search.isVisible());
  assert.ok(await page.getByRole("radio", { name: "Son 5", exact: true }).isVisible() || await page.getByRole("button", { name: "Son 5", exact: true }).isVisible());
  assert.equal(await page.locator('select[name="subject"]').count(), 1);
  assert.equal(await page.locator('select[name="sort"]').count(), 1);
  assert.equal(await subject.isVisible(), false);
  assert.equal(await sort.isVisible(), false);
  const firstRow = await page.locator("table.yks-karne tbody tr").first().boundingBox();
  assert.ok(firstRow && firstRow.y + firstRow.height <= 844, "The first full topic row fits a 390×844 viewport");
  for (const control of [search, apply, more]) {
    const bounds = await control.boundingBox();
    assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44, "Main mobile filter targets are at least 44 pixels");
  }
  await more.click();
  await subject.waitFor();
  await sort.waitFor();
  await subject.selectOption("tyt_math");
  await apply.click();
  await page.getByRole("button", { name: "Filtreler (1)", exact: true }).waitFor();

  await page.goto(topics);
  await more.click();
  await search.fill(term);
  await subject.selectOption("tyt_history");
  await sort.selectOption("questions");
  for (const [label, range] of [["Son 5", "5"], ["Tümü", null], ["Son 10", "10"]]) {
    await page.getByRole("radio", { name: label, exact: true }).click();
    await page.waitForFunction(value => new URL(location.href).searchParams.get("range") === value, range);
    await page.waitForFunction(value => (document.querySelector('form input[name="range"]')?.value ?? null) === value, range);
    const query = new URL(page.url()).searchParams;
    assert.ok(!query.has("q") && !query.has("subject") && !query.has("sort"), "Changing the range keeps draft filters unapplied");
    assert.equal(await search.inputValue(), term);
    assert.equal(await subject.inputValue(), "tyt_history");
    assert.equal(await sort.inputValue(), "questions");
  }
  await search.press("Enter");
  await noMatch.waitFor();
  const submitted = new URL(page.url()).searchParams;
  assert.deepEqual([...submitted.entries()], [["range", "10"], ["subject", "tyt_history"], ["q", term], ["sort", "questions"]]);
  assert.ok(await search.evaluate(element => document.activeElement === element), "Submitting a search with Enter preserves keyboard focus");
  await page.goto(`${topics}?subject=tyt_history`);
  const scopedSummary = page.locator('.yks-topic-summary[aria-label^="Tarih dersi"]');
  await scopedSummary.getByText("Tarih dersi", { exact: true }).waitFor();

  await page.goto(topics);
  const priority = page.getByRole("region", { name: "Çalışma önceliği" });
  if (await priority.isVisible()) {
    await priority.getByRole("link", { name: "Soruları incele" }).click();
    await drilldown.getByRole("heading", { name: "Yanlış ve boş sorular" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("questions"), "missed");
    const chips = drilldown.locator(".yks-question-chip");
    assert.ok(await chips.count() > 0);
    for (const chip of await chips.all()) {
      assert.match(await chip.locator('[data-slot="badge"]').innerText(), /^(Yanlış|Boş)$/);
      assert.match(await chip.getByRole("link", { name: /^Soru \d+$/ }).getAttribute("href"), /#soru-tyt_/);
    }
    await drilldown.getByRole("link", { name: "Tüm soruları göster" }).click();
    await drilldown.getByRole("link", { name: "Kaçırılan soruları göster" }).waitFor();
  }

  await page.goto(`${topics}?topic=00000000-0000-0000-0000-000000000000#konu-detayi`);
  await page.getByRole("heading", { name: "Konu bulunamadı", exact: true }).waitFor();
  await page.goto(`${topics}?q=${encodeURIComponent(term)}&topic=${selectedTopic}&view=detail#konu-detayi`);
  await noMatch.waitFor();
  assert.equal(await drilldown.count(), 0, "A stale link cannot display a topic excluded by the search");
}

export async function testDetailBrowser({ origin, cookie, detailPath, cancelledPath, expected, setFailure }) {
  const { chromium } = require(process.env.YKS_PLAYWRIGHT_MODULE || "@playwright/test");
  const channel = process.env.YKS_BROWSER_CHANNEL || undefined;
  const browser = await chromium.launch({ headless: true, channel });
  try {
    const context = await browser.newContext();
    const separator = cookie.indexOf("=");
    const name = cookie.slice(0, separator), value = cookie.slice(separator + 1);
    await context.addCookies([{ name, value, domain: new URL(origin).hostname, path: "/", httpOnly: true, secure: true }]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(origin + detailPath);
      await page.locator('[data-question]').last().waitFor({ state: "attached" });
      assert.equal(await page.locator('[data-question]').count(), 120);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Page overflow at ${width}px`);
      for (const [label, count] of [["Doğru", expected.exam.total_correct], ["Yanlış", expected.exam.total_wrong], ["Boş", expected.exam.total_blank], ["İptal", 0], ["Tümü", 120]]) {
        const button = page.getByRole("radio", { name: label, exact: true });
        await button.focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(n => document.querySelectorAll('[data-question]').length === n, count);
        assert.equal(await button.getAttribute("aria-checked"), "true");
      }
      await page.getByRole("link", { name: "Geometri (10)", exact: true }).click();
      assert.equal(new URL(page.url()).hash, "#questions-tyt_geometry");
      await page.locator('#questions-tyt_geometry > summary').click();
      if (width < 768) {
        const region = page.getByRole("region", { name: "Geometri konu analizi", exact: true });
        await region.focus();
        assert.ok(await region.evaluate(element => element.scrollWidth <= element.clientWidth), "Mobile question cards do not require horizontal scrolling");
      }
    }
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto(origin + cancelledPath);
    await page.getByRole("radio", { name: "İptal", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-question]').length === 2);
    assert.equal(await page.getByRole("cell", { name: "İptal · Doğru sayıldı", exact: true }).count(), 2);
    await testDashboardPriority(page, origin);
    await testTopicFilters(page, origin);
    await testTopicRestoration(page, origin);
    assert.deepEqual(errors, [], "No hydration or client exceptions");
    setFailure(true);
    await page.goto(origin + detailPath);
    await page.getByRole("heading", { name: "Deneme raporu yüklenemedi" }).waitFor();
    setFailure(false);
    await page.getByRole("button", { name: "Tekrar dene" }).click();
    await page.locator('[data-question]').last().waitFor({ state: "attached" });
    assert.equal(await page.locator('[data-question]').count(), 120);
    console.log("PASS: browser desktop/390px/320px, question and topic filters, topic history and drilldown, mobile topic rows and question cards, no page overflow or hydration errors, dark mode cancellation filter, error recovery.");
  } finally { setFailure(false); await browser.close(); }
}
