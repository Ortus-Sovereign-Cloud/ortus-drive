// WCAG 2.2 AA with axe on this app's screens: desktop and phone, light
// and dark: the drive with the New menu open, a folder with a file's
// details open, and the share dialog (with Advanced open). The page's CSP
// forbids inline scripts; the test bypasses it to put axe in.
import { expect, test, type Page } from "@playwright/test";
import en from "../src/locales/en.js";
import { axe } from "./axe.js";

test.use({ bypassCSP: true });

const headers = { "X-Requested-With": "ortus" };
const home = (page: Page) => page.locator("ortus-drive-home");

async function settle(page: Page): Promise<void> {
  // Live streams keep the network busy: wait for the screen instead.
  await page.locator("main#content > *").first().waitFor();
  await page.waitForTimeout(1000);
}

for (const [name, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the drive screens pass axe: ${name}, ${scheme}`, async ({ page, request }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme });
      // A folder of its own, with a folder in it, for this run.
      const made = (await (await request.post("/api/v1/drive/folders", { headers, data: { name: `Axe ${name} ${scheme}` } })).json()) as { id: string };
      await request.post("/api/v1/drive/folders", { headers, data: { parent: made.id, name: "Inside" } });
      const failures: string[] = [];
      const check = async (what: string) => failures.push(...(await axe(page)).map((f) => `${what}: ${f}`));

      await page.goto("/drive");
      await settle(page);
      await check("/drive");
      await home(page).getByRole("button", { name: en.new, exact: true }).click();
      await expect(home(page).getByRole("menu")).toBeVisible();
      await check("/drive, the New menu");

      await page.goto(`/drive?folder=${made.id}`);
      await settle(page);
      await home(page).getByRole("button", { name: en.gridView }).click();
      await expect(home(page).getByRole("table")).toHaveCount(0);
      await check("a folder, the grid view");
      await home(page).getByRole("button", { name: en.listView }).click();
      await home(page).getByRole("button", { name: "Details of Inside" }).click();
      await expect(home(page).getByRole("region", { name: "Inside" })).toBeVisible();
      await check("a folder, details open");

      await page.goto(`/drive?file=${made.id}&share=1`);
      await settle(page);
      const share = page.locator("ortus-drive-file").getByRole("dialog");
      await expect(share).toBeVisible();
      await check("the share dialog");
      await share.getByText(en.advanced, { exact: true }).click();
      await check("the share dialog, Advanced open");
      expect(failures).toEqual([]);
    });
  }
}
