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

for (const outcome of ["published", "missing time", "under review", "reordered images"] as const) {
  test(`handles a manual publication with ${outcome} after the side panel closes`, async ({ context }) => {
    const noteId = "678901234567890123456789";
    let currentNoteId = noteId;
    const postedAt = new Date(Date.now() + 8 * 60 * 60_000).toISOString().slice(0, 16).replace("T", " ");
    await context.route("https://edith.xiaohongshu.com/web_api/sns/v2/note", (route) =>
      route.fulfill({ headers: { "access-control-allow-origin": creatorOrigin }, json: { success: true, code: 0, data: { id: currentNoteId } } }),
    );
    await context.route(creatorOrigin + "/**", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/new/note-manager") {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: `
          <article class="note-card" data-impression='{"noteId":"${currentNoteId}"}'>
            <span class="note-card__title">${title}</span>
            ${outcome === "under review" ? '<span class="note-card__tag--blue">审核中</span>' : ''}
            <div class="note-card__row--time"><span class="note-card__time">${outcome === "missing time" ? "--" : postedAt}</span></div>
          </article>` });
      }
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: editorPage() + `<script>
        document.querySelector('#publish').addEventListener('click', async () => {
          const req = new XMLHttpRequest();
          req.open('POST', 'https://edith.xiaohongshu.com/web_api/sns/v2/note');
          req.onload = () => {
            history.pushState({}, '', '/publish/success');
            document.body.innerHTML = '<div class="success-page"><p class="success-title">发布成功</p></div>';
          };
          req.send();
        });
      </script>` });
    });
    const { page, fill } = await prepareDraft(context);
    const creatorTab = context.waitForEvent("page");
    await fill.click();
    const creator = await creatorTab;
    await expect(page.getByRole("status").filter({ hasText: "已填入，待发布" })).toBeVisible();
    await page.close();
    if (outcome === "reordered images") {
      await creator.locator(".img-preview-area").evaluate((list) => list.prepend(list.lastElementChild!));
    }
    await creator.getByRole("button", { name: "发布", exact: true }).click();
    await expect(creator.locator(".success-title")).toHaveText("发布成功");
    if (outcome === "published") await creator.close();
    const reopened = await openSidePanel(context, await getExtensionId(context));
    await reopened.getByRole("link", { name: "发布", exact: true }).click();
    await reopened.getByLabel("选择草稿").selectOption({ label: title });
    const noteUrl = `https://www.xiaohongshu.com/explore/${noteId}`;
    if (outcome === "published") {
      await expect(reopened.getByText("发布已自动登记，稿件已移到「已发布」。")).toBeVisible();
      await expect(reopened.getByRole("link", { name: "查看笔记 ↗", exact: true })).toHaveAttribute("href", noteUrl);
      const shownTime = await reopened.evaluate((time) => new Date(time.replace(" ", "T") + ":00+08:00").toLocaleString(), postedAt);
      await expect(reopened.getByText(shownTime, { exact: true })).toBeVisible();
      await reopened.getByRole("link", { name: "创作", exact: true }).click();
      await reopened.getByRole("button", { name: "已发布", exact: true }).click();
      await expect(reopened.getByRole("heading", { name: title, exact: true })).toBeVisible();
    } else {
      await expect(reopened.getByText(outcome === "under review" ? /笔记正在审核/ : /请核对笔记链接和实际发布时间/)).toBeVisible();
      await expect(reopened.getByText("暂无发布记录", { exact: true })).toBeVisible();
      await expect(reopened.getByRole("button", { name: "记录发布", exact: true })).toBeVisible();
      if (outcome === "missing time") {
        await expect(reopened.getByLabel("已发布链接")).toHaveValue(noteUrl);
        await expect(reopened.getByLabel("实际发布时间")).toHaveValue("");
        currentNoteId = "678901234567890123456780";
        const retryTab = context.waitForEvent("page");
        await reopened.getByRole("button", { name: "一键填入创作中心", exact: true }).click();
        const retry = await retryTab;
        await expect(reopened.getByRole("status").filter({ hasText: "已填入，待发布" })).toBeVisible();
        await retry.getByRole("button", { name: "发布", exact: true }).click();
        await expect(reopened.getByLabel("已发布链接")).toHaveValue(`https://www.xiaohongshu.com/explore/${currentNoteId}`);
      } else if (outcome === "reordered images") {
        await expect(reopened.getByLabel("已发布链接")).toHaveValue("");
      }
    }
  });
}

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
