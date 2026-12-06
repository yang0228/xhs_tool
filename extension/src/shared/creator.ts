export const CREATOR_ORIGIN = "https://creator.xiaohongshu.com";
export const CREATOR_PATH = "/publish/publish";
export const CREATOR_IMAGE_URL = `${CREATOR_ORIGIN}${CREATOR_PATH}?target=image`;
export const CREATOR_IMAGE_LIMIT = 18;
export const CREATOR_IMAGE_BYTES = 20 * 1024 * 1024;

export type CreatorMessage = { type: "XHS_CREATOR_HANDOFF"; jobId: string } & (
  | { action: "prepare"; total: number }
  | { action: "upload"; index: number; name: string; mime: string; data: string }
  | { action: "fill"; title: string; content: string }
);

export type CreatorReply = { uploaded: number } & (
  | { ok: true }
  | { ok: false; error: string }
);
