import { expect, test } from "@playwright/test";

async function buildFocusableList(page: import("@playwright/test").Page, count: number) {
  await page.evaluate((size) => {
    const list = document.querySelector<HTMLElement>(".tv-shell__channel-list");
    if (!list) throw new Error("A lista de canais do Modo TV não foi encontrada.");
    list.replaceChildren();
    for (let index = 0; index < size; index += 1) {
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = `Canal de teste ${index + 1}`;
      item.dataset.tvIptvItem = "";
      item.dataset.tvIptvKey = `repeat-test:${index}`;
      item.dataset.tvNavContent = "";
      item.dataset.repeatIndex = String(index);
      item.style.cssText = "display:block;flex:0 0 36px;width:100%;height:36px;";
      list.append(item);
    }
    list.scrollTop = 0;
    window.scrollTo(0, 0);
  }, count);
}

test("Modo TV: navegação vertical acelerada para entre 100, 500 e 1000 itens", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/tv");

  const continueButton = page.getByRole("button", { name: "Continuar assistindo" });
  if (await continueButton.isVisible().catch(() => false)) await continueButton.click();

  for (const size of [100, 500, 1000]) {
    await buildFocusableList(page, size);
    const first = page.locator("button[data-repeat-index='0']");
    const last = page.locator(`button[data-repeat-index='${size - 1}']`);

    await first.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("button[data-repeat-index='1']")).toBeFocused();
    await last.focus();
    await page.keyboard.press("ArrowDown");
    await expect(last).toBeFocused();
    await first.focus();
    await page.keyboard.press("ArrowUp");
    await expect(first).toBeFocused();
  }

  const windowScrollBeforeHold = await page.evaluate(() => window.scrollY);
  const deltas: number[] = [];
  for (const durationMs of [1_000, 3_000, 5_000, 10_000]) {
    const first = page.locator("button[data-repeat-index='0']");
    await first.focus();
    await page.keyboard.down("ArrowDown");
    await page.waitForTimeout(durationMs);
    await page.keyboard.up("ArrowDown");
    const indexAfterRelease = await page.evaluate(() =>
      Number((document.activeElement as HTMLElement | null)?.dataset.repeatIndex ?? -1),
    );
    expect(indexAfterRelease).toBeGreaterThan(0);
    deltas.push(indexAfterRelease);
    await page.waitForTimeout(200);
    await expect(page.locator(`button[data-repeat-index='${indexAfterRelease}']`)).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(windowScrollBeforeHold);
  }

  expect(deltas[1]).toBeGreaterThan(deltas[0] * 2);
  expect(deltas[2]).toBeGreaterThan(deltas[1]);
  expect(deltas[3]).toBeGreaterThan(deltas[2]);
});
