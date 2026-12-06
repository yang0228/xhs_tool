// Executed in the page's world. Observe the response to the user's existing
// publish request, passing only the note ID back to the extension.
export function observeCreatorPublication(eventName: string) {
  if (location.origin !== "https://creator.xiaohongshu.com" ||
      location.pathname !== "/publish/publish") return false;

  const originalOpen = XMLHttpRequest.prototype.open;
  const expiration = Date.now() + 2 * 60 * 60_000;
  let publishClickedAt = 0;
  const onClick = (event: MouseEvent) => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const button = event.target.closest("button, [role='button']");
    if (button?.textContent?.trim() === "发布") publishClickedAt = Date.now();
  };
  const isPublishUrl = (value: string | URL) => {
    try {
      const url = new URL(value, location.href);
      return url.origin === "https://edith.xiaohongshu.com" && url.pathname === "/web_api/sns/v2/note";
    } catch { return false; }
  };
  const open: typeof originalOpen = function (
    this: XMLHttpRequest,
    ...args: [string, string | URL, boolean?, (string | null)?, (string | null)?]
  ) {
    Reflect.apply(originalOpen, this, args);
    const [method, url] = args;
    if (Date.now() > expiration) {
      disconnect();
      return;
    }
    if (location.pathname !== "/publish/publish" || method.toUpperCase() !== "POST" ||
        !isPublishUrl(url) || Date.now() - publishClickedAt > 60_000) return;
    this.addEventListener("load", () => {
      if (this.status < 200 || this.status >= 300 || !isPublishUrl(this.responseURL)) return;
      try {
        const response = this.responseType === "json" ? this.response : JSON.parse(this.responseText);
        if (response?.success === false || (response?.code !== 0 && response?.success !== true)) return;
        const noteId = response?.data?.id ?? response?.data?.noteId ?? response?.data?.note_id;
        if (typeof noteId === "string" && /^[a-f0-9]{24}$/.test(noteId)) {
          window.dispatchEvent(new CustomEvent(eventName, { detail: noteId }));
          disconnect();
        }
      } catch { /* Keep the publisher's normal flow and the manual record option. */ }
    }, { once: true });
  };
  function disconnect() {
    if (XMLHttpRequest.prototype.open === open) XMLHttpRequest.prototype.open = originalOpen;
    document.removeEventListener("click", onClick, true);
  }
  document.addEventListener("click", onClick, true);
  XMLHttpRequest.prototype.open = open;
  return true;
}
