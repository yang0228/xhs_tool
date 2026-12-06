import { zipSync, strToU8 } from "fflate";
import { assertIdentity, type ApiIdentity } from "./api";
import { getImageDownload, getLocalImage } from "./images";

export const CARD_TEMPLATES = {
  checklist: "清单",
  steps: "步骤",
  editorial: "杂志",
  minimal: "极简",
  quote: "摘录",
  notebook: "手账",
  brief: "简报",
  poster: "海报",
};
export const CARD_PALETTES = {
  rose: "暖玫瑰",
  ink: "墨蓝",
  sage: "鼠尾草",
  sand: "米杏",
  lilac: "雾紫",
  ocean: "海盐蓝",
  peach: "蜜桃橙",
  mint: "薄荷青",
  lemon: "柠檬黄",
  night: "午夜蓝",
};
export type CardTemplate = keyof typeof CARD_TEMPLATES;
export type CardPalette = keyof typeof CARD_PALETTES;
export type CardImagePosition = "top" | "bottom";
type CardRenderOptions = {
  imagePosition?: CardImagePosition;
  showTemplateHeading?: boolean;
};
export type CardPage = { title: string; body: string; image_id?: string };
export type CardDesign = {
  template: CardTemplate;
  palette: CardPalette;
  pages: CardPage[];
  source_signature: string;
};
export type PublicationDocument = {
  title: string;
  content: string;
  image_ids: string[];
  context?: {
    references?: Array<{ title: string; url?: string | null; content: string }>;
    cards?: CardDesign;
  };
};
export type PublicationImage = { name: string; blob: Blob };

const MAX_BYTES = 100 * 1024 * 1024;
export const MAX_CARD_PAGES = 100;
const PAGE_LIMIT_ERROR = "图文卡片最多 100 页，请将正文拆成多篇，原文完整保留。";
const FONT = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
const BODY_FONT = `42px ${FONT}`;
const BODY_WIDTH = 800;
const BODY_LINES = 14;
const BODY_LINE_HEIGHT = 60;
const BODY_LAST_LINE_HEIGHT = 52;
const TOP_IMAGE_HEIGHT = 370;
const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
const colors: Record<CardPalette, { background: string; ink: string; accent: string; soft: string }> = {
  rose: {
    background: "#fff7f2",
    ink: "#422932",
    accent: "#b73c58",
    soft: "#f5dfdc",
  },
  ink: {
    background: "#f4f4ef",
    ink: "#222c3b",
    accent: "#36577e",
    soft: "#dce4eb",
  },
  sage: {
    background: "#f4f7ef",
    ink: "#293c31",
    accent: "#49745b",
    soft: "#dce8d7",
  },
  sand: {
    background: "#fbf1de",
    ink: "#473420",
    accent: "#885722",
    soft: "#eddebf",
  },
  lilac: {
    background: "#f6f1fa",
    ink: "#392944",
    accent: "#71518a",
    soft: "#e8dbf0",
  },
  ocean: {
    background: "#eef7ff",
    ink: "#163151",
    accent: "#235e9a",
    soft: "#cde6fa",
  },
  peach: {
    background: "#fff0e5",
    ink: "#472817",
    accent: "#9a441b",
    soft: "#ffd9c3",
  },
  mint: {
    background: "#e9faf6",
    ink: "#153b36",
    accent: "#17665d",
    soft: "#c3eee2",
  },
  lemon: {
    background: "#fcf7d7",
    ink: "#393215",
    accent: "#755315",
    soft: "#f7e797",
  },
  night: {
    background: "#18243c",
    ink: "#edf4ff",
    accent: "#a5caff",
    soft: "#2b4167",
  },
};
const cardHeadings: Record<CardTemplate, string> = {
  checklist: "把要点写清楚  /  CHECKLIST",
  steps: "一步一步来  /  STEPS",
  editorial: "生活片段  /  JOURNAL",
  minimal: "笔记  /  NOTES",
  quote: "摘录  /  EXCERPT",
  notebook: "手账  /  NOTEBOOK",
  brief: "简报  /  BRIEF",
  poster: "图文海报  /  POSTER",
};
const imageExtensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function canvasContext(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器无法创建画布，请使用支持 Canvas 的浏览器。");
  return [canvas, ctx];
}

// Each line retains its original characters, including paragraph newlines, so
// rejoining a paginated body never loses punctuation, spaces or emoji clusters.
function wrap(
  text: string,
  measure: (text: string) => number,
  width: number,
): string[] {
  if (!text) return [];
  const lines: string[] = [];
  let line = "";
  for (const { segment } of segmenter.segment(text)) {
    if (segment === "\n") {
      lines.push(line + "\n");
      line = "";
    } else {
      if (measure(segment) > width)
        throw new Error("单个字符过宽，当前卡片无法容纳。");
      if (line && measure(line + segment) > width) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function cardSourceSignature(
  title: string,
  content: string,
): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([title, content])),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function appendBodyPages(pages: CardPage[], lines: string[], start = 0): void {
  for (let i = start; i < lines.length; i += BODY_LINES) {
    if (pages.length >= MAX_CARD_PAGES) throw new Error(PAGE_LIMIT_ERROR);
    pages.push({ title: "", body: lines.slice(i, i + BODY_LINES).join("") });
  }
}

export function paginateCards(
  title: string,
  content: string,
  measure?: (text: string) => number,
): CardPage[] {
  if (!title.trim()) throw new Error("请先填写标题。");
  if (!content.trim()) throw new Error("请先填写正文。");
  if (!measure) {
    const [, ctx] = canvasContext();
    ctx.font = BODY_FONT;
    measure = (text) => ctx.measureText(text).width;
  }
  const pages: CardPage[] = [{ title, body: "" }];
  const sections = content
    .replace(/\r\n?/g, "\n")
    .split(/\n?<!--\s*pagebreak\s*-->\n?|\f/);
  for (const section of sections) {
    appendBodyPages(pages, wrap(section, measure, BODY_WIDTH));
  }
  return pages;
}

async function readyFonts(): Promise<void> {
  if (!document.fonts)
    throw new Error("无法等待字体加载，请更新浏览器后重试。");
  try {
    await document.fonts.ready;
    await Promise.all([
      document.fonts.load(BODY_FONT),
      document.fonts.load(`700 84px ${FONT}`),
      document.fonts.load(`700 58px ${FONT}`),
    ]);
  } catch {
    throw new Error("字体加载失败，请重试后再导出。");
  }
}

function checkSize(size: number): void {
  if (size > MAX_BYTES)
    throw new Error("发布包文件总大小超过 100 MB，请减少图片或卡片。");
}

export async function downloadImage(
  id: string,
  identity?: ApiIdentity,
  remaining = MAX_BYTES,
): Promise<Blob> {
  // A failed signed URL is never persisted. Ask the authorized API for a new URL
  // on each export, and refresh once if the object store says it has expired.
  for (let attempt = 0; attempt < 2; attempt++) {
    const signed = await getImageDownload(id, undefined, identity);
    if (signed.storage_backend === "local") {
      const blob = await getLocalImage(id, undefined, identity);
      if (!imageExtensions[blob.type] || !blob.size)
        throw new Error("本地图片为空或格式不受支持。");
      checkSize(MAX_BYTES - remaining + blob.size);
      return blob;
    }
    if (!/^https?:\/\//i.test(signed.download_url))
      throw new Error("图片下载地址无效。");
    let response: Response;
    try {
      response = await fetch(signed.download_url, {
        mode: "cors",
        credentials: "omit",
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error("图片下载失败，请检查网络和图片跨域授权后重试。");
    }
    if (!response.ok) {
      if (attempt === 0 && (response.status === 401 || response.status === 403))
        continue;
      throw new Error(`图片下载失败 (${response.status})，未生成发布包。`);
    }
    const mime =
      response.headers
        .get("Content-Type")
        ?.split(";")[0]
        .trim()
        .toLowerCase() || "";
    if (!imageExtensions[mime])
      throw new Error("图片下载类型不受支持，仅支持 PNG、JPEG、WebP、GIF。");
    const declaredSize = Number(response.headers.get("Content-Length"));
    checkSize(
      MAX_BYTES -
        remaining +
        (Number.isFinite(declaredSize) ? declaredSize : 0),
    );
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    if (!response.body) throw new Error("图片下载失败，响应为空。");
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        checkSize(MAX_BYTES - remaining + size);
        chunks.push(new Uint8Array(value));
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
    if (!size) throw new Error("图片下载失败，文件为空。");
    if (identity) await assertIdentity(identity);
    return new Blob(chunks, { type: mime });
  }
  throw new Error("图片下载失败，请重试。");
}

async function decodeImage(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}> {
  try {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = url;
      await img.decode();
      return {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        close: () => {},
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    throw new Error("图片解码失败，请更换配图后重试。");
  }
}

function paintText(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
): void {
  lines.forEach((line, i) =>
    ctx.fillText(line.replace(/\n$/, ""), x, y + i * lineHeight),
  );
}

function measureCardText(ctx: CanvasRenderingContext2D, page: CardPage, cover: boolean) {
  const lineHeight = cover ? 112 : 80;
  const titleY = cover ? 260 : 190;
  ctx.font = `700 ${cover ? 84 : 58}px ${FONT}`;
  const titleLines = wrap(
    page.title.replace(/\r\n?/g, "\n"),
    (text) => ctx.measureText(text).width,
    888,
  );
  const bodyY = titleY + titleLines.length * lineHeight + 48;
  const bodyBottom = 1260 - (page.image_id ? TOP_IMAGE_HEIGHT : 0);
  const bodyCapacity = 1 + Math.floor((bodyBottom - bodyY - BODY_LAST_LINE_HEIGHT) / BODY_LINE_HEIGHT);
  ctx.font = BODY_FONT;
  const bodyLines = wrap(
    page.body.replace(/\r\n?/g, "\n"),
    (text) => ctx.measureText(text).width,
    BODY_WIDTH,
  );
  return { lineHeight, titleY, titleLines, bodyY, bodyCapacity, bodyLines };
}

function fitBodyImagePages(pages: CardPage[]): CardPage[] | undefined {
  const fitted: CardPage[] = [];
  let ctx: CanvasRenderingContext2D | undefined;
  for (const [index, page] of pages.entries()) {
    if (fitted.length >= MAX_CARD_PAGES) throw new Error(PAGE_LIMIT_ERROR);
    if (index > 0 && page.image_id) {
      ctx ??= canvasContext()[1];
      const { titleLines, bodyLines, bodyCapacity } = measureCardText(ctx, page, false);
      if (titleLines.length <= 2 && bodyLines.length > bodyCapacity) {
        fitted.push({ ...page, body: bodyLines.slice(0, bodyCapacity).join("") });
        appendBodyPages(fitted, bodyLines, bodyCapacity);
        continue;
      }
    }
    fitted.push(page);
  }
  return fitted.length > pages.length ? fitted : undefined;
}

export async function renderCardDesign(
  design: CardDesign,
  identity?: ApiIdentity,
  { imagePosition = "top", showTemplateHeading = false }: CardRenderOptions = {},
) {
  const frozen = structuredClone(design);
  if (
    !frozen.pages?.length ||
    !Object.hasOwn(colors, frozen.palette) ||
    !Object.hasOwn(CARD_TEMPLATES, frozen.template)
  )
    throw new Error("卡片参数无效，请重新生成。");
  await readyFonts();
  const repaginatedPages = fitBodyImagePages(frozen.pages);
  const pages = repaginatedPages ?? frozen.pages;
  const blobs: Blob[] = [];
  const images = new Map<string, Blob>();
  let total = 0;
  for (const [index, page] of pages.entries()) {
    const [canvas, ctx] = canvasContext();
    const palette = colors[frozen.palette];
    const { template } = frozen;
    const cover = index === 0;
    const topImage = page.image_id && imagePosition === "top";
    const { lineHeight, titleY, titleLines, bodyY, bodyCapacity, bodyLines } = measureCardText(ctx, page, cover);
    if (titleLines.length > (cover ? (page.image_id ? 4 : 7) : 2))
      throw new Error(`第 ${index + 1} 页标题溢出，请缩短或拆分标题。`);
    if (bodyLines.length && bodyLines.length > bodyCapacity)
      throw new Error(`第 ${index + 1} 页正文溢出，请拆页或减少文字。`);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = "top";
    if (topImage) {
      ctx.save();
      ctx.translate(0, TOP_IMAGE_HEIGHT);
    }
    let headingX = 96;
    let titleX = 96;
    let titleColor = palette.ink;
    ctx.fillStyle = palette.accent;
    switch (template) {
      case "minimal":
        headingX = titleX = 540;
        ctx.textAlign = "center";
        ctx.fillRect(512, cover ? 180 : 150, 56, 4);
        break;
      case "quote":
        ctx.font = "112px Georgia, serif";
        ctx.fillText("“", 88, 66);
        headingX = 176;
        break;
      case "notebook":
        ctx.fillStyle = palette.soft;
        ctx.fillRect(0, 0, 68, canvas.height - (topImage ? TOP_IMAGE_HEIGHT : 0));
        ctx.fillStyle = palette.background;
        for (const y of [98, 142, 186]) ctx.fillRect(26, y, 16, 16);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(96, 150, 888, 3);
        break;
      case "brief":
        ctx.fillStyle = palette.soft;
        ctx.fillRect(96, 76, 888, 72);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(96, 76, 8, 72);
        headingX = 124;
        ctx.fillStyle = palette.ink;
        break;
      case "poster":
        ctx.fillRect(0, 0, 1080, titleY + (titleLines.length - 1) * lineHeight + (cover ? 106 : 76));
        titleColor = palette.background;
        ctx.fillStyle = titleColor;
        ctx.fillRect(96, 148, 80, 6);
        break;
      default:
        ctx.fillRect(96, cover ? 180 : 150, cover ? 120 : 888, 5);
    }
    if (showTemplateHeading) {
      ctx.font = `700 24px ${FONT}`;
      ctx.fillText(
        cover && (template === "checklist" || template === "steps")
          ? "创作手记  /  NOTES"
          : cardHeadings[template],
        headingX,
        98,
      );
    }
    ctx.fillStyle = titleColor;
    ctx.font = `700 ${cover ? 84 : 58}px ${FONT}`;
    paintText(ctx, titleLines, titleX, titleY, lineHeight);
    ctx.textAlign = "left";
    ctx.font = BODY_FONT;
    if (!cover && (template === "checklist" || template === "steps")) {
      let paragraphStart = true;
      let number = 0;
      bodyLines.forEach((line, i) => {
        const y = bodyY + i * BODY_LINE_HEIGHT;
        if (line.trim() && paragraphStart) {
          ctx.fillStyle = palette.accent;
          if (template === "checklist") {
            ctx.lineWidth = 3;
            ctx.strokeStyle = palette.accent;
            ctx.strokeRect(96, y + 10, 24, 24);
          } else {
            ctx.fillStyle = palette.soft;
            ctx.fillRect(88, y + 2, 64, 48);
            ctx.fillStyle = palette.accent;
            ctx.font = `700 26px ${FONT}`;
            ctx.fillText(String(++number).padStart(2, "0"), 101, y + 12);
            ctx.font = BODY_FONT;
          }
        }
        ctx.fillStyle = palette.ink;
        ctx.fillText(line.replace(/\n$/, ""), 176, y);
        paragraphStart = line.endsWith("\n");
      });
    } else {
      let bodyX = 96;
      if (bodyLines.length && (template === "editorial" || template === "quote")) {
        ctx.fillStyle = template === "quote" ? palette.soft : palette.accent;
        ctx.fillRect(96, bodyY, template === "quote" ? 12 : 4, bodyLines.length * BODY_LINE_HEIGHT - 12);
        bodyX = 120;
      }
      if (template === "notebook") {
        ctx.fillStyle = palette.soft;
        bodyLines.forEach((_, i) => ctx.fillRect(96, bodyY + i * BODY_LINE_HEIGHT + BODY_LAST_LINE_HEIGHT, 888, 2));
      }
      ctx.fillStyle = palette.ink;
      paintText(ctx, bodyLines, bodyX, bodyY, BODY_LINE_HEIGHT);
    }
    if (topImage) ctx.restore();
    if (page.image_id) {
      if (!images.has(page.image_id))
        images.set(page.image_id, await downloadImage(page.image_id, identity));
      const img = await decodeImage(images.get(page.image_id)!);
      try {
        if (!img.width || !img.height) throw new Error("图片尺寸无效。");
        if (topImage) {
          const scale = Math.max(canvas.width / img.width, TOP_IMAGE_HEIGHT / img.height);
          const cropWidth = canvas.width / scale;
          const cropHeight = TOP_IMAGE_HEIGHT / scale;
          ctx.drawImage(
            img.source,
            (img.width - cropWidth) / 2,
            (img.height - cropHeight) / 2,
            cropWidth,
            cropHeight,
            0,
            0,
            canvas.width,
            TOP_IMAGE_HEIGHT,
          );
        } else {
          const scale = Math.min(888 / img.width, 350 / img.height);
          ctx.drawImage(
            img.source,
            96 + (888 - img.width * scale) / 2,
            940 + (350 - img.height * scale) / 2,
            img.width * scale,
            img.height * scale,
          );
        }
      } finally {
        img.close();
      }
    }
    ctx.fillStyle = palette.accent;
    ctx.font = `24px ${FONT}`;
    ctx.fillText(
      `${String(index + 1).padStart(2, "0")}  /  ${String(pages.length).padStart(2, "0")}`,
      96,
      1340,
    );
    let blob: Blob | null;
    try {
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
    } catch {
      throw new Error(`第 ${index + 1} 页 PNG 导出失败，请检查配图跨域授权。`);
    }
    if (!blob) throw new Error(`第 ${index + 1} 页 PNG 导出失败。`);
    total += blob.size;
    checkSize(total);
    blobs.push(blob);
  }
  return { blobs, repaginatedPages };
}

export async function renderCards(
  design: CardDesign,
  identity?: ApiIdentity,
  options?: CardRenderOptions,
): Promise<Blob[]> {
  return (await renderCardDesign(design, identity, options)).blobs;
}

export async function* publicationImages(
  doc: PublicationDocument,
  identity?: ApiIdentity,
  { cardsOnly = false, bytesUsed = 0 } = {},
): AsyncGenerator<PublicationImage> {
  const frozen = structuredClone(doc);
  let number = 0;
  const embedded = new Set<string>();
  if (frozen.context?.cards) {
    for (const page of frozen.context.cards.pages)
      if (page.image_id) embedded.add(page.image_id);
    for (const blob of await renderCards(frozen.context.cards, identity)) {
      bytesUsed += blob.size;
      checkSize(bytesUsed);
      yield { name: `${String(++number).padStart(2, "0")}.png`, blob };
    }
    if (cardsOnly) return;
  }
  for (const id of new Set(frozen.image_ids)) {
    if (embedded.has(id)) continue;
    const blob = await downloadImage(id, identity, MAX_BYTES - bytesUsed);
    bytesUsed += blob.size;
    checkSize(bytesUsed);
    yield { name: `${String(++number).padStart(2, "0")}.${imageExtensions[blob.type]}`, blob };
  }
}

export async function buildPublicationZip(
  doc: PublicationDocument,
  identity?: ApiIdentity,
): Promise<Blob> {
  const frozen = structuredClone(doc);
  if (!frozen.title.trim() || !frozen.content.trim())
    throw new Error("标题和正文不能为空。");
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const add = (name: string, bytes: Uint8Array) => {
    total += bytes.byteLength;
    checkSize(total);
    files[name] = bytes;
  };
  add("title.txt", strToU8(frozen.title));
  add("content.txt", strToU8(frozen.content));
  add(
    "sources.md",
    strToU8(
      frozen.context?.references?.length
        ? frozen.context.references
            .map(
              (r, i) =>
                `## ${i + 1}. ${r.title}\n\n${r.url || "未记录来源链接"}\n\n${r.content}`,
            )
            .join("\n\n---\n\n")
        : "未附引用来源。\n",
    ),
  );
  for await (const { name, blob } of publicationImages(frozen, identity, { bytesUsed: total }))
    add(name, new Uint8Array(await blob.arrayBuffer()));
  const bytes = zipSync(files, { level: 0 }); // PNGs and originals are already compressed.
  checkSize(bytes.byteLength);
  return new Blob([new Uint8Array(bytes)], { type: "application/zip" });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.replace(/[\\/\u0000-\u001f<>:"|?*]/g, "_");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
