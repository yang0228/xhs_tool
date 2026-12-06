import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CardStudio from "../../src/sidepanel/components/CardStudio";
import * as cardRenderer from "../../src/sidepanel/lib/cards";
import type { CardDesign } from "../../src/sidepanel/lib/cards";

const initial: CardDesign = {
  template: "checklist",
  palette: "rose",
  source_signature: "old",
  pages: [
    { title: "封面", body: "" },
    { title: "正文", body: "第一段\n\n第二段" },
  ],
};
const images = { "image-1": { url: "blob:sample", name: "花园.png" } };

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    measureText: (s: string) => ({ width: Array.from(s).length * 42 }),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    strokeRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => {
    done(new Blob(["card"], { type: "image/png" }));
  });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve(), load: () => Promise.resolve([]) },
  });
});
afterEach(() => vi.restoreAllMocks());

function Editor() {
  const [value, setValue] = useState<CardDesign | undefined>(initial);
  return (
    <>
      <CardStudio
        title="新标题"
        content="新正文"
        imageIds={["image-1"]}
        imagePreviews={images}
        value={value}
        onChange={setValue}
      />
      <output data-testid="saved">{JSON.stringify(value)}</output>
    </>
  );
}

it("stores manual edits, split pages and order only through the controlled draft value", async () => {
  const user = userEvent.setup();
  render(<Editor />);
  const settings = screen.getByText("卡片设置");
  expect(settings.closest("details")).not.toHaveAttribute("open");
  await user.click(settings);
  fireEvent.change(screen.getByLabelText("第 2 页标题"), {
    target: { value: "人工标题" },
  });
  fireEvent.change(screen.getByLabelText("第 2 页正文"), {
    target: { value: "先准备\n\n再动手" },
  });
  await user.click(screen.getByRole("button", { name: "拆分第 2 页" }));
  let saved = JSON.parse(screen.getByTestId("saved").textContent!);
  expect(saved.pages).toEqual([
    { title: "封面", body: "" },
    { title: "人工标题", body: "先准备\n\n" },
    { title: "人工标题（续）", body: "再动手" },
  ]);
  await user.click(screen.getByRole("button", { name: "第 3 页上移" }));
  saved = JSON.parse(screen.getByTestId("saved").textContent!);
  expect(saved.pages[1].body).toBe("再动手");
  await user.click(screen.getByText("步骤", { exact: true }));
  await user.click(screen.getByText("鼠尾草", { exact: true }));
  const bodyImages = within(screen.getByRole("group", { name: "第 2 页配图" }));
  const bodyImage = bodyImages.getByRole("button", { name: "花园.png" });
  expect(bodyImage.querySelector("img")).toHaveAttribute("src", "blob:sample");
  await user.click(bodyImage);
  expect(bodyImage).toHaveAttribute("aria-pressed", "true");
  saved = JSON.parse(screen.getByTestId("saved").textContent!);
  expect(saved.template).toBe("steps");
  expect(saved.palette).toBe("sage");
  expect(saved.pages[1].image_id).toBe("image-1");
});

it("regenerates from the current article and clears the stale warning", async () => {
  const user = userEvent.setup();
  render(<Editor />);
  await screen.findByText(/正文或标题已变化/);
  await user.click(screen.getByText("卡片设置"));
  await user.click(
    screen.getByRole("button", { name: "按最新内容重新排版" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("第 1 页标题")).toHaveValue("新标题"),
  );
  expect(screen.getByLabelText("第 2 页正文")).toHaveValue("新正文");
  expect(screen.queryByText(/正文或标题已变化/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "从当前标题和正文生成", hidden: true })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "生成预览" })).toHaveClass("btn-primary");
  expect(
    JSON.parse(screen.getByTestId("saved").textContent!).source_signature,
  ).toMatch(/^[0-9a-f]{64}$/);
});

it("lets the user choose a style and cover thumbnail before generating", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  vi.spyOn(cardRenderer, "renderCardDesign").mockResolvedValue({
    blobs: [
      new Blob(["cover"], { type: "image/png" }),
      new Blob(["body"], { type: "image/png" }),
    ],
    repaginatedPages: undefined,
  });
  render(<CardStudio title="标题" content="正文" imageIds={["cover", "other"]} imagePreviews={{
    cover: { url: "blob:original", name: "原图.png" },
    other: { url: "blob:selected", name: "新封面.png" },
  }} onChange={onChange} />);
  const templates = within(screen.getByRole("group", { name: "卡片模板" }));
  const palettes = within(screen.getByRole("group", { name: "卡片配色" }));
  expect(templates.getAllByRole("radio")).toHaveLength(8);
  expect(palettes.getAllByRole("radio")).toHaveLength(10);
  await user.click(templates.getByText("海报", { exact: true }));
  await user.click(palettes.getByText("午夜蓝", { exact: true }));
  const coverImages = within(screen.getByRole("group", { name: "封面配图" }));
  expect(coverImages.getByRole("button", { name: "原图.png" })).toHaveAttribute("aria-pressed", "true");
  const newCover = coverImages.getByRole("button", { name: "新封面.png" });
  expect(newCover.querySelector("img")).toHaveAttribute("src", "blob:selected");
  await user.click(newCover);
  expect(newCover).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "生成预览" }));
  await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  expect(onChange.mock.calls[0][0]).toMatchObject({
    template: "poster",
    palette: "night",
    pages: [{ title: "标题", body: "", image_id: "other" }, { title: "", body: "正文" }],
  });
});

it("creates and displays a text-only cover and body in one click", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  function NewCards() {
    const [value, setValue] = useState<CardDesign>();
    return <CardStudio title="标题" content="正文" imageIds={[]} value={value} onChange={(next) => {
      onChange(next);
      setValue(next);
    }} />;
  }
  render(<NewCards />);
  const preview = screen.getByRole("button", { name: "生成预览" });
  expect(preview).toHaveClass("btn-primary");
  await user.click(preview);
  expect(await screen.findByRole("img", { name: "标题卡片预览" })).toBeVisible();
  expect(screen.getByRole("img", { name: "正文卡片 1预览" })).toBeVisible();
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange.mock.calls[0][0].pages[0]).not.toHaveProperty("image_id");
});

it("offers an explicit recovery when a body card references an unavailable image", async () => {
  const user = userEvent.setup();
  render(
    <CardStudio
      title="标题"
      content="正文"
      imageIds={[]}
      value={{
        ...initial,
        pages: [initial.pages[0], { title: "正文", body: "一段正文", image_id: "removed" }],
      }}
      onChange={() => {}}
    />,
  );
  await user.click(screen.getByText("卡片设置"));
  const options = within(screen.getByRole("group", { name: "第 2 页配图" }));
  expect(
    options.getByText(/配图已不在当前选择/),
  ).toBeInTheDocument();
  expect(
    options.getByRole("button", { name: "无配图" }),
  ).toBeInTheDocument();
});

it("shows an overflow error and offers no PNG download for a failed preview", async () => {
  const user = userEvent.setup();
  render(
    <CardStudio
      title="标题"
      content="正文"
      imageIds={[]}
      value={{
        ...initial,
        pages: [{ title: "封面", body: "超出\n".repeat(100) }],
      }}
      onChange={() => {}}
    />,
  );
  await user.click(screen.getByRole("button", { name: "生成预览" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/正文溢出/);
  expect(
    screen.queryByRole("button", { name: /下载.*PNG/ }),
  ).not.toBeInTheDocument();
});

it("shows the cover and ordered body previews above collapsed settings", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  let page = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:card-${++page}`);
  render(
    <CardStudio
      title="封面"
      content="正文两页"
      imageIds={[]}
      value={{
        ...initial,
        pages: [...initial.pages, { title: "续页", body: "继续阅读" }],
      }}
      onChange={onChange}
    />,
  );
  await user.click(screen.getByRole("button", { name: "生成预览" }));
  const cards = await screen.findAllByRole("figure");
  expect(cards).toHaveLength(3);
  expect(onChange).not.toHaveBeenCalled();
  for (const [index, label] of ["标题卡片", "正文卡片 1", "正文卡片 2"].entries()) {
    expect(within(cards[index]).getByRole("img", { name: `${label}预览` })).toBeVisible();
    expect(within(cards[index]).getByRole("button", { name: `下载第 ${index + 1} 页 PNG` })).toBeEnabled();
  }
  expect(screen.getByText("卡片设置").closest("details")).not.toHaveAttribute("open");
  expect(screen.getByRole("group", { name: "卡片模板", exact: true })).toBeVisible();
  expect(screen.getByLabelText("第 2 页正文")).not.toBeVisible();
});

it("removes a page from the draft design and refreshes the existing preview", async () => {
  const user = userEvent.setup();
  const renderDesign = vi.spyOn(cardRenderer, "renderCardDesign");
  render(<Editor />);
  await user.click(screen.getByRole("button", { name: "生成预览" }));
  await screen.findByRole("img", { name: "正文卡片 1预览" });
  await user.click(screen.getByText("卡片设置"));
  await user.click(screen.getByRole("button", { name: "删除第 2 页" }));

  expect(JSON.parse(screen.getByTestId("saved").textContent!).pages).toEqual([initial.pages[0]]);
  await screen.findByRole("img", { name: "标题卡片预览" });
  expect(screen.queryByRole("img", { name: "正文卡片 1预览" })).not.toBeInTheDocument();
  expect(renderDesign).toHaveBeenCalledTimes(2);
  expect(renderDesign.mock.lastCall?.[0].pages).toEqual([initial.pages[0]]);
});

it("clears the card design when the last page is deleted", async () => {
  const user = userEvent.setup();
  render(<Editor />);
  await user.click(screen.getByText("卡片设置"));
  await user.click(screen.getByRole("button", { name: "删除第 2 页" }));
  const last = screen.getByRole("button", { name: "删除第 1 页" });
  expect(last).toBeEnabled();
  await user.click(last);

  expect(screen.getByTestId("saved")).toBeEmptyDOMElement();
  expect(screen.queryByText("卡片设置")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "生成预览" })).toBeEnabled();
});
