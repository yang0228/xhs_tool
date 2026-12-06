import { test, expect } from "./fixtures";
import { getExtensionId, openSidePanel } from "./helpers";

test("generates one complete copy for selected materials and only adopts it after confirmation", async ({ context }) => {
  const page = await openSidePanel(context, await getExtensionId(context));
  const go = (name: string) => page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
  const saveDraft = async () => {
    await page.getByRole("button", { name: "保存草稿", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^已保存$/ })).toBeVisible();
  };

  await go("创作");
  await page.getByRole("link", { name: "新建", exact: true }).click();
  await page.getByLabel("标题", { exact: true }).fill("原有的笔记");
  await page.getByLabel("正文", { exact: true }).fill("保留原有正文。");
  await saveDraft();

  const inputs = [
    { title: "散步记录", content: "星期六沿着河边走了一圈，记录了三种树。" },
    { title: "观察清单", content: "带好水和笔记本，记录看到的树叶。" },
  ];
  let requests = 0;
  const result = { title: "周末散步观察清单", content: "沿河边散步时，带上水和笔记本，记录遇到的三种树。" };
  await context.route("http://localhost:8000/api/ai/xhs-copy", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    requests++;
    expect(route.request().postDataJSON().materials).toEqual(inputs);
    return route.fulfill({
      status: requests === 1 ? 504 : 200,
      headers: { "access-control-allow-origin": "*" },
      json: requests === 1 ? { detail: "生成文案超时，请重试" } : result,
    });
  });
  let created = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/drafts") created++;
  });
  for (const input of inputs) {
    await go("采集");
    await page.getByRole("button", { name: "手动粘贴", exact: true }).click();
    await page.getByLabel("素材标题", { exact: true }).fill(input.title);
    await page.getByLabel("素材正文", { exact: true }).fill(input.content);
    await page.getByRole("button", { name: "保存素材", exact: true }).click();
    await expect(page.getByRole("link", { name: "前往素材库", exact: true })).toBeVisible();
    await go("素材库");
  }
  for (const input of inputs) await page.getByRole("checkbox", { name: input.title, exact: true }).check();
  const generate = page.getByRole("button", { name: "一键生成小红书文案", exact: true });
  await expect(generate).toBeVisible();
  const more = page.locator("summary").filter({ hasText: /^更多$/ });
  const actionBoxes = await Promise.all([generate.boundingBox(), more.boundingBox()]);
  expect(actionBoxes[0]!.y).toBe(actionBoxes[1]!.y);
  const original = page.getByRole("button", { name: "原文创作", exact: true });
  const outline = page.getByRole("button", { name: "AI 生成提纲", exact: true });
  const index = page.getByRole("button", { name: "为所选素材建索引", exact: true });
  await expect(outline).toBeHidden();
  await expect(index).toBeHidden();
  await expect(original).toBeHidden();
  await more.click();
  await expect(original).toBeEnabled();
  await expect(outline).toBeEnabled();
  await expect(index).toBeEnabled();
  await more.click();
  await expect(original).toBeHidden();
  await expect(outline).toBeHidden();
  await generate.click();
  await expect(page.getByRole("alert")).toContainText("生成文案超时");
  expect(requests).toBe(1);
  await generate.click();
  await expect(page.getByRole("heading", { name: result.title, exact: true })).toBeVisible();
  await expect(page.getByText(result.content, { exact: true })).toBeVisible();
  expect(created).toBe(0);
  await page.getByRole("button", { name: "放弃文案", exact: true }).click();
  await expect(page.getByRole("heading", { name: result.title, exact: true })).toHaveCount(0);
  expect(created).toBe(0);

  await generate.click();
  await page.getByRole("button", { name: "带入新草稿", exact: true }).click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue(result.title);
  await expect(page.getByLabel("正文", { exact: true })).toHaveValue(result.content);
  const references = page.getByText("已保存的素材依据 · 2", { exact: true });
  await expect(references).toBeVisible();
  await references.click();
  await expect(page.getByText("[1] 散步记录 · 待复核", { exact: true })).toBeVisible();
  expect(requests).toBe(3);
  await saveDraft();
  await page.getByRole("link", { name: "全部草稿", exact: true }).click();
  await expect(page.getByRole("heading", { name: "原有的笔记", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: result.title, exact: true })).toBeVisible();
});
