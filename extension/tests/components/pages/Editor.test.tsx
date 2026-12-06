import { beforeEach, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Editor from "../../../src/sidepanel/pages/Editor";
import { resetChromeMocks } from "../../mocks/chrome";
import { loadRecovery, saveRecovery } from "../../../src/sidepanel/lib/drafts";
import { emptyContext } from "../../../src/sidepanel/lib/creator";
beforeEach(() => resetChromeMocks());
function mount() {
  return render(
    <MemoryRouter initialEntries={["/drafts/new"]}>
      <Routes>
        <Route path="/drafts/:id" element={<Editor />} />
        <Route path="/drafts" element={<h2>草稿列表</h2>} />
      </Routes>
    </MemoryRouter>,
  );
}
it("allows writing beyond publication limits without truncating drafts", async () => {
  mount();
  const content = await screen.findByLabelText("正文");
  const text = "长文".repeat(1000);
  fireEvent.change(content, { target: { value: text } });
  expect(content).toHaveValue(text);
  expect(screen.getByText(/正文 2000 字/)).toBeInTheDocument();
});
it("keeps the draft editable and uses the card studio as the only note preview", async () => {
  mount();
  const content = await screen.findByLabelText("正文");
  fireEvent.change(content, { target: { value: "保留这一段文字" } });
  expect(screen.queryByRole("button", { name: "预览笔记" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "图文卡片工作台" })).toBeVisible();
  expect(screen.getByLabelText("标题")).toBeVisible();
  expect(screen.getByLabelText("正文")).toHaveValue("保留这一段文字");
});
it("uses the current first image for a recovered draft whose cover was removed", async () => {
  await chrome.storage.local.set({ settings: { apiKey: "legacy-cover-test" } });
  await saveRecovery("new", {
    title: "旧草稿",
    content: "保留原有正文",
    image_ids: ["remaining"],
    context: {
      ...emptyContext(),
      cards: {
        template: "steps",
        palette: "rose",
        source_signature: "old",
        pages: [
          { title: "人工封面标题", body: "", image_id: "removed" },
          { title: "正文 1", body: "保留人工分页" },
        ],
      },
    },
  });
  mount();
  expect(await screen.findByDisplayValue("旧草稿")).toBeInTheDocument();
  await waitFor(async () => {
    expect((await loadRecovery("new"))?.context?.cards?.pages).toEqual([
      { title: "人工封面标题", body: "", image_id: "remaining" },
      { title: "正文 1", body: "保留人工分页" },
    ]);
  });
});
it("cancels creation by returning to the list while preserving local text", async () => {
  mount();
  const content = await screen.findByLabelText("正文");
  fireEvent.change(content, { target: { value: "尚未完成的灵感" } });
  fireEvent.click(screen.getByRole("link", { name: "取消", exact: true }));
  expect(screen.getByRole("heading", { name: "草稿列表" })).toBeInTheDocument();
  await waitFor(async () => {
    expect((await loadRecovery("new"))?.content).toBe("尚未完成的灵感");
  });
});
