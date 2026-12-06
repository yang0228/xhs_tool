import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import type { ImageRecord, PaginatedResponse } from "../../shared/types";
import { apiGet, apiPost, apiPostStream } from "../lib/api";
import { getImagePreviewUrl } from "../lib/images";
import type { DraftDocument } from "../lib/drafts";
import { useDraftEditor } from "../hooks/useDraftEditor";
import { useAppStore } from "../stores/appStore";
import { ErrorNotice, PageHeading } from "../components/UI";
import CreatorBrief from "../components/CreatorBrief";
import GroundedWriter from "../components/GroundedWriter";
import CardStudio from "../components/CardStudio";
import ImageThumbnail from "../components/ImageThumbnail";
import { emptyContext } from "../lib/creator";

function withDraftImages(doc: DraftDocument, imageIds: string[]): DraftDocument {
  const next = { ...doc, image_ids: imageIds };
  const context = doc.context;
  const cards = context?.cards;
  const cover = cards?.pages[0];
  if (!context || !cards || !cover?.image_id || imageIds.includes(cover.image_id))
    return next;

  return {
    ...next,
    context: {
      ...context,
      cards: {
        ...cards,
        pages: [{ ...cover, image_id: imageIds[0] }, ...cards.pages.slice(1)],
      },
    },
  };
}

export default function Editor() {
  const { id = "new" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { seed, seedScope } =
    (location.state as { seed?: DraftDocument; seedScope?: string } | null) ??
    {};
  const editor = useDraftEditor(id, seed, seedScope);
  const { doc, setDoc, ready, status, error, identity } = editor;
  const [optimizationMode, setOptimizationMode] = useState<"polish" | "rewrite">("polish");
  const [aiBusy, setAiBusy] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [titles, setTitles] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [previous, setPrevious] = useState<DraftDocument | null>(null);
  const [images, setImages] = useState<ImageRecord[]>([]);
  const [imageUrls, setImageUrls] = useState<Record<string, string | null>>({});
  const imageRequests = useRef(new Map<string, AbortController>());
  const [imageError, setImageError] = useState<string | null>(null);
  const [imagePage, setImagePage] = useState(1);
  const [imageTotal, setImageTotal] = useState(0);
  const [showImages, setShowImages] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const addToast = useAppStore((s) => s.addToast);
  const imageNames = Object.fromEntries(images.map((image) => [image.id, image.original_filename]));
  const coverImageId = doc.context?.cards?.pages[0]?.image_id;
  useEffect(() => {
    if (ready && coverImageId && !doc.image_ids.includes(coverImageId))
      setDoc((current) => withDraftImages(current, current.image_ids));
  }, [ready, coverImageId, doc.image_ids, setDoc]);
  useEffect(() => {
    if (id === "new" && editor.recordId)
      navigate("/drafts/" + editor.recordId, { replace: true });
  }, [id, editor.recordId, navigate]);
  useEffect(() => {
    abort.current?.abort();
    abort.current = null;
    setOptimizationMode("polish");
    setAiBusy("");
    setSuggestion("");
    setTitles([]);
    setAiError(null);
    setPrevious(null);
    return () => {
      abort.current?.abort();
      abort.current = null;
    };
  }, [id, JSON.stringify(seed)]);
  useEffect(() => {
    if (!ready || !showImages) return;
    const controller = new AbortController();
    setImageError(null);
    apiGet<PaginatedResponse<ImageRecord>>(
      "/images?page=" + imagePage + "&limit=12",
      controller.signal,
      identity,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setImages(data.items);
        setImageTotal(data.total);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setImageError(e.message);
      });
    return () => controller.abort();
  }, [ready, showImages, imagePage, identity]);
  useEffect(() => {
    const requests = imageRequests.current;
    setImageUrls({});
    setImages([]);
    return () => {
      for (const controller of requests.values()) controller.abort();
      requests.clear();
    };
  }, [identity, ready]);
  useEffect(() => {
    if (!ready || !identity) return;
    const visibleIds = new Set(doc.image_ids);
    if (showImages) images.forEach((image) => visibleIds.add(image.id));
    const requests = imageRequests.current;
    for (const [imageId, controller] of requests) {
      if (visibleIds.has(imageId)) continue;
      controller.abort();
      requests.delete(imageId);
      setImageUrls(({ [imageId]: _, ...remaining }) => remaining);
    }
    for (const imageId of visibleIds) {
      if (requests.has(imageId)) continue;
      const controller = new AbortController();
      requests.set(imageId, controller);
      const setPreview = (url: string | null) => {
        if (!controller.signal.aborted)
          setImageUrls((urls) => ({ ...urls, [imageId]: url }));
      };
      getImagePreviewUrl(imageId, controller.signal, identity)
        .then(setPreview, () => setPreview(null));
    }
  }, [ready, identity, doc.image_ids, images, showImages]);
  const action = async (kind: "titles" | "polish" | "rewrite") => {
    if (abort.current) return;
    if (!doc.content.trim()) {
      addToast("请先输入内容", "error");
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setAiBusy(kind);
    setAiError(null);
    setSuggestion("");
    setTitles([]);
    try {
      if (kind === "titles") {
        const result = await apiPost<{ titles: string[] }>(
          "/ai/generate-titles",
          { content: doc.content, count: 3 },
          controller.signal,
          editor.identity,
        );
        if (!controller.signal.aborted) setTitles(result.titles);
      } else if (kind === "rewrite") {
        await apiPostStream(
          "/ai/rewrite",
          {
            content: doc.content,
            style: doc.context?.profile
              ? JSON.stringify(doc.context.profile)
              : "自然、真诚的小红书分享",
            instruction:
              "保留事实，不编造亲身经历。" +
              (doc.context
                ? "\n单篇简报：" + JSON.stringify(doc.context.brief)
                : ""),
          },
          (chunk) => {
            if (!controller.signal.aborted) setSuggestion((s) => s + chunk);
          },
          controller.signal,
          editor.identity,
        );
      } else {
        const result = await apiPost<{ polished: string }>(
          "/ai/polish",
          { content: doc.content },
          controller.signal,
          editor.identity,
        );
        if (!controller.signal.aborted) setSuggestion(result.polished);
      }
    } catch (e) {
      if (abort.current !== controller) return;
      setAiError(
        controller.signal.aborted
          ? "已停止生成，已有建议保留。"
          : e instanceof Error
            ? e.message
            : "AI 请求失败",
      );
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setAiBusy("");
      }
    }
  };
  const apply = (next: DraftDocument) => {
    setPrevious(doc);
    if (
      next.content !== doc.content &&
      next.context === doc.context &&
      next.context
    )
      next = {
        ...next,
        context: {
          ...next.context,
          references: next.context.references.map((r) => ({
            ...r,
            verified: false,
          })),
        },
      };
    setDoc(next);
    setSuggestion("");
    setTitles([]);
  };
  const toggleImage = (imageId: string) =>
    setDoc((current) =>
      withDraftImages(current, current.image_ids.includes(imageId)
        ? current.image_ids.filter((i) => i !== imageId)
        : [...current.image_ids, imageId]),
    );
  const moveImage = (index: number, direction: number) => {
    setDoc((current) => {
      const ids = [...current.image_ids];
      const target = index + direction;
      if (target < 0 || target >= ids.length) return current;
      [ids[index], ids[target]] = [ids[target], ids[index]];
      return withDraftImages(current, ids);
    });
  };
  return (
    <div className="page">
      <PageHeading
        eyebrow="CREATE / 创作"
        title={id === "new" && !editor.recordId ? "新建草稿" : "编辑草稿"}
      >
        <Link className={id === "new" ? "btn" : "text-button"} to="/drafts">
          {id === "new" ? "取消" : "全部草稿"}
        </Link>
      </PageHeading>
      <p className="muted">
        {id === "new"
          ? "输入内容会自动暂存，取消后可再次点击「新建」继续。"
          : "把灵感写下来，AI 帮你打磨表达。"}
      </p>
      <ErrorNotice error={error} />
      {error?.includes("冲突") && !editor.recoveryConflict && (
        <button
          className="btn"
          onClick={async () => {
            const copyId = await editor.recoverAsCopy();
            if (copyId) navigate("/drafts/" + copyId);
          }}
        >
          将本机修改另存为新草稿
        </button>
      )}
      {editor.recoveryConflict && (
        <div className="notice">
          检测到另一份本机修改，已保留。
          <button
            className="text-button"
            onClick={async () => {
              const copyId = await editor.recoverAsCopy();
              if (copyId) navigate("/drafts/" + copyId);
            }}
          >
            恢复为新草稿
          </button>
          <button
            className="text-button"
            onClick={() => void editor.useServerVersion()}
          >
            放弃本机旧修改
          </button>
        </div>
      )}
      {!ready ? (
        <div className="loading">{status}</div>
      ) : (
        <fieldset
          className="stack"
          style={{ border: 0, padding: 0, minWidth: 0 }}
          disabled={!!editor.recoveryConflict}
        >
          <div className="row">
            <span
              className={"badge " + (status === "已保存" ? "green" : "")}
              role="status"
            >
              {status}
            </span>
          </div>
          <CreatorBrief
            key={id}
            doc={doc}
            onChange={setDoc}
            identity={editor.identity}
          />
          <div className="card stack">
            <label className="field-label" htmlFor="draft-title">
              标题
            </label>
            <input
              id="draft-title"
              className="field"
              placeholder="给这篇笔记起个标题"
              value={doc.title}
              onChange={(e) => setDoc({ ...doc, title: e.target.value })}
            />
            <label className="field-label" htmlFor="draft-content">
              正文
            </label>
            <textarea
              id="draft-content"
              className="field editor-body"
              placeholder="开始写作… 或从素材库带入灵感"
              value={doc.content}
              onChange={(e) =>
                setDoc({
                  ...doc,
                  content: e.target.value,
                  ...(doc.context
                    ? {
                        context: {
                          ...doc.context,
                          references: doc.context.references.map((r) => ({
                            ...r,
                            verified: false,
                          })),
                        },
                      }
                    : {}),
                })
              }
            />
            <p className="help">
              标题 {Array.from(doc.title).length} 字 · 正文{" "}
              {Array.from(doc.content).length}{" "}
              字。内容完整保存，发布前按平台要求检查。
            </p>
          </div>
          <GroundedWriter
            key={"rag-" + id}
            doc={doc}
            identity={editor.identity}
            onUpdateReferences={(update) =>
              setDoc((current) => ({
                ...current,
                context: {
                  ...(current.context ?? emptyContext()),
                  references: update(current.context?.references ?? []),
                },
              }))
            }
            onApply={(content, references) =>
              apply({
                ...doc,
                content,
                context: { ...(doc.context ?? emptyContext()), references },
              })
            }
          />
          <div className="card stack">
            <div className="row between">
              <h3>AI 写作助手</h3>
              <span className="badge">由你决定采用</span>
            </div>
            <p className="help">
              操作时，当前正文会发送给已配置的 AI
              服务。个人风格用于改写和带引用写作。
            </p>
            <div className="row">
              <button
                className="btn"
                disabled={!!aiBusy}
                onClick={() => action("titles")}
              >
                AI 生成标题
              </button>
              <select
                className="btn"
                aria-label="优化幅度"
                disabled={!!aiBusy}
                value={optimizationMode}
                onChange={(e) => setOptimizationMode(e.target.value === "rewrite" ? "rewrite" : "polish")}
              >
                <option value="polish">轻度润色</option>
                <option value="rewrite">小红书改写</option>
              </select>
              <button
                className="btn"
                disabled={!!aiBusy}
                onClick={() => action(optimizationMode)}
              >
                AI 优化正文
              </button>
            </div>
            {aiBusy && (
              <div className="row between">
                <span className="muted">正在生成建议…</span>
                <button
                  className="text-button"
                  onClick={() => abort.current?.abort()}
                >
                  停止生成
                </button>
              </div>
            )}
            <ErrorNotice error={aiError} />
            {titles.map((title, index) => (
              <button
                className="btn"
                key={index}
                onClick={() => apply({ ...doc, title })}
              >
                {title}
              </button>
            ))}
            {suggestion && (
              <div className="card suggestion stack">
                <p className="suggestion-output">{suggestion}</p>
                <div className="row">
                  <button
                    className="btn btn-primary"
                    disabled={!!aiBusy}
                    onClick={() => apply({ ...doc, content: suggestion })}
                  >
                    采用建议
                  </button>
                  <button
                    className="text-button"
                    disabled={!!aiBusy}
                    onClick={() => setSuggestion("")}
                  >
                    放弃
                  </button>
                </div>
              </div>
            )}
            {previous && (
              <button
                className="text-button"
                onClick={() => {
                  setDoc(previous);
                  setPrevious(null);
                }}
              >
                撤销 AI 修改
              </button>
            )}
          </div>
          <div className="card stack">
            <div className="row between">
              <h3>配图 · {doc.image_ids.length} 张</h3>
              <button
                className="text-button"
                onClick={() => setShowImages(!showImages)}
              >
                {showImages ? "收起图片库" : "选择配图"}
              </button>
            </div>
            {doc.image_ids.length > 0 && (
              <div className="stack" role="group" aria-label="已选配图">
                {doc.image_ids.map((imageId, index) => (
                  <div className="row between" key={imageId}>
                    <div className="image-tile draft-image-thumbnail">
                      <ImageThumbnail src={imageUrls[imageId]} alt={imageNames[imageId] || "已选配图"} />
                    </div>
                    <div className="row">
                      <button
                        className="icon-button"
                        aria-label={"上移配图 " + (index + 1)}
                        disabled={!index}
                        onClick={() => moveImage(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        className="icon-button"
                        aria-label={"下移配图 " + (index + 1)}
                        disabled={index === doc.image_ids.length - 1}
                        onClick={() => moveImage(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        className="text-button"
                        onClick={() => toggleImage(imageId)}
                      >
                        移除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {showImages && (
              <>
                <ErrorNotice error={imageError} />
                <div className="image-grid">
                  {images.map((img) => (
                    <button
                      key={img.id}
                      className={
                        "image-tile " +
                        (doc.image_ids.includes(img.id) ? "selected" : "")
                      }
                      aria-label={
                        "选择图片 " + (img.original_filename || img.id)
                      }
                      aria-pressed={doc.image_ids.includes(img.id)}
                      onClick={() => toggleImage(img.id)}
                    >
                      <ImageThumbnail src={imageUrls[img.id]} alt={img.original_filename || "配图"} />
                    </button>
                  ))}
                </div>
                <div className="pagination">
                  <button
                    className="btn"
                    disabled={imagePage === 1}
                    onClick={() => setImagePage((p) => p - 1)}
                  >
                    上一页
                  </button>
                  <Link className="text-button" to="/images">
                    上传图片
                  </Link>
                  <button
                    className="btn"
                    disabled={imagePage * 12 >= imageTotal}
                    onClick={() => setImagePage((p) => p + 1)}
                  >
                    下一页
                  </button>
                </div>
              </>
            )}
          </div>
          <CardStudio
            key={"cards-" + id}
            title={doc.title}
            content={doc.content}
            imageIds={doc.image_ids}
            imagePreviews={Object.fromEntries(doc.image_ids.map((imageId) => [
              imageId,
              { url: imageUrls[imageId], name: imageNames[imageId] || undefined },
            ]))}
            value={doc.context?.cards}
            identity={editor.identity}
            onChange={(cards) =>
              setDoc((current) => ({
                ...current,
                context: { ...(current.context ?? emptyContext()), cards },
              }))
            }
          />
          <div className="editor-actions">
            <button className="btn" onClick={() => void editor.save()}>
              保存草稿
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                const savedId = await editor.save();
                if (savedId) {
                  await editor.discardNewCache();
                  navigate("/publish?draft=" + savedId);
                }
              }}
            >
              准备发布 →
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
