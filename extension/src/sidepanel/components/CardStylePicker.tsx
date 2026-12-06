import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  CARD_PALETTES,
  CARD_TEMPLATES,
  type CardPalette,
  type CardTemplate,
} from "../lib/cards";

function demoUrl(template: CardTemplate, palette: CardPalette) {
  const name = `${template}-${palette}`;
  return new URL(`../assets/card-styles/${name}.png`, import.meta.url).href;
}

function DemoOptions<T extends string>({ label, options, value, preview, onChange }: {
  label: string;
  options: Record<T, string>;
  value: T;
  preview: (option: T) => string;
  onChange: (option: T) => void;
}) {
  const group = useId();
  const row = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLLabelElement>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(true);

  const syncArrows = useCallback(() => {
    const list = row.current;
    if (!list) return;
    setCanGoBack(list.scrollLeft > 1);
    setCanGoForward(list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
  }, []);

  useEffect(() => {
    if (!row.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncArrows);
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [syncArrows]);

  useLayoutEffect(() => {
    const list = row.current;
    if (!list || !selected.current) return;
    const viewport = list.getBoundingClientRect();
    const card = selected.current.getBoundingClientRect();
    if (card.left < viewport.left) {
      list.scrollLeft += card.left - viewport.left;
    } else if (card.right > viewport.right) {
      list.scrollLeft += card.right - viewport.right;
    }
  }, [value]);

  function move(direction: -1 | 1) {
    const list = row.current;
    list?.scrollBy({ left: direction * list.clientWidth });
  }

  return (
    <fieldset className="card-style-group" aria-labelledby={`${group}-label`}>
      <div className="row between card-style-heading">
        <span className="field-label" id={`${group}-label`}>{label}</span>
        <div className="row">
          <button
            type="button"
            className="icon-button"
            aria-label={`上一组${label}`}
            aria-controls={`${group}-options`}
            disabled={!canGoBack}
            onClick={() => move(-1)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m10 3-5 5 5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`下一组${label}`}
            aria-controls={`${group}-options`}
            disabled={!canGoForward}
            onClick={() => move(1)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
      <div className="card-style-options" id={`${group}-options`} ref={row} onScroll={syncArrows}>
        {(Object.keys(options) as T[]).map((option) => (
          <label className="card-style-option" key={option} ref={option === value ? selected : undefined}>
            <input
              type="radio"
              name={group}
              checked={option === value}
              onChange={() => onChange(option)}
            />
            <img src={preview(option)} alt="" width={360} height={480} />
            <span>{options[option]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function CardStylePicker({ template, palette, onTemplate, onPalette }: {
  template: CardTemplate;
  palette: CardPalette;
  onTemplate: (template: CardTemplate) => void;
  onPalette: (palette: CardPalette) => void;
}) {
  return (
    <div className="stack card-style-picker">
      <DemoOptions
        label="卡片模板"
        options={CARD_TEMPLATES}
        value={template}
        preview={(option) => demoUrl(option, palette)}
        onChange={onTemplate}
      />
      <DemoOptions
        label="卡片配色"
        options={CARD_PALETTES}
        value={palette}
        preview={(option) => demoUrl(template, option)}
        onChange={onPalette}
      />
    </div>
  );
}
