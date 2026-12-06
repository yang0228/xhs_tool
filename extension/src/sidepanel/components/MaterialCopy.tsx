import { useEffect, useRef, useState, type ReactNode } from "react";
import { apiPost, type ApiIdentity } from "../lib/api";
import type { ReadableMaterial } from "../lib/materials";
import { ErrorNotice } from "./UI";

type Copy = { title: string; content: string };

export default function MaterialCopy({ sources, identity, disabled, onAdopt, children }: {
  sources: ReadableMaterial[];
  identity: ApiIdentity;
  disabled: boolean;
  onAdopt: (sources: ReadableMaterial[], copy: Copy, identity: ApiIdentity) => Promise<void>;
  children: ReactNode;
}) {
  const [copy, setCopy] = useState<Copy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [adopting, setAdopting] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const generate = async () => {
    if (pending.current || disabled || adopting) return;
    const materials = sources.map(({ title, content }) => ({ title, content }));
    if (materials.length > 5 || materials.reduce((count, { title, content }) =>
      count + Array.from(title.trim()).length + Array.from(content.trim()).length, 0) > 20_000) {
      setError("最多选择 5 份素材，标题和正文合计不超过 20,000 字。请减少所选素材。");
      return;
    }
    if (!materials.length || materials.some((material) => !material.content.trim())) {
      setError("请选择有正文的素材。");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setGenerating(true);
    setError(null);
    setCopy(null);
    try {
      const result = await apiPost<Copy>("/ai/xhs-copy", { materials }, controller.signal, identity);
      if (typeof result?.title !== "string" || !result.title.trim() ||
          typeof result.content !== "string" || !result.content.trim()) {
        throw new Error("模型未返回完整的标题和正文，请重试。");
      }
      if (!controller.signal.aborted) setCopy(result);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "生成文案失败，请重试。");
    } finally {
      pending.current = null;
      setGenerating(false);
    }
  };

  const adopt = async () => {
    if (!copy || disabled || generating || adopting) return;
    setAdopting(true);
    setError(null);
    try {
      await onAdopt(sources, copy, identity);
    } catch (e) {
      setError(e instanceof Error ? e.message : "带入新草稿失败。");
    } finally {
      setAdopting(false);
    }
  };

  return (
    <div className="stack">
      <div className="row">
        <button className="btn btn-primary" disabled={disabled || generating || adopting} onClick={() => void generate()}>
          {generating ? "正在生成文案…" : "一键生成小红书文案"}
        </button>
        {generating && (
          <button className="text-button" onClick={() => pending.current?.abort()}>
            取消生成
          </button>
        )}
        {children}
      </div>
      <ErrorNotice error={error} />
      {copy && (
        <section className="card stack suggestion" aria-label="小红书文案预览">
          <h3>{copy.title}</h3>
          <p className="note-preview">{copy.content}</p>
          <details>
            <summary>参考素材 · {sources.length}</summary>
            <ul>
              {sources.map((source) => (
                <li key={source.id}>
                  {source.source_url && /^https?:\/\//i.test(source.source_url) ? (
                    <a className="text-button" href={source.source_url} target="_blank" rel="noreferrer">{source.title} ↗</a>
                  ) : source.title}
                </li>
              ))}
            </ul>
          </details>
          <div className="row">
            <button className="btn btn-primary" disabled={disabled || adopting} onClick={() => void adopt()}>
              带入新草稿
            </button>
            <button className="text-button" disabled={adopting} onClick={() => { setCopy(null); setError(null); }}>
              放弃文案
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
