import { useEffect, useRef, useState } from "react";
import {
  cardSourceSignature,
  downloadBlob,
  paginateCards,
  renderCardDesign,
  type CardDesign,
  type CardPage,
  MAX_CARD_PAGES,
} from "../lib/cards";
import type { ApiIdentity } from "../lib/api";
import { ErrorNotice } from "./UI";
import CardStylePicker from "./CardStylePicker";
import ImageThumbnail from "./ImageThumbnail";

export type CardStudioProps = {
  title: string;
  content: string;
  imageIds: string[];
  imagePreviews?: Record<string, { url?: string | null; name?: string }>;
  value?: CardDesign;
  onChange: (value: CardDesign | undefined) => void;
  identity?: ApiIdentity;
};

type RenderedCards = {
  design: CardDesign;
  identity?: ApiIdentity;
  blobs: Blob[];
  urls: string[];
};

export default function CardStudio({
  title,
  content,
  imageIds,
  imagePreviews,
  value,
  onChange,
  identity,
}: CardStudioProps) {
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rendered, setRendered] = useState<RenderedCards>();
  const [initialTemplate, setInitialTemplate] = useState<CardDesign["template"]>("checklist");
  const [initialPalette, setInitialPalette] = useState<CardDesign["palette"]>("rose");
  const [initialCoverImage, setInitialCoverImage] = useState<string | null>();
  const template = value?.template ?? initialTemplate;
  const palette = value?.palette ?? initialPalette;
  const defaultCoverImage = initialCoverImage === null
    ? undefined
    : imageIds.find((id) => id === initialCoverImage) ?? imageIds[0];
  const coverImage = value ? value.pages[0]?.image_id : defaultCoverImage;
  const missingImage = value?.pages.findIndex((page) => page.image_id && !imageIds.includes(page.image_id)) ?? -1;
  const preview = rendered &&
    rendered.design === value &&
    rendered.identity?.backendUrl === identity?.backendUrl &&
    rendered.identity?.apiKey === identity?.apiKey &&
    missingImage < 0
    ? rendered
    : undefined;
  const operation = useRef(0);
  const refreshAfterDelete = useRef<CardDesign | undefined>(undefined);
  useEffect(() => {
    let active = true;
    setSignature("");
    cardSourceSignature(title, content)
      .then((hash) => {
        if (active) setSignature(hash);
      })
      .catch((e) => {
        if (active)
          setError(e instanceof Error ? e.message : "无法检查卡片版本");
      });
    return () => {
      active = false;
    };
  }, [title, content]);
  useEffect(() => {
    operation.current++;
    setBusy(false);
    setError(null);
    const next = refreshAfterDelete.current;
    refreshAfterDelete.current = undefined;
    if (next && next === value) void showPreview();
    return () => {
      operation.current++;
    };
  }, [title, content, value, identity?.backendUrl, identity?.apiKey, coverImage, missingImage]);
  useEffect(() => {
    if (rendered && !preview) setRendered(undefined);
  }, [rendered, preview]);
  useEffect(
    () => () => {
      rendered?.urls.forEach((url) => URL.revokeObjectURL(url));
    },
    [rendered],
  );

  async function showPreview(rebuild = false) {
    const current = ++operation.current;
    setBusy(true);
    setError(null);
    try {
      let design = rebuild ? undefined : value;
      if (!design) {
        await document.fonts.ready;
        const sourceSignature = await cardSourceSignature(title, content);
        if (current !== operation.current) return;
        const pages = paginateCards(title, content);
        if (coverImage) pages[0].image_id = coverImage;
        design = { template, palette, pages, source_signature: sourceSignature };
      }
      const unavailable = design.pages.findIndex((page) => page.image_id && !imageIds.includes(page.image_id));
      if (unavailable >= 0)
        throw new Error(`第 ${unavailable + 1} 页的配图已从草稿移除，请重新选图或切换为无配图。`);

      const { blobs, repaginatedPages } = await renderCardDesign(design, identity);
      if (current !== operation.current) return;
      if (repaginatedPages) design = { ...design, pages: repaginatedPages };
      if (design !== value) onChange(design);
      setRendered({ design, identity, blobs, urls: blobs.map((blob) => URL.createObjectURL(blob)) });
    } catch (e) {
      if (current === operation.current)
        setError(e instanceof Error ? e.message : "卡片预览失败");
    } finally {
      if (current === operation.current) setBusy(false);
    }
  }
  const updatePage = (index: number, patch: Partial<CardPage>) => {
    if (value)
      onChange({
        ...value,
        pages: value.pages.map((p, i) =>
          i === index ? { ...p, ...patch } : p,
        ),
      });
  };
  const imageOptions = (label: string, selected: string | undefined, select: (id?: string) => void) => (
    <div className="stack" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      {selected && !imageIds.includes(selected) && (
        <p className="help">配图已不在当前选择，请重新选图或切换为无配图。</p>
      )}
      {imageIds.length || selected ? (
        <div className="card-image-options">
          <button
            type="button"
            className={`image-tile${selected ? "" : " selected"}`}
            aria-pressed={!selected}
            onClick={() => select()}
          >
            无配图
          </button>
          {imageIds.map((id, index) => {
            const preview = imagePreviews?.[id];
            return (
              <button
                type="button"
                key={id}
                className={`image-tile${id === selected ? " selected" : ""}`}
                aria-pressed={id === selected}
                aria-label={preview?.name || `选择第 ${index + 1} 张配图`}
                title={preview?.name}
                onClick={() => select(id)}
              >
                <ImageThumbnail src={preview?.url} />
              </button>
            );
          })}
        </div>
      ) : <p className="help">请先在草稿的「配图」中选图。</p>}
    </div>
  );
  const move = (index: number, offset: number) => {
    if (!value) return;
    const pages = [...value.pages];
    [pages[index], pages[index + offset]] = [
      pages[index + offset],
      pages[index],
    ];
    onChange({ ...value, pages });
  };
  const split = (index: number) => {
    if (!value) return;
    if (value.pages.length >= MAX_CARD_PAGES) return;
    const page = value.pages[index];
    const clusters = Array.from(
      new Intl.Segmenter("zh", { granularity: "grapheme" }).segment(page.body),
      (s) => s.segment,
    );
    if (clusters.length < 2) return;
    const paragraph = page.body.indexOf("\n\n");
    const at =
      paragraph >= 0 && paragraph + 2 < page.body.length
        ? paragraph + 2
        : clusters.slice(0, Math.ceil(clusters.length / 2)).join("").length;
    onChange({
      ...value,
      pages: [
        ...value.pages.slice(0, index),
        { ...page, body: page.body.slice(0, at) },
        { title: page.title ? page.title + "（续）" : "", body: page.body.slice(at) },
        ...value.pages.slice(index + 1),
      ],
    });
  };
  const removePage = (index: number) => {
    if (!value) return;
    const pages = value.pages.filter((_, i) => i !== index);
    if (!pages.length) {
      setInitialTemplate(value.template);
      setInitialPalette(value.palette);
      setInitialCoverImage(undefined);
      onChange(undefined);
      return;
    }
    const next = { ...value, pages };
    if (preview) refreshAfterDelete.current = next;
    onChange(next);
  };

  return (
    <section className="card stack" aria-label="图文卡片工作台">
      <div className="row between">
        <h3>图文卡片</h3>
        <span className="badge">1080 × 1440</span>
      </div>
      <p className="muted">
        从草稿生成标题卡片和正文卡片，正文较长时自动分页。
      </p>
      <p className="help">
        每篇最多 100 页；达到上限后请拆成多篇，原文会完整保留。
      </p>
      {value && signature && value.source_signature !== signature && (
        <div className="notice">
          正文或标题已变化。请核对现有卡片，或按最新内容重新排版。
          <div className="row">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => onChange({ ...value, source_signature: signature })}
            >
              保留卡片并确认已核对
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void showPreview(true)}>
              按最新内容重新排版
            </button>
          </div>
        </div>
      )}
      <ErrorNotice error={error} />
      <fieldset
        disabled={busy}
        className="stack"
        style={{ border: 0, padding: 0, minWidth: 0 }}
      >
        <CardStylePicker
          template={template}
          palette={palette}
          onTemplate={(next) => {
            if (value) onChange({ ...value, template: next });
            else setInitialTemplate(next);
          }}
          onPalette={(next) => {
            if (value) onChange({ ...value, palette: next });
            else setInitialPalette(next);
          }}
        />
        {imageOptions("封面配图", coverImage, (id) => {
          if (value) updatePage(0, { image_id: id });
          else setInitialCoverImage(id ?? null);
        })}
        <div className="row justify-end">
          <button type="button" className="btn btn-primary" onClick={() => void showPreview()}>
            生成预览
          </button>
        </div>
        {preview?.urls.map((url, index) => {
          const name = index === 0 ? "标题卡片" : `正文卡片 ${index}`;
          return (
            <figure className="card stack" key={url}>
              <figcaption>
                <strong>{name}</strong>
              </figcaption>
              <img
                src={url}
                alt={`${name}预览`}
                style={{
                  width: "100%",
                  maxWidth: 360,
                  height: "auto",
                  borderRadius: 12,
                }}
              />
              <div className="row">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() =>
                    downloadBlob(
                      preview.blobs[index],
                      `${String(index + 1).padStart(2, "0")}.png`,
                    )
                  }
                >
                  下载第 {index + 1} 页 PNG
                </button>
              </div>
            </figure>
          );
        })}
        {value && (
          <details>
            <summary>卡片设置</summary>
            <div className="stack">
              {value.pages.map((page, index) => (
                <div className="card stack" key={index}>
                  <div className="row between">
                    <strong>{index === 0 ? "封面" : `第 ${index + 1} 页`}</strong>
                    <div className="row">
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`第 ${index + 1} 页上移`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        上移
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`第 ${index + 1} 页下移`}
                        disabled={index === value.pages.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        下移
                      </button>
                    </div>
                  </div>
                  <label>
                    标题
                    <input
                      className="field"
                      aria-label={`第 ${index + 1} 页标题`}
                      placeholder={index > 0 ? "可选" : undefined}
                      value={page.title}
                      onChange={(e) =>
                        updatePage(index, { title: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    正文
                    <textarea
                      className="field"
                      rows={5}
                      aria-label={`第 ${index + 1} 页正文`}
                      value={page.body}
                      onChange={(e) =>
                        updatePage(index, { body: e.target.value })
                      }
                    />
                  </label>
                  {index > 0 && (imageIds.length > 0 || page.image_id) && imageOptions(
                    `第 ${index + 1} 页配图`,
                    page.image_id,
                    (id) => updatePage(index, { image_id: id }),
                  )}
                  <div className="row between">
                    <button
                      type="button"
                      className="text-button"
                      aria-label={`拆分第 ${index + 1} 页`}
                      disabled={
                        value.pages.length >= MAX_CARD_PAGES ||
                        Array.from(page.body).length < 2
                      }
                      onClick={() => split(index)}
                    >
                      拆为两页
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      aria-label={`删除第 ${index + 1} 页`}
                      onClick={() => removePage(index)}
                    >
                      删除此页
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}
      </fieldset>
      {busy && (
        <p role="status" className="muted">
          正在处理卡片…
        </p>
      )}
    </section>
  );
}
