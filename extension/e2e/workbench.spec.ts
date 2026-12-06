import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { test, expect } from "./fixtures";
import { getExtensionId, openSidePanel } from "./helpers";

test("personal creation loop includes evidence, real Canvas, ZIP, snapshot and review", async ({
  context,
}, testInfo) => {
  const page = await openSidePanel(context, await getExtensionId(context));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("link", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "读取创作档案" }).click();
  await page.getByLabel("内容定位", { exact: true }).fill("分享个人效率实践");
  await page
    .getByLabel("语气与风格", { exact: true })
    .fill("简洁、真诚，不夸大");
  await page.getByRole("button", { name: "保存创作档案" }).click();
  await expect(page.getByText("创作档案已加密保存")).toBeVisible();
  await page
    .getByRole("checkbox", { name: "允许 RAG 保存所选素材的明文副本" })
    .check();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "采集", exact: true })
    .click();
  await page.getByRole("button", { name: "手动粘贴" }).click();
  await page.getByLabel("素材标题", { exact: true }).fill("我的清单实践");
  await page
    .getByLabel("素材正文", { exact: true })
    .fill(
      "我会先写清单，安排执行时间，再记录完成情况。这是个人实践，不代表所有人的结果。",
    );
  await page.getByRole("button", { name: "保存素材", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "前往素材库", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "创作", exact: true })
    .click();
  await page.getByRole("link", { name: "新建", exact: true }).click();
  await page.getByLabel("创作状态", { exact: true }).selectOption("idea");
  await page.locator("#draft-title").fill("清单怎样帮助我安排一天");
  await page.getByText("填写单篇简报", { exact: true }).click();
  await page
    .getByLabel("核心观点", { exact: true })
    .fill("以自己的执行记录作为依据");
  await page.getByRole("button", { name: "使用个人风格" }).click();
  await expect(page.getByText(/已采用风格快照/)).toBeVisible();
  await page.getByPlaceholder("输入标签，回车添加").fill("效率");
  await page.getByPlaceholder("输入标签，回车添加").press("Enter");
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /^已保存$/ }),
  ).toBeVisible();
  await expect(page.locator("#draft-content")).toHaveValue("");
  await page.getByRole("button", { name: "生成带引用正文" }).click();
  await expect(
    page.getByRole("button", { name: "采用带引用建议" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "采用带引用建议" }).click();
  await expect(page.locator("#draft-content")).toHaveValue(/清单.*\[1\]/);
  await page.getByLabel("创作状态", { exact: true }).selectOption("ready");
  const coverPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO47hsEAAN1AXeNfMKaAAAAAElFTkSuQmCC",
    "base64",
  );
  const otherPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPwLIkGAAIiARmeb/beAAAAAElFTkSuQmCC",
    "base64",
  );
  await context.route("http://localhost:8000/api/images**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const pathname = new URL(route.request().url()).pathname;
    const headers = { "access-control-allow-origin": "*" };
    if (pathname.endsWith("/content")) return route.fulfill({
      headers,
      body: pathname.endsWith("/cover-image/content") ? coverPng : otherPng,
      contentType: "image/png",
    });
    return route.fulfill({ headers, json: pathname.endsWith("/download-url")
      ? { storage_backend: "local" }
      : { items: [
        { id: "cover-image", original_filename: "封面图片.png" },
        { id: "other-image", original_filename: "配图.png" },
      ], total: 2, page: 1 },
    });
  });
  const studio = page.getByRole("region", { name: "图文卡片工作台", exact: true });
  const coverImages = studio.getByRole("group", { name: "封面配图", exact: true });
  await expect(studio.getByRole("button", { name: "从图片库选图", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "选择配图", exact: true }).click();
  await page.getByRole("button", { name: "选择图片 配图.png", exact: true }).click();
  await page.getByRole("button", { name: "选择图片 封面图片.png", exact: true }).click();
  await page.getByRole("button", { name: "收起图片库", exact: true }).click();
  const selectedImages = page.getByRole("group", { name: "已选配图", exact: true });
  await expect(selectedImages.getByRole("img")).toHaveCount(2);
  await expect(selectedImages.getByText(/^配图 [12]/)).toHaveCount(0);
  const coverThumbnail = coverImages.getByRole("button", { name: "封面图片.png", exact: true });
  await expect(coverThumbnail.locator("img")).toHaveAttribute("src", /^blob:/);
  await expect(coverImages.getByRole("button", { name: "配图.png", exact: true })).toHaveAttribute("aria-pressed", "true");
  const noCover = coverImages.getByRole("button", { name: "无配图", exact: true });
  await noCover.click();
  await expect(noCover).toHaveAttribute("aria-pressed", "true");
  await coverThumbnail.click();
  await expect(coverThumbnail).toHaveAttribute("aria-pressed", "true");
  const imageCard = page.locator(".card").filter({ has: page.getByRole("heading", { name: /^配图 ·/ }) });
  const expectCardsAligned = async () => {
    const [studioBox, imageBox] = await Promise.all([studio.boundingBox(), imageCard.boundingBox()]);
    expect(studioBox!.x).toBeCloseTo(imageBox!.x, 0);
    expect(studioBox!.width).toBeCloseTo(imageBox!.width, 0);
  };
  await expectCardsAligned();
  const stylePicker = studio.locator(".card-style-picker");
  const previewButton = studio.getByRole("button", { name: "生成预览", exact: true });
  const pickerRows = stylePicker.locator(".card-style-options");
  const expectPickerEdges = async (left: number, right: number) => {
    for (const row of await pickerRows.all()) {
      const box = (await row.boundingBox())!;
      expect(box.x).toBeCloseTo(left, 0);
      expect(box.x + box.width).toBeCloseTo(right, 0);
    }
  };
  const sidePanelSize = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectCardsAligned();
  const studioTitle = await studio.getByRole("heading", { name: "图文卡片", exact: true }).boundingBox();
  const buttonBox = await previewButton.boundingBox();
  await expectPickerEdges(studioTitle!.x, buttonBox!.x + buttonBox!.width);
  await page.setViewportSize(sidePanelSize);
  await stylePicker.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await stylePicker.screenshot({ path: testInfo.outputPath("card-style-picker.png") });
  for (const name of ["卡片模板", "卡片配色"]) {
    const group = studio.getByRole("group", { name });
    const row = group.locator(".card-style-options");
    const previous = group.getByRole("button", { name: `上一组${name}` });
    const next = group.getByRole("button", { name: `下一组${name}` });
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();
    await expect(row).toBeVisible();
    const layout = await row.evaluate((el) => {
      const { right, width } = el.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(el).columnGap);
      const cards = Array.from(el.children, (card) => card.getBoundingClientRect());
      return {
        cardWidth: cards[0].width,
        thirdOfRow: (width - 2 * gap) / 3,
        visible: cards.filter((card) => card.right <= right + 1).length,
      };
    });
    expect(layout.visible).toBe(3);
    expect(layout.cardWidth).toBeCloseTo(layout.thirdOfRow, 1);
    await next.click();
    await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await previous.click();
    await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBe(0);
    await row.hover();
    await page.mouse.wheel(2000, 0);
    await expect(next).toBeDisabled();
  }
  await studio.getByText("海报", { exact: true }).click();
  await studio.getByText("午夜蓝", { exact: true }).click();
  await expect(studio.getByRole("radio", { name: "海报", exact: true })).toBeChecked();
  await expect(studio.getByRole("radio", { name: "午夜蓝", exact: true })).toBeChecked();
  const demos = studio.locator(".card-style-picker img");
  await expect(demos).toHaveCount(18);
  await demos.evaluateAll((images) => Promise.all(images.map((img) => (img as HTMLImageElement).decode())));
  await expect(previewButton).toHaveClass(/\bbtn-primary\b/);
  expect(await previewButton.evaluate((button) =>
    Math.abs(button.getBoundingClientRect().right - button.parentElement!.getBoundingClientRect().right) < 1
  )).toBe(true);
  await expect(studio.getByRole("button", { name: "从当前标题和正文生成", exact: true, includeHidden: true })).toHaveCount(0);
  await previewButton.click();
  await expect(studio.getByAltText("标题卡片预览", { exact: true })).toBeVisible();
  await expect(studio.getByAltText("正文卡片 1预览", { exact: true })).toBeVisible();
  const coverCard = await studio.getByRole("figure").first().boundingBox();
  await expectPickerEdges(coverCard!.x, coverCard!.x + coverCard!.width);
  await page.getByRole("button", { name: "上移配图 2", exact: true }).click();
  await page.getByRole("button", { name: "下移配图 1", exact: true }).click();
  await expect(coverThumbnail).toHaveAttribute("aria-pressed", "true");
  await studio.getByText("卡片设置", { exact: true }).click();
  const fullBody = Array.from({ length: 14 }, (_, i) => `保留正文段落 ${i + 1}`).join("\n");
  const firstBody = studio.getByLabel("第 2 页正文", { exact: true });
  const nextBody = studio.getByLabel("第 3 页正文", { exact: true });
  await firstBody.fill(fullBody);
  const bodyThumbnail = studio.getByRole("group", { name: "第 2 页配图", exact: true })
    .getByRole("button", { name: "配图.png", exact: true });
  await expect(bodyThumbnail.locator("img")).toHaveAttribute("src", /^blob:/);
  await bodyThumbnail.click();
  await previewButton.click();
  await expect(studio.getByAltText("正文卡片 2预览", { exact: true })).toBeVisible();
  expect((await firstBody.inputValue()) + (await nextBody.inputValue())).toBe(fullBody);
  await expect(bodyThumbnail).toHaveAttribute("aria-pressed", "true");
  await expect(studio.getByLabel("第 2 页标题", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /^已保存$/ })).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "创作", exact: true }).click();
  await page.getByRole("heading", { name: "清单怎样帮助我安排一天", exact: true }).click();
  await expect(studio.getByRole("radio", { name: "海报", exact: true })).toBeChecked();
  await expect(studio.getByRole("radio", { name: "午夜蓝", exact: true })).toBeChecked();
  for (const row of await studio.locator(".card-style-options").all()) {
    expect(await row.evaluate((el) => {
      const viewport = el.getBoundingClientRect();
      const selected = el.querySelector("label:has(input:checked)")!.getBoundingClientRect();
      return selected.left >= viewport.left - 1 && selected.right <= viewport.right + 1;
    })).toBe(true);
  }
  await expect(page.getByLabel("第 1 页标题", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "生成预览", exact: true }).click();
  await expect(page.getByAltText("标题卡片预览", { exact: true })).toBeVisible();
  const coverPixel = await page.getByAltText("标题卡片预览", { exact: true }).evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return {
      leftImage: Array.from(ctx.getImageData(0, 0, 1, 1).data),
      rightImage: Array.from(ctx.getImageData(img.naturalWidth - 1, 0, 1, 1).data),
      banner: Array.from(ctx.getImageData(32, 400, 1, 1).data),
      background: Array.from(ctx.getImageData(32, 1300, 1, 1).data),
    };
  });
  expect(coverPixel).toEqual({
    leftImage: [215, 77, 82, 255],
    rightImage: [215, 77, 82, 255],
    banner: [165, 202, 255, 255],
    background: [24, 36, 60, 255],
  });
  const bodyPreview = page.getByAltText("正文卡片 1预览", { exact: true });
  await expect(bodyPreview).toBeVisible();
  expect(await bodyPreview.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    ctx.drawImage(img, img.naturalWidth - 1, 0, 1, 1, 1, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 2, 1).data);
  })).toEqual([73, 116, 91, 255, 73, 116, 91, 255]);
  await expect(page.getByAltText("正文卡片 2预览", { exact: true })).toBeVisible();
  await page
    .getByAltText("标题卡片预览", { exact: true })
    .screenshot({ path: "/tmp/xhs-workbench-cover.png" });
  await page
    .getByAltText("正文卡片 1预览", { exact: true })
    .screenshot({ path: "/tmp/xhs-workbench-body.png" });
  await page.screenshot({
    path: "/tmp/xhs-workbench-editor-390.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "准备发布 →", exact: true }).click();
  const exportZip = page.getByRole("button", { name: "导出完整发布包 ZIP", exact: true });
  await expect(exportZip).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "我已逐条核对本篇素材引用" })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await exportZip.click();
  const zipped = await download;
  await zipped.saveAs("/tmp/xhs-workbench-publication.zip");
  const files = unzipSync(readFileSync("/tmp/xhs-workbench-publication.zip"));
  expect(strFromU8(files["title.txt"])).toBe("清单怎样帮助我安排一天");
  expect(strFromU8(files["sources.md"])).toContain("我的清单实践");
  expect(Array.from(files["01.png"].slice(0, 8))).toEqual([
    137, 80, 78, 71, 13, 10, 26, 10,
  ]);
  expect(files["02.png"].byteLength).toBeGreaterThan(1000);
  expect(files["03.png"].byteLength).toBeGreaterThan(1000);
  const publishedAt = await page.evaluate(() => {
    const d = new Date(Date.now() - 25 * 3600000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  });
  await page.getByLabel("实际发布时间", { exact: true }).fill(publishedAt);
  await page
    .getByLabel("已发布链接", { exact: true })
    .fill("https://xhslink.com/a/workbench");
  await page.getByRole("button", { name: "记录发布", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "查看发布快照", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "查看发布快照", exact: true }).click();
  await expect(page.getByText("发布时素材依据", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "数据复盘", exact: true }).click();
  await page.getByLabel("阅读", { exact: true }).fill("100");
  const observed = await page.evaluate(() => {
    const d = new Date(Date.now() - 3600000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  });
  await page
    .getByLabel("数据观察时间（留空为现在）", { exact: true })
    .fill(observed);
  await page.getByRole("button", { name: "保存本次数据", exact: true }).click();
  await expect(page.getByLabel("阅读", { exact: true })).toHaveValue("100");
  await page.getByText("从 CSV 导入指标", { exact: true }).click();
  const observedIso = await page.evaluate(
    (value) =>
      new Date(new Date(value).getTime() + 24 * 3600000 + 120000).toISOString(),
    publishedAt,
  );
  await page
    .getByLabel("CSV 内容", { exact: true })
    .fill(
      "xhs_post_url,collected_at,view_count,like_count,comment_count,share_count,collect_count\nhttps://xhslink.com/a/workbench," +
        observedIso +
        ",120,6,2,1,3",
    );
  await page
    .getByRole("button", { name: "预览并校验 CSV", exact: true })
    .click();
  await expect(
    page.getByText("通过 1 行 · 错误 0 行 · 重复 0 行", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "确认导入 CSV", exact: true }).click();
  await expect(
    page.getByText("已导入 1 条，跳过 0 条重复记录", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "生成复盘建议", exact: true }).click();
  await expect(page.getByText("清单的进阶实践", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: "/tmp/xhs-workbench-review-wide.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.getByRole("link", { name: "转为新选题", exact: true }).click();
  await expect(page.locator("#draft-title")).toHaveValue("清单的进阶实践");
  await expect(page.getByLabel("创作状态", { exact: true })).toHaveValue(
    "idea",
  );
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /^已保存$/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "全部草稿", exact: true }).click();
  const published = page
    .locator("article")
    .filter({ hasText: "清单怎样帮助我安排一天" });
  await published.getByRole("button", { name: "删除", exact: true }).click();
  await published
    .getByRole("button", { name: "确认删除", exact: true })
    .click();
  await expect(page.locator("article")).toHaveCount(1);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "发布", exact: true })
    .click();
  await page.getByRole("button", { name: "查看发布快照", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "清单怎样帮助我安排一天", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "预览历史图文", exact: true }).click();
  const snapshotCover = page.getByAltText("发布时图文 1", { exact: true });
  await expect(snapshotCover).toBeVisible();
  expect(await snapshotCover.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  })).toEqual([215, 77, 82, 255]);
  expect(errors).toEqual([]);
});

test("local and R2 images keep their previews, ZIP order and publication originals", async ({
  context,
}) => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPwLIkGAAIiARmeb/beAAAAAElFTkSuQmCC",
    "base64",
  );
  const r2Png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO47hsEAAN1AXeNfMKaAAAAAElFTkSuQmCC",
    "base64",
  );
  await context.route("https://images.test/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: r2Png,
    }),
  );
  let uploaded = false;
  await context.route("http://localhost:8000/api/images**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "OPTIONS") return route.fallback();
    const auth = (await route.request().allHeaders()).authorization;
    expect(auth).toBe("Bearer test-key");
    const isLocal = path === "/api/images/first/content";
    if (path === "/api/images/local") {
      expect(route.request().postDataBuffer()).toEqual(png);
      uploaded = true;
    }
    const ids = uploaded ? ["first", "second"] : ["second"];
    const data = path.endsWith("upload-url") || path.endsWith("first/download-url")
      ? { storage_backend: "local" }
      : path.endsWith("second/download-url")
        ? { download_url: "https://images.test/second" }
        : { items: ids.map((id) => ({
          id, user_id: "test-user", original_filename: id + ".png",
          mime_type: "image/png", created_at: new Date().toISOString(),
        })), total: ids.length, page: 1 };
    return route.fulfill({
      contentType: isLocal ? "image/png" : "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: isLocal ? png : JSON.stringify(data),
    });
  });
  const page = await openSidePanel(context, await getExtensionId(context));
  await page.getByRole("navigation").getByRole("link", { name: "素材库", exact: true }).click();
  await page.getByRole("link", { name: "图片素材", exact: true }).click();
  await page.getByLabel("选择上传图片", { exact: true }).setInputFiles({ name: "first.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("图片上传成功", { exact: true })).toBeVisible();
  await expect(page.getByAltText("first.png", { exact: true })).toHaveAttribute("src", /^blob:/);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "创作", exact: true })
    .click();
  await page.getByRole("link", { name: "新建", exact: true }).click();
  await page.getByLabel("创作状态", { exact: true }).selectOption("idea");
  await page.locator("#draft-title").fill("保留两张原图");
  await page.locator("#draft-content").fill("发布时的图片应当按顺序保留。");
  await page.getByRole("button", { name: "选择配图", exact: true }).click();
  await page
    .getByRole("button", { name: "选择图片 second.png", exact: true })
    .click();
  await page
    .getByRole("button", { name: "选择图片 first.png", exact: true })
    .click();
  const selectedImages = page.getByRole("group", { name: "已选配图", exact: true });
  await expect(selectedImages.getByAltText("first.png")).toHaveAttribute("src", /^blob:/);
  await expect(selectedImages.getByAltText("second.png")).toHaveAttribute("src", "https://images.test/second");
  const coverImages = page.getByRole("group", { name: "封面配图", exact: true });
  await expect(coverImages.getByRole("button", { name: "second.png", exact: true }).locator("img"))
    .toHaveAttribute("src", "https://images.test/second");
  await page.getByRole("button", { name: "保存草稿", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /^已保存$/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "准备发布 →", exact: true }).click();
  await expect(page.getByAltText("配图 2", { exact: true })).toHaveAttribute("src", /^blob:/);
  const exporting = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出完整发布包 ZIP", exact: true }).click();
  const archive = unzipSync(readFileSync((await (await exporting).path())!));
  expect(Buffer.from(archive["01.png"])).toEqual(r2Png);
  expect(Buffer.from(archive["02.png"])).toEqual(png);
  await page
    .getByLabel("已发布链接", { exact: true })
    .fill("https://xhslink.com/a/originals");
  await page.getByRole("button", { name: "记录发布", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "查看发布快照", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "创作", exact: true })
    .click();
  const published = page.locator("article").filter({ hasText: "保留两张原图" });
  await published.getByRole("button", { name: "删除", exact: true }).click();
  await published
    .getByRole("button", { name: "确认删除", exact: true })
    .click();
  await expect(page.locator("article")).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "发布", exact: true })
    .click();
  await page.getByRole("button", { name: "查看发布快照", exact: true }).click();
  const signatures: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/download-url"))
      signatures.push(new URL(request.url()).pathname);
  });
  await page.getByRole("button", { name: "查看发布原图", exact: true }).click();
  await expect(page.getByAltText("发布原图 2", { exact: true })).toBeVisible();
  expect(signatures).toEqual([
    "/api/images/second/download-url",
    "/api/images/first/download-url",
  ]);
  expect(
    await page
      .getByAltText("发布原图 1", { exact: true })
      .evaluate(
        (image: HTMLImageElement) => image.complete && image.naturalWidth === 1,
      ),
  ).toBe(true);
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "下载原图 2", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("original-02.png");
  expect(readFileSync((await download.path())!)).toEqual(png);
});
