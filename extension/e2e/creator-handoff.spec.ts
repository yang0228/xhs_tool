import type { BrowserContext } from "@playwright/test";
import { test, expect } from "./fixtures";
import { getExtensionId, openSidePanel } from "./helpers";

const creatorOrigin = "https://creator.xiaohongshu.com";
const title = "周末散步手记";
const body = Array.from({ length: 15 }, (_, index) => `第 ${index + 1} 段散步记录 <观察>`).join("\n");

function editorPage(existingTitle = "", failSecondUpload = false) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <div class="title-container"><div class="d-input"><input aria-label="标题" value="${existingTitle}"></div></div>
    <div class="edit-container"><div class="tiptap" role="textbox" aria-label="正文" contenteditable="true"><p><br></p></div></div>
    <input class="upload-input" type="file" accept="image/png,image/jpeg,image/webp">
    <div class="img-preview-area"></div>
    <button id="publish" type="button">发布</button><output id="published">0</output>
    <script>
      const input = document.querySelector('input[type=file]');
      const previews = document.querySelector('.img-preview-area');
      document.getElementById('publish').addEventListener('click', () => {
        document.getElementById('published').textContent = '1';
      });
      input.addEventListener('change', () => {
        for (const file of input.files) {
          const item = document.createElement('div');
          item.className = 'pr';
          item.setAttribute('aria-busy', 'true');
          const img = new Image();
          img.alt = file.name;
          item.append(img);
          previews.append(item);
          if (${failSecondUpload} && previews.children.length === 2) {
            item.setAttribute('aria-busy', 'false');
            item.append('上传失败');
            continue;
          }
          setTimeout(() => {
            img.onload = () => item.setAttribute('aria-busy', 'false');
            img.src = URL.createObjectURL(file);
          }, 75);
        }
      });
    </script>`;
}

async function prepareDraft(context: BrowserContext) {
  const page = await openSidePanel(context, await getExtensionId(context));
  await page.getByRole("link", { name: "创作", exact: true }).click();
  await page.getByRole("link", { name: "新建", exact: true }).click();
  await page.getByLabel("标题", { exact: true }).fill(title);
  await page.getByLabel("正文", { exact: true }).fill(body);
  await page.getByRole("button", { name: "生成预览", exact: true }).click();
  await expect(page.getByAltText("正文卡片 2预览", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /^已保存$/ })).toBeVisible();
  await page.getByRole("button", { name: "准备发布 →", exact: true }).click();
  const fill = page.getByRole("button", { name: "一键填入创作中心", exact: true });
  await expect(fill).toBeEnabled();
  return { page, fill };
}

test("fills an empty creator page with ordered card PNGs and leaves publish to the user", async ({ context }) => {
  await context.route(creatorOrigin + "/**", (route) =>
    route.fulfill({ contentType: "text/html", body: editorPage() }),
  );
  const { page, fill } = await prepareDraft(context);
  const opened = context.waitForEvent("page");
  await fill.click();
  const creator = await opened;
  await expect(page.getByRole("status").filter({ hasText: "已填入，待发布" })).toBeVisible();
  await expect(creator.getByRole("textbox", { name: "标题", exact: true })).toHaveValue(title);
  expect((await creator.getByRole("textbox", { name: "正文", exact: true }).innerText()).trim()).toBe(body);
  await expect(creator.locator(".img-preview-area img")).toHaveCount(3);
  expect(await creator.locator(".img-preview-area img").evaluateAll((images) =>
    images.map((img) => img.getAttribute("alt")),
  )).toEqual(["01.png", "02.png", "03.png"]);
  await expect(creator.locator("#published")).toHaveText("0");
  await expect(page.getByRole("button", { name: "复制标题", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "复制正文", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "导出完整发布包 ZIP", exact: true })).toBeEnabled();
});

test("opens the login page for manual verification and resumes the same tab", async ({ context }) => {
  let signedIn = false;
  await context.route(creatorOrigin + "/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/login") return route.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>请扫码登录</h1>" });
    return signedIn
      ? route.fulfill({ contentType: "text/html", body: editorPage() })
      : route.fulfill({ contentType: "text/html", body: '<script>location.replace("/login")</script>' });
  });
  const { page, fill } = await prepareDraft(context);
  const opened = context.waitForEvent("page");
  await fill.click();
  const creator = await opened;
  await expect(page.getByRole("alert")).toContainText("登录");
  await expect(creator.getByRole("heading", { name: "请扫码登录" })).toBeVisible();
  signedIn = true;
  await creator.goto(creatorOrigin + "/");
  const tabCount = context.pages().length;
  await page.getByRole("button", { name: "继续填入创作中心", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "已填入，待发布" })).toBeVisible();
  await expect(creator.locator(".img-preview-area .pr")).toHaveCount(3);
  expect(context.pages()).toHaveLength(tabCount);
});

test("leaves an existing creator draft intact", async ({ context }) => {
  await context.route(creatorOrigin + "/**", (route) =>
    route.fulfill({ contentType: "text/html", body: editorPage("原有内容") }),
  );
  const { page, fill } = await prepareDraft(context);
  const opened = context.waitForEvent("page");
  await fill.click();
  const creator = await opened;
  await expect(page.getByRole("alert")).toContainText("已有内容");
  await expect(creator.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("原有内容");
  await expect(creator.locator(".img-preview-area .pr")).toHaveCount(0);
});

test("reports upload progress and avoids duplicating a failed upload", async ({ context }) => {
  await context.route(creatorOrigin + "/**", (route) =>
    route.fulfill({ contentType: "text/html", body: editorPage("", true) }),
  );
  const { page, fill } = await prepareDraft(context);
  const opened = context.waitForEvent("page");
  await fill.click();
  const creator = await opened;
  await expect(page.getByRole("alert")).toContainText("已上传 1/3 张");
  await expect(creator.locator(".img-preview-area .pr")).toHaveCount(2);
  await page.getByRole("button", { name: "继续填入创作中心", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("第 2 张");
  await expect(creator.locator(".img-preview-area .pr")).toHaveCount(2);
  await expect(creator.locator("#published")).toHaveText("0");
});
