import { apiGet, apiGetBlob, type ApiIdentity } from "./api";

export type ImageDownload = { storage_backend: "local" } | {
  storage_backend?: "r2";
  download_url: string;
};

function imagePath(id: string) {
  return `/images/${encodeURIComponent(id)}`;
}

export function getImageDownload(id: string, signal?: AbortSignal, identity?: ApiIdentity) {
  return apiGet<ImageDownload>(imagePath(id) + "/download-url", signal, identity);
}

export function getLocalImage(id: string, signal?: AbortSignal, identity?: ApiIdentity) {
  return apiGetBlob(imagePath(id) + "/content", signal, identity);
}

export async function getImagePreviewUrl(id: string, signal: AbortSignal, identity?: ApiIdentity) {
  const download = await getImageDownload(id, signal, identity);
  if (download.storage_backend !== "local") return download.download_url;
  const blob = await getLocalImage(id, signal, identity);
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
  return url;
}
