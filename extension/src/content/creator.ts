import {
  CREATOR_IMAGE_BYTES,
  CREATOR_IMAGE_LIMIT,
  CREATOR_ORIGIN,
  CREATOR_PATH,
  type CreatorMessage,
  type CreatorReply,
} from "../shared/creator";
import { CREATOR_SUCCESS_PATH, XHS_NOTE_ID } from "../shared/creatorPublication";

type Job = {
  id: string; total: number; uploaded: number; pending?: number;
  filled?: { title: string; content: string; imageSources: string[] };
};

let job: Job | undefined;
let running = false;

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0
    && getComputedStyle(element).visibility !== "hidden";
}

function assertEditor() {
  if (location.origin !== CREATOR_ORIGIN || location.pathname.replace(/\/$/, "") !== CREATOR_PATH)
    throw new Error("请在创作中心登录并打开新建图文页。");
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"], .d-modal, .d-dialog');
  if ([...dialogs].some((dialog) => visible(dialog) && /登录|扫码|验证|继续编辑|恢复草稿/.test(dialog.textContent ?? "")))
    throw new Error("创作中心需要你处理登录、验证或草稿提示，完成后再继续。");
}

function firstVisible<T extends HTMLElement>(selector: string): T | undefined {
  return [...document.querySelectorAll<T>(selector)].find(visible);
}

function titleInput() {
  return firstVisible<HTMLInputElement>('.title-container input:not([type="file"]), div.d-input input[placeholder*="标题"], input[placeholder*="填写标题"]');
}

function bodyEditor() {
  return firstVisible<HTMLElement>('.edit-container [contenteditable="true"], div.tiptap[contenteditable="true"], div.ql-editor[contenteditable="true"], .edit-container textarea');
}

function bodyText(editor?: HTMLElement) {
  return editor instanceof HTMLTextAreaElement ? editor.value : editor?.innerText ?? "";
}

function imageInput() {
  return [...document.querySelectorAll<HTMLInputElement>('input[type="file"]')].find((input) =>
    !input.disabled && (/image\/|\.(?:jpg|jpeg|png|webp|gif|heic)\b/i.test(input.accept) ||
      (!input.accept && input.classList.contains("upload-input"))),
  );
}

function previews() {
  return [...document.querySelectorAll<HTMLElement>(".img-preview-area .pr")].filter(visible);
}

function failed(item: HTMLElement) {
  return /上传失败|重新上传/.test(item.textContent ?? "") ||
    !!item.querySelector('.upload-error, [data-status="error"]');
}

function uploadReady(item: HTMLElement) {
  if (item.matches('[aria-busy="true"]') ||
      item.querySelector('.uploading, .upload-progress, [aria-busy="true"], [role="progressbar"]'))
    return false;
  if (failed(item)) return false;
  return !!previewSource(item);
}

function previewSource(item: HTMLElement) {
  const image = item.querySelector("img");
  if (image?.complete && image.naturalWidth) return image.currentSrc || image.src;
  return [...item.querySelectorAll<HTMLElement>("[style*='background-image']"), item]
    .map((element) => getComputedStyle(element).backgroundImage)
    .find((source) => source !== "none");
}

async function waitFor<T>(check: () => T | undefined, error: string, timeout = 12_000): Promise<T> {
  const deadline = Date.now() + timeout;
  do {
    assertEditor();
    const found = check();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 150));
  } while (Date.now() < deadline);
  throw new Error(error);
}

function assertNoText() {
  if (titleInput()?.value.trim() || bodyText(bodyEditor()).trim())
    throw new Error("创作中心已有内容，请打开空白图文页，以免覆盖。");
}

async function finishPending(current: Job) {
  if (current.pending === undefined) return;
  const next = current.pending;
  await waitFor(() => {
    const items = previews();
    const item = items[next];
    if (items.length > next + 1)
      throw new Error("创作中心图片数量已变化，请在页面检查。");
    if (item && failed(item))
      throw new Error(`第 ${next + 1} 张图片上传失败，请在创作中心重试该图片。`);
    if (item && items.every(uploadReady)) return true;
  }, `第 ${next + 1} 张图片还未确认上传完成，请检查创作中心后继续。`, 45_000);
  current.uploaded = next + 1;
  current.pending = undefined;
}

async function prepare(message: Extract<CreatorMessage, { action: "prepare" }>) {
  if (job?.id === message.jobId) {
    await finishPending(job);
    if (previews().length !== job.uploaded)
      throw new Error("创作中心图片已变化，请在页面检查。");
    return job.uploaded;
  }
  if (!Number.isInteger(message.total) || message.total < 1 || message.total > CREATOR_IMAGE_LIMIT)
    throw new Error("创作中心图文需选择 1 至 18 张图片。");
  let switched = false;
  await waitFor(() => {
    assertNoText();
    if (previews().length) throw new Error("创作中心已有内容，请打开空白图文页，以免覆盖。");
    const input = imageInput();
    if (input) return input;
    if (!switched) {
      const tab = [...document.querySelectorAll<HTMLElement>('.creator-tab, [role="tab"]')]
        .find((item) => item.textContent?.trim() === "上传图文" && visible(item));
      if (tab) {
        switched = true;
        tab.click();
      }
    }
  }, "没有找到图文上传入口，请在创作中心打开空白的「上传图文」页。");
  job = { id: message.jobId, total: message.total, uploaded: 0 };
  return 0;
}

async function upload(current: Job, message: Extract<CreatorMessage, { action: "upload" }>) {
  await finishPending(current);
  if (message.index !== current.uploaded || message.index >= current.total || previews().length !== current.uploaded)
    throw new Error("创作中心图片顺序已变化，请在页面检查。");
  assertNoText();
  const input = await waitFor(imageInput, "未找到当前页的图片上传入口。");
  assertNoText();
  if (previews().length !== current.uploaded) throw new Error("创作中心图片已变化，请在页面检查。");
  const bytes = Uint8Array.from(atob(message.data), (character) => character.charCodeAt(0));
  if (!bytes.length || bytes.length > CREATOR_IMAGE_BYTES)
    throw new Error(`第 ${message.index + 1} 张图片为空或超过 20 MB。`);
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], message.name, { type: message.mime }));
  current.pending = message.index;
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await finishPending(current);
  return current.uploaded;
}

function writeInput(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function matchesBody(editor: HTMLElement, content: string) {
  return bodyText(editor).replaceAll("\r\n", "\n").trim() === content.replaceAll("\r\n", "\n").trim();
}

function writeBody(editor: HTMLElement, content: string) {
  if (editor instanceof HTMLTextAreaElement) {
    writeInput(editor, content);
    return;
  }
  const fragment = document.createElement("span");
  content.split(/\r\n?|\n/).forEach((line, index) => {
    if (index) fragment.append(document.createElement("br"));
    fragment.append(document.createTextNode(line));
  });
  editor.focus();
  document.execCommand("insertHTML", false, fragment.innerHTML);
}

async function fill(current: Job, title: string, content: string) {
  if (current.uploaded !== current.total || previews().length !== current.total || !previews().every(uploadReady))
    throw new Error("图片上传尚未确认完成，请检查创作中心。");
  const titleField = await waitFor(titleInput, "未找到创作中心的标题输入框。");
  const editor = await waitFor(bodyEditor, "未找到创作中心的正文输入框。");
  if ((titleField.value.trim() && titleField.value !== title) || (bodyText(editor).trim() && !matchesBody(editor, content)))
    throw new Error("创作中心已有内容，请在页面检查后手动补齐。");
  if (titleField.maxLength >= 0 && title.length > titleField.maxLength)
    throw new Error("标题超过创作中心当前的长度限制，请在页面调整。");
  if (!titleField.value) writeInput(titleField, title);
  if (!bodyText(editor).trim()) writeBody(editor, content);
  await waitFor(() => {
    const latestTitle = titleInput();
    const latestBody = bodyEditor();
    const platformError = firstVisible<HTMLElement>(".edit-container .length-error");
    if (platformError) throw new Error("创作中心提示正文超出长度限制，请在页面调整。");
    if (latestTitle?.value === title && latestBody && matchesBody(latestBody, content)
      && previews().length === current.total && previews().every(uploadReady)) return true;
  }, "未能核对创作中心的标题、正文或图片，请在页面检查并补齐。", 3_000);
  return current.uploaded;
}

async function handle(message: CreatorMessage): Promise<number> {
  assertEditor();
  if (message.action === "prepare") return prepare(message);
  if (!job || job.id !== message.jobId) throw new Error("创作中心页面已刷新，请重新打开空白图文页。");
  if (message.action === "upload") return upload(job, message);
  const uploaded = await fill(job, message.title, message.content);
  const imageSources = previews().map(previewSource);
  if (imageSources.length === job.total && imageSources.every((source): source is string => !!source)) {
    job.filled = { title: message.title, content: message.content, imageSources };
  }
  return uploaded;
}

let stopTracking: (() => void) | undefined;

function trackPublication(jobId: string, filled: NonNullable<Job["filled"]>) {
  const eventName = `xhs-publication:${jobId}`;
  let noteId: string | undefined;
  let reported = false;
  let matchesDraft = false;
  let published = false;
  let fallback: number | undefined;
  function onPublishClick(event: MouseEvent) {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    if (event.target.closest("button, [role='button']")?.textContent?.trim() !== "发布") return;
    const editor = bodyEditor();
    const images = previews();
    matchesDraft = titleInput()?.value === filled.title && !!editor && matchesBody(editor, filled.content)
      && images.length === filled.imageSources.length
      && images.every((image, index) => uploadReady(image) && previewSource(image) === filled.imageSources[index]);
  }
  function report() {
    if (reported) return;
    reported = true;
    stopTracking?.();
    void chrome.runtime.sendMessage({ type: "XHS_CREATOR_PUBLISHED", jobId, noteId: matchesDraft ? noteId : undefined }).catch(() => {});
  }
  function onReceipt(event: Event) {
    const candidate: unknown = (event as CustomEvent).detail;
    if (typeof candidate !== "string" || !XHS_NOTE_ID.test(candidate)) return;
    noteId = candidate;
    if (published) report();
  }
  const observer = new MutationObserver(() => {
    if (reported || location.pathname !== CREATOR_SUCCESS_PATH) return;
    const title = firstVisible<HTMLElement>(".success-page .success-title")?.textContent?.trim();
    if (title !== "发布成功" && !title?.startsWith("笔记发布成功，")) return;
    published = true;
    if (noteId || !matchesDraft) report();
    else fallback ??= window.setTimeout(report, 500);
  });
  window.addEventListener(eventName, onReceipt);
  document.addEventListener("click", onPublishClick, true);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  stopTracking = () => {
    window.removeEventListener(eventName, onReceipt);
    document.removeEventListener("click", onPublishClick, true);
    window.clearTimeout(fallback);
    observer.disconnect();
  };
}

chrome.runtime.onMessage.addListener((message: CreatorMessage | { type: "XHS_TRACK_PUBLICATION"; jobId: string }, sender, respond: (reply: CreatorReply) => void) => {
  if (sender.id !== chrome.runtime.id ||
      !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  if (message?.type === "XHS_TRACK_PUBLICATION" && job?.id === message.jobId && job.filled) {
    stopTracking?.();
    trackPublication(message.jobId, job.filled);
    respond({ ok: true, uploaded: job.uploaded });
    return;
  }
  if (message?.type !== "XHS_CREATOR_HANDOFF") return;
  if (running) {
    respond({ ok: false, error: "创作中心正在处理，请稍后继续。", uploaded: job?.uploaded ?? 0 });
    return;
  }
  running = true;
  void handle(message)
    .then((uploaded) => respond({ ok: true, uploaded }))
    .catch((error: unknown) => respond({
      ok: false,
      error: error instanceof Error ? error.message : "填入创作中心失败",
      uploaded: job?.id === message.jobId ? job.uploaded : 0,
    }))
    .finally(() => { running = false; });
  return true;
});
