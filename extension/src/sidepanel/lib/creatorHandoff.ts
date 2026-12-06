import {
  CREATOR_IMAGE_BYTES,
  CREATOR_IMAGE_LIMIT,
  CREATOR_IMAGE_URL,
  CREATOR_ORIGIN,
  CREATOR_PATH,
  type CreatorMessage,
  type CreatorReply,
} from "../../shared/creator";
import type { ApiIdentity } from "./api";
import { publicationImages, type PublicationDocument, type PublicationImage } from "./cards";

export type CreatorHandoff = {
  tabId: number;
  jobId: string;
  title: string;
  content: string;
  images: PublicationImage[];
};

export async function prepareCreatorImages(doc: PublicationDocument, identity?: ApiIdentity) {
  const images: PublicationImage[] = [];
  for await (const image of publicationImages(doc, identity, { cardsOnly: true })) {
    if (images.length === CREATOR_IMAGE_LIMIT)
      throw new Error("创作中心图文最多可上传 18 张图片，请返回编辑调整。");
    if (!image.blob.size || image.blob.size > CREATOR_IMAGE_BYTES)
      throw new Error(`第 ${images.length + 1} 张图片为空或超过 20 MB，请返回编辑调整。`);
    images.push(image);
  }
  if (!images.length) throw new Error("请先生成图文卡片或选择配图。");
  return images;
}

function asBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(blob);
  });
}

async function tabUrl(tabId: number): Promise<URL | undefined> {
  const tab = await chrome.tabs.get(tabId);
  return tab.url ? new URL(tab.url) : undefined;
}

function isImageEditor(url?: URL) {
  return url?.origin === CREATOR_ORIGIN && url.pathname.replace(/\/$/, "") === CREATOR_PATH;
}

function checkReply(reply: CreatorReply, total: number) {
  if (!reply.ok) throw new Error(`已上传 ${reply.uploaded}/${total} 张。 ${reply.error}`);
  return reply.uploaded;
}

async function prepareEditor(job: CreatorHandoff, checkCurrent: () => Promise<void>) {
  await checkCurrent();
  const deadline = Date.now() + 18_000;
  const message: CreatorMessage = {
    type: "XHS_CREATOR_HANDOFF", action: "prepare", jobId: job.jobId, total: job.images.length,
  };
  do {
    const tab = await chrome.tabs.get(job.tabId);
    const url = tab.url ? new URL(tab.url) : undefined;
    if (isImageEditor(url)) {
      const reply: CreatorReply | undefined = await chrome.tabs.sendMessage(job.tabId, message, { frameId: 0 })
        .catch(() => undefined);
      if (reply) return checkReply(reply, job.images.length);
    } else if (tab.status === "complete" && !tab.pendingUrl && url && url.protocol !== "about:") {
      throw new Error("请在创作中心完成登录或验证，再继续填入。");
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  } while (Date.now() < deadline);
  throw new Error("未能连接创作中心的图文页，请刷新该页并检查扩展的网站访问权限。");
}

export async function fillCreatorTab(
  job: CreatorHandoff,
  checkCurrent: () => Promise<void>,
  onProgress: (uploaded: number) => void,
) {
  const send = async (message: CreatorMessage) => {
    await checkCurrent();
    if (!isImageEditor(await tabUrl(job.tabId)))
      throw new Error("创作中心已离开图文页，请返回后继续。");
    const reply: CreatorReply = await chrome.tabs.sendMessage(job.tabId, message, { frameId: 0 });
    return checkReply(reply, job.images.length);
  };
  const state = { type: "XHS_CREATOR_HANDOFF" as const, jobId: job.jobId };
  const uploaded = await prepareEditor(job, checkCurrent);
  onProgress(uploaded);
  for (let index = uploaded; index < job.images.length; index++) {
    const image = job.images[index];
    const data = await asBase64(image.blob);
    const count = await send({ ...state, action: "upload", index, name: image.name, mime: image.blob.type, data });
    onProgress(count);
  }
  await send({ ...state, action: "fill", title: job.title, content: job.content });
}

export async function openCreatorTab() {
  const tab = await chrome.tabs.create({ url: "about:blank" });
  if (tab.id === undefined) throw new Error("未能打开创作中心。");
  await chrome.tabs.update(tab.id, { url: CREATOR_IMAGE_URL });
  return tab.id;
}

export async function revisitCreatorTab(tabId: number) {
  const url = await tabUrl(tabId);
  if (url?.origin === CREATOR_ORIGIN && ["/", "/new/home", "/home"].includes(url.pathname))
    await chrome.tabs.update(tabId, { active: true, url: CREATOR_IMAGE_URL });
  else await chrome.tabs.update(tabId, { active: true });
}
