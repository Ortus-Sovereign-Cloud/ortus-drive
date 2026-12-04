// The drive (boards Drive and ShareDialog): folders from New and the side
// tree, uploads with their progress and by the drop zone, the Size column
// with a folder's item count, a file's details from its info button, a
// document from New when Docs is installed, a document's preview and
// versions, sharing with suggestions, roles per person and Notify people,
// a label that allows a link (under Advanced), the link switch and the
// link opened without an account, with its password.
import { expect, test, type Page, type Route } from "@playwright/test";
import en from "../src/locales/en.js";

test.describe.configure({ mode: "serial" });

const home = (page: Page) => page.locator("ortus-drive-home");
const file = (page: Page) => page.locator("ortus-drive-file");
const headers = { "X-Requested-With": "ortus" };
const fill = (text: string, args: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(args[k]));
const plural = (forms: unknown, count: number) => fill((forms as Record<string, string>)[count === 1 ? "one" : "other"]!, { count });

/** Adds an app to what /apps answers (the shell keeps the real ones). */
async function withApp(page: Page, id: string): Promise<void> {
  await page.route("**/api/v1/apps", async (route: Route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { apps: { id: string }[] };
    body.apps.push({ id, group: "work", path: `/${id}`, today: false } as { id: string });
    await route.fulfill({ response, json: body });
  });
}

/** Opens a folder of the list by its name. */
async function into(page: Page, name: string): Promise<void> {
  await home(page).getByRole("table").getByRole("button", { name, exact: true }).click();
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText(name);
}

async function newFolder(page: Page, name: string): Promise<void> {
  await home(page).getByRole("button", { name: en.new, exact: true }).click();
  await home(page).getByRole("menuitem", { name: en.newFolderItem }).click();
  const dialog = home(page).getByRole("dialog", { name: en.newFolder });
  await dialog.getByLabel(en.folderName).fill(name);
  await dialog.getByRole("button", { name: en.create }).click();
  await expect(home(page).getByRole("table").getByRole("button", { name, exact: true })).toBeVisible();
}

test.beforeAll(async ({ request }) => {
  await request.post("/api/v1/admin/users", { headers, data: { email: "marek@ministry.example", name: "Marek Nowak", role: "member", groups: ["flood-team"], language: "pl" } });
});

test("folders and uploads: sizes, a folder's count, details from the info button", async ({ page }) => {
  await page.goto("/drive");
  await newFolder(page, "Shelters");
  await into(page, "Shelters");
  const crumbs = home(page).getByRole("navigation", { name: en.folderPath });
  await expect(crumbs.getByRole("button", { name: en.myDrive })).toBeVisible();
  await expect(home(page).getByRole("status")).toHaveText(en.emptyFolder);
  await expect(home(page).locator(".dropzone")).toContainText(fill(en.dropHere, { folder: "Shelters" }));
  await expect(home(page).locator(".dropzone").getByRole("button", { name: en.chooseFiles })).toBeVisible();
  await home(page).locator("input.files").setInputFiles([
    { name: "shelter-agreement.txt", mimeType: "text/plain", buffer: Buffer.from("Shelter agreement\n\nClause 4: the school on Park Street is the second site.") },
    { name: "site-photo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") },
  ]);
  await expect(home(page).getByRole("status").filter({ hasText: /uploaded/ })).toBeVisible();
  const table = home(page).getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByRole("columnheader", { name: en.size })).toBeVisible();
  await expect(table.getByRole("row", { name: /shelter-agreement\.txt/ })).toContainText("1 kB");
  await expect(table.getByRole("row", { name: /shelter-agreement\.txt/ })).toContainText(en.you);

  // A click on the row picks it out; the details wait for the info button.
  await table.getByRole("row", { name: /shelter-agreement\.txt/ }).getByRole("cell").nth(2).click();
  await expect(table.getByRole("row", { name: /shelter-agreement\.txt/ })).toHaveClass("selected");
  const detail = home(page).getByRole("region", { name: "shelter-agreement.txt" });
  await expect(detail).toBeHidden();
  await table.getByRole("button", { name: fill(en.detailsOf, { name: "shelter-agreement.txt" }) }).click();
  await expect(detail).toContainText("Clause 4");
  await detail.getByRole("button", { name: en.closeDetails }).click();
  await expect(detail).toBeHidden();
  await expect(table.getByRole("button", { name: fill(en.detailsOf, { name: "shelter-agreement.txt" }) })).toBeFocused();

  // Up the path: the folder counts what is in it.
  await crumbs.getByRole("button", { name: en.myDrive }).click();
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText(en.myDrive);
  await expect(home(page).getByRole("table").getByRole("row", { name: /Shelters/ })).toContainText(plural(en.nItems, 2));
  await page.screenshot({ path: "test-results/drive.png" });
});

test("the folder tree under My files opens lazily and leads into folders", async ({ page }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  await newFolder(page, "Plans");
  await page.goto("/drive");
  const nav = home(page).getByRole("navigation", { name: en.drive });
  await expect(nav.getByRole("button", { name: fill(en.foldersIn, { name: en.myDrive }) })).toHaveAttribute("aria-expanded", "true");
  const shelters = nav.getByRole("button", { name: "Shelters", exact: true });
  await expect(shelters).toBeVisible();
  await expect(nav.getByRole("button", { name: "Plans", exact: true })).toHaveCount(0);
  const twist = nav.getByRole("button", { name: fill(en.foldersIn, { name: "Shelters" }) });
  await twist.click();
  await expect(twist).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("button", { name: "Plans", exact: true }).click();
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Plans");
  await expect(nav.getByRole("button", { name: "Plans", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(home(page).getByRole("navigation", { name: en.folderPath })).toContainText("Shelters");
  // Closing a branch hides its folders; the other places stay.
  await twist.click();
  await expect(nav.getByRole("button", { name: "Plans", exact: true })).toHaveCount(0);
  for (const place of [en.sharedWithMe, en.recent, en.starred, en.fromEmail, en.trash]) await expect(nav.getByRole("button", { name: place })).toBeVisible();
  await expect(home(page).getByRole("meter", { name: en.storageUsed })).toHaveCount((await page.request.get("/api/v1/drive/quota").then((r) => r.json()) as { quota: number | null }).quota ? 1 : 0);
  // A reload in a folder opens the tree down to it.
  await page.reload();
  await expect(nav.getByRole("button", { name: "Plans", exact: true })).toHaveAttribute("aria-current", "page");
});

test("files dropped on the drop zone upload into the folder", async ({ page }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  await into(page, "Plans");
  const zone = home(page).locator(".dropzone");
  const data = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(["Floor plan notes"], "floor-plan-notes.txt", { type: "text/plain" }));
    return d;
  });
  await zone.dispatchEvent("dragover", { dataTransfer: data });
  await expect(home(page).locator(".body.drop")).toHaveCount(1);
  await zone.dispatchEvent("drop", { dataTransfer: data });
  await expect(home(page).getByRole("table")).toContainText("floor-plan-notes.txt");
  await expect(home(page).locator(".body.drop")).toHaveCount(0);
});

test("the grid view: a tile opens, its info button shows the details", async ({ page }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  await home(page).getByRole("button", { name: en.gridView }).click();
  await expect(home(page).getByRole("table")).toHaveCount(0);
  await home(page).getByRole("button", { name: fill(en.detailsOf, { name: "shelter-agreement.txt" }) }).click();
  const detail = home(page).getByRole("region", { name: "shelter-agreement.txt" });
  await expect(detail).toContainText("Clause 4");
  await home(page).locator(".grid").getByRole("button", { name: "Plans", exact: true }).click();
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText("Plans");
  await home(page).getByRole("button", { name: en.listView }).click();
  await expect(home(page).getByRole("table")).toBeVisible();
});

test("New makes a folder, and a document when Docs is installed", async ({ page }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  const newButton = home(page).getByRole("button", { name: en.new, exact: true });
  await newButton.click();
  const menu = home(page).getByRole("menu", { name: en.new });
  await expect(menu.getByRole("menuitem")).toHaveCount(1);
  await expect(menu.getByRole("menuitem", { name: en.newFolderItem })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(newButton).toBeFocused();

  await withApp(page, "docs");
  let made: unknown = null;
  await page.route("**/api/v1/docs/documents", async (route) => {
    made = route.request().postDataJSON();
    await route.fulfill({ json: { id: "doc-e2e", path: "/Shelters/Shelter plan" } });
  });
  await page.route(/\/docs\?doc=doc-e2e$/, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Docs</title><h1>Docs</h1>" }));
  await page.reload();
  const folder = new URL(page.url()).searchParams.get("folder");
  await newButton.click();
  await expect(menu.getByRole("menuitem")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: en.newDocumentItem })).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = home(page).getByRole("dialog", { name: en.newDocument });
  await dialog.getByLabel(en.documentName).fill("Shelter plan");
  await dialog.getByRole("button", { name: en.create }).click();
  await expect(page).toHaveURL(/\/docs\?doc=doc-e2e$/);
  expect(made).toEqual({ parent: folder, name: "Shelter plan" });
});

test("a document opens with its preview and versions", async ({ page }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  // A double click on the row opens it, as a click on its name does.
  await home(page).getByRole("table").getByRole("row", { name: /shelter-agreement\.txt/ }).getByRole("cell").nth(2).dblclick();
  await expect(file(page).getByRole("heading", { level: 1 })).toHaveText("shelter-agreement.txt");
  await expect(file(page).getByRole("article")).toContainText("the school on Park Street");
  await file(page).getByRole("button", { name: en.versions }).click();
  await expect(file(page).getByRole("dialog", { name: en.versions })).toContainText("Version 1");
});

test("sharing follows the label, under Advanced; the link switch; the link opens without an account", async ({ page, browser }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  await home(page).getByRole("table").getByRole("button", { name: "shelter-agreement.txt", exact: true }).click();
  await file(page).getByRole("button", { name: en.share, exact: true }).click();
  const share = file(page).getByRole("dialog", { name: "Share “shelter-agreement.txt”" });
  await expect(share.getByRole("checkbox", { name: en.notifyPeople })).toBeChecked();
  await share.getByRole("combobox", { name: en.addPeople }).fill("marek@ministry.example");
  await share.getByRole("button", { name: en.add, exact: true }).click();
  const access = share.getByRole("list", { name: en.peopleWithAccess });
  await expect(access).toContainText("Marek Nowak");
  await expect(access.getByRole("combobox", { name: fill(en.accessFor, { who: "Marek Nowak" }) })).toHaveValue("edit");

  // INTERNAL (the default) allows no links: the switch stays off.
  const link = share.getByRole("switch", { name: en.anyoneWithLink });
  await link.click();
  await expect(share.getByRole("alert")).toContainText("cannot be shared this way");
  await expect(link).not.toBeChecked();

  // Advanced holds the role for people added (comment among them), the
  // label and, with a link, blocking downloads.
  const advanced = share.locator("details.advanced");
  await expect(share.getByLabel(en.label)).toBeHidden();
  await share.getByText(en.advanced, { exact: true }).click();
  await expect(advanced.getByLabel(en.roleForNew).locator("option")).toHaveText([en.canView, en.canComment, en.canEdit]);
  await share.getByLabel(en.label).selectOption("public");
  await link.click();
  await expect(link).toBeChecked();
  await expect(share.getByText(en.linkNoteDownload)).toBeVisible();
  await expect(share.getByText(plural(en.openedTimes, 0))).toBeVisible();
  const block = advanced.getByRole("checkbox", { name: en.blockDownloads });
  await block.check();
  await expect(share.getByText(en.linkNoteNoDownload)).toBeVisible();
  await block.uncheck();
  await expect(share.getByText(en.linkNoteDownload)).toBeVisible();
  await share.getByLabel(en.password).fill("river-gauge-42");
  await share.getByLabel(en.password).press("Tab");
  await expect(share.getByLabel(en.password)).toHaveAttribute("placeholder", en.on);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await share.getByRole("button", { name: en.copyLink }).click();
  await expect(share.getByRole("status")).toHaveText(en.linkCopied);
  const url = await share.locator(".url span").textContent();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`http://${url}`);
  await page.screenshot({ path: "test-results/share.png" });
  await share.getByRole("button", { name: en.done }).click();
  await expect(share).toBeHidden();

  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const outside = await visitor.newPage();
  await outside.goto(`http://${url}`);
  const pub = outside.locator("ortus-drive-public");
  await pub.getByLabel(en.linkPassword).fill("wrong-password");
  await pub.getByRole("button", { name: en.openLink }).click();
  await expect(pub.getByRole("alert")).toHaveText(en.wrongPassword);
  await pub.getByLabel(en.linkPassword).fill("river-gauge-42");
  await pub.getByRole("button", { name: en.openLink }).click();
  await expect(pub.getByRole("heading", { level: 1 })).toHaveText("shelter-agreement.txt");
  await expect(pub.getByRole("article")).toContainText("Clause 4");
  await expect(pub.getByRole("button", { name: en.download })).toBeVisible();

  // The list shows the item's sharing as chips.
  await page.goto("/drive");
  await into(page, "Shelters");
  const row = home(page).getByRole("table").getByRole("row", { name: /shelter-agreement\.txt/ });
  await expect(row.locator(".chip")).toHaveText([en.chipShared, en.chipLink]);

  // /drive?file=…&share=1 (the Docs editor's Share) opens the dialog.
  await page.goto(`/drive?file=${new URL(page.url()).searchParams.get("folder")}&share=1`);
  await expect(file(page).getByRole("dialog", { name: "Share “Shelters”" })).toBeVisible();

  // The switch off stops the link.
  await page.goto("/drive");
  await into(page, "Shelters");
  await home(page).getByRole("table").getByRole("button", { name: "shelter-agreement.txt", exact: true }).click();
  await file(page).getByRole("button", { name: en.share, exact: true }).click();
  await share.getByRole("switch", { name: en.anyoneWithLink }).click();
  await expect(share.getByRole("switch", { name: en.anyoneWithLink })).not.toBeChecked();
  await expect(share.locator(".url")).toHaveCount(0);
  await outside.goto(`http://${url}`);
  await expect(outside.locator("ortus-drive-public")).toContainText(en.linkEnded);
  await visitor.close();
});

test("sharing a folder: suggestions of people and groups, a role per row, Notify people off", async ({ page, request }) => {
  const groups = ((await (await request.get("/api/v1/admin/groups", { headers })).json()) as { groups: { id: string; name: string; members: number }[] }).groups;
  const flood = groups.find((g) => g.name === "flood-team")!;
  expect(flood).toBeTruthy();
  await withApp(page, "people");
  await page.route("**/api/v1/people/directory**", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    const people = [{ name: "Marek Nowak", email: "marek@ministry.example", groups: [flood.id] }].filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
    return route.fulfill({ json: { people, total: 2 } });
  });
  await page.route("**/api/v1/people/groups", (route) => route.fulfill({ json: { groups } }));

  await page.goto("/drive");
  await into(page, "Shelters");
  await into(page, "Plans");
  await home(page).getByRole("button", { name: en.shareFolder }).click();
  const share = file(page).getByRole("dialog", { name: "Share “Plans”" });
  await expect(share).toBeVisible();
  expect(new URL(page.url()).searchParams.get("share")).toBe("1");

  const notify = share.getByRole("checkbox", { name: en.notifyPeople });
  await notify.uncheck();
  const finder = share.getByRole("combobox", { name: en.addPeople });
  await finder.fill("mar");
  const options = share.getByRole("listbox", { name: en.suggestions });
  await expect(options.getByRole("option")).toHaveCount(1);
  await expect(options.getByRole("option", { name: /Marek Nowak/ })).toHaveAttribute("aria-selected", "true");
  await expect(finder).toHaveAttribute("aria-expanded", "true");
  const posted = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/shares"));
  await finder.press("Enter");
  expect((await posted).postDataJSON()).toMatchObject({ email: "marek@ministry.example", role: "edit", notify: false });
  const access = share.getByRole("list", { name: en.peopleWithAccess });
  const role = access.getByRole("combobox", { name: fill(en.accessFor, { who: "Marek Nowak" }) });
  await expect(role).toHaveValue("edit");
  await expect(role.locator("option")).toHaveText([en.canView, en.canComment, en.canEdit]);

  // A new role is the share again, without telling anyone again.
  const changed = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/shares"));
  await role.selectOption("comment");
  expect((await changed).request().postDataJSON()).toMatchObject({ email: "marek@ministry.example", role: "comment", notify: false });
  await expect(role).toHaveValue("comment");
  const listed = (await (await request.get(`/api/v1/drive/items/${new URL(page.url()).searchParams.get("file")}/shares`, { headers })).json()) as { people: { email: string; role: string }[] };
  expect(listed.people.find((p) => p.email === "marek@ministry.example")?.role).toBe("comment");

  // A group, from the suggestions, by a click.
  await finder.fill("flood");
  await options.getByRole("option", { name: /flood-team/ }).click();
  await expect(access).toContainText("flood-team");
  await expect(access.getByRole("combobox", { name: fill(en.accessFor, { who: "flood-team" }) })).toHaveValue("edit");
  await access.getByRole("button", { name: fill(en.removeAccess, { who: "flood-team" }) }).click();
  await expect(access).not.toContainText("flood-team");
  // Escape closes the suggestions, not the dialog.
  await finder.fill("flood");
  await expect(options.getByRole("option", { name: /flood-team/ })).toBeVisible();
  await finder.press("Escape");
  await expect(options).toBeHidden();
  await expect(share).toBeVisible();
});

test("the Next UI screens at 1440 x 900", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-04T15:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/drive");
  await into(page, "Shelters");
  const table = home(page).getByRole("table");
  await table.getByRole("row", { name: /shelter-agreement\.txt/ }).getByRole("cell").nth(2).click();
  await expect(table.getByRole("row", { name: /Plans/ })).toContainText(plural(en.nItems, 1));
  await page.mouse.move(0, 0);
  await page.screenshot({ path: "test-results/screens/next-ui-drive.png" });
  await table.getByRole("button", { name: "Plans", exact: true }).click();
  await home(page).getByRole("button", { name: en.shareFolder }).click();
  const share = file(page).getByRole("dialog", { name: "Share “Plans”" });
  const finder = share.getByRole("combobox", { name: en.addPeople });
  await finder.fill("marek@ministry.example");
  await share.getByRole("button", { name: en.add, exact: true }).click();
  await expect(finder).toHaveValue("");
  await finder.fill("anna@regional.example");
  await share.getByRole("button", { name: en.add, exact: true }).click();
  await share.getByLabel(en.reason).fill("The regional office checks the plans.");
  await share.getByRole("button", { name: en.add, exact: true }).click();
  await expect(share.getByRole("list", { name: en.peopleWithAccess })).toContainText(fill(en.outsideAt, { domain: "regional.example" }));
  // A public label, so the link can be on; Advanced closed, as on the board.
  await share.getByLabel(en.label).selectOption("public");
  await share.getByRole("switch", { name: en.anyoneWithLink }).click();
  await expect(share.getByText(en.linkNoteDownload)).toBeVisible();
  await share.getByText(en.advanced, { exact: true }).click();
  await share.getByRole("combobox", { name: en.addPeople }).focus();
  await page.screenshot({ path: "test-results/screens/next-ui-share.png" });
});

test("trash and back", async ({ page }) => {
  await page.goto("/drive");
  await into(page, "Shelters");
  const table = home(page).getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(4);
  await table.getByRole("button", { name: fill(en.detailsOf, { name: "site-photo.png" }) }).click();
  await home(page).getByRole("region", { name: "site-photo.png" }).getByRole("button", { name: en.moveToTrash }).click();
  await expect(table.getByRole("row")).toHaveCount(3);
  await home(page).getByRole("navigation", { name: en.drive }).getByRole("button", { name: en.trash }).click();
  await home(page).getByRole("table").getByRole("button", { name: en.restore }).click();
  await expect(home(page).getByRole("status")).toHaveText(en.trashEmpty);
});
