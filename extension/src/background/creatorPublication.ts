import { CREATOR_ORIGIN } from "../shared/creator";
import {
  CREATOR_NOTES_PATH,
  CREATOR_SUCCESS_PATH,
  XHS_NOTE_ID,
  creatorPublicationKey,
  creatorPublicationResultKey,
  type CreatorPublication,
  type CreatorPublicationResult,
} from "../shared/creatorPublication";
import { apiPost } from "../sidepanel/lib/api";
import { recoveryScope } from "../sidepanel/lib/drafts";
import { readSettings } from "../sidepanel/lib/settings";

type NoteDetails = { time?: string; review?: boolean };
const processing = new Set<number>();

// Runs in the isolated world of the note manager. Match the receipt ID
// embedded by the site in its note card, including when titles are identical.
function readNoteDetails(noteId: string): NoteDetails | undefined {
  if (location.origin !== "https://creator.xiaohongshu.com" || location.pathname !== "/new/note-manager") return;
  const hasId = (value: unknown): boolean => value === noteId || (
    !!value && typeof value === "object" && Object.values(value).some(hasId)
  );
  const matches = [...document.querySelectorAll<HTMLElement>(".note-card[data-impression]")].filter((card) => {
    try { return hasId(JSON.parse(card.dataset.impression ?? "")); } catch { return false; }
  });
  if (matches.length !== 1) return;
  const card = matches[0];
  if (card.querySelector(".note-card__tag--blue")) return { review: true };
  if (card.querySelector(".note-card__tag--red")) return {};
  const timeRow = card.querySelector(".note-card__row--time");
  if (!timeRow || /定时发布|未发布/.test(timeRow.textContent ?? "")) return {};
  return { time: timeRow.querySelector(".note-card__time")?.textContent?.trim() };
}

function publicationTime(time: string | undefined, startedAt: number) {
  if (!time || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(time)) return;
  const timestamp = Date.parse(time.replace(" ", "T") + ":00+08:00");
  if (!Number.isFinite(timestamp) || timestamp < startedAt - 60_000 || timestamp > Date.now()) return;
  const beijing = new Date(timestamp + 8 * 60 * 60_000).toISOString().slice(0, 16);
  if (beijing.replace("T", " ") === time) return new Date(timestamp).toISOString();
}

async function findNoteDetails(noteId: string) {
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  if (tab.id === undefined) return;
  const tabId = tab.id;
  const managerUrl = CREATOR_ORIGIN + CREATOR_NOTES_PATH;
  try {
    await chrome.tabs.update(tabId, { url: managerUrl });
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const current = await chrome.tabs.get(tabId);
      if (current.status === "complete" && current.url === managerUrl) {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId }, func: readNoteDetails, args: [noteId],
        });
        if (result?.result) return result.result;
      } else if (current.status === "complete" && !current.pendingUrl && current.url !== "about:blank") {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } finally {
    const current = await chrome.tabs.get(tabId).catch(() => undefined);
    if (current && !current.active && (current.url === managerUrl || current.url === "about:blank"))
      await chrome.tabs.remove(tabId).catch(() => {});
  }
}

export async function recordCreatorPublication(
  message: { jobId?: string; noteId?: string },
  sender: chrome.runtime.MessageSender,
) {
  const tabId = sender.tab?.id;
  if (tabId === undefined || sender.frameId !== 0 || sender.origin !== CREATOR_ORIGIN || processing.has(tabId)) return;
  const senderUrl = new URL(sender.url ?? CREATOR_ORIGIN);
  // Chrome may report the original document URL for a Vue SPA navigation.
  if (senderUrl.origin !== CREATOR_ORIGIN || ![CREATOR_SUCCESS_PATH, "/publish/publish"].includes(senderUrl.pathname)) return;
  processing.add(tabId);
  const jobKey = creatorPublicationKey(tabId);
  try {
    const job = (await chrome.storage.session.get(jobKey))[jobKey] as CreatorPublication | undefined;
    if (!job || job.jobId !== message.jobId || Date.now() - job.startedAt > 2 * 60 * 60_000) return;
    const identity = await readSettings();
    if (job.scope !== await recoveryScope(identity)) return;
    const key = creatorPublicationResultKey(job.scope, job.draftId);
    const result: CreatorPublicationResult = { jobId: job.jobId, state: "manual" };
    const isLatest = async () => {
      const current = (await chrome.storage.session.get(key))[key] as CreatorPublicationResult | undefined;
      return current?.jobId === job.jobId;
    };
    const save = async () => {
      if (await isLatest()) await chrome.storage.session.set({ [key]: result });
    };
    try {
      if (!await isLatest()) return;
      if (typeof message.noteId !== "string" || !XHS_NOTE_ID.test(message.noteId)) return;
      result.url = `https://www.xiaohongshu.com/explore/${message.noteId}`;
      result.state = "checking";
      await save();
      const details = await findNoteDetails(message.noteId);
      if (details?.review) {
        result.state = "review";
        return;
      }
      result.state = "manual";
      result.publishedAt = publicationTime(details?.time, job.startedAt);
      if (!result.publishedAt || !await isLatest()) return;
      await apiPost("/publish/records", {
        draft_id: job.draftId,
        expected_version: job.version,
        snapshot: job.snapshot,
        template_id: job.templateId ?? null,
        xhs_post_url: result.url,
        published_at: result.publishedAt,
        automatic: true,
      }, undefined, identity);
      result.state = "recorded";
    } catch {
      result.state = "manual";
    } finally {
      await save();
      await chrome.storage.session.remove(jobKey);
    }
  } finally {
    processing.delete(tabId);
  }
}
