import type { EncryptedPayload } from "./types";

export const CREATOR_SUCCESS_PATH = "/publish/success";
export const CREATOR_NOTES_PATH = "/new/note-manager";
export const XHS_NOTE_ID = /^[a-f0-9]{24}$/;

export type CreatorPublication = {
  tabId: number;
  jobId: string;
  draftId: string;
  version: number;
  scope: string;
  snapshot: EncryptedPayload;
  templateId?: string;
  startedAt: number;
};

export type CreatorPublicationResult = {
  jobId: string;
  url?: string;
  publishedAt?: string;
  state: "waiting" | "checking" | "review" | "manual" | "recorded";
};

export function creatorPublicationKey(tabId: number) {
  return `creator-publication:tab:${tabId}`;
}

export function creatorPublicationResultKey(scope: string, draftId: string) {
  return `creator-publication:result:${scope}:${draftId}`;
}
