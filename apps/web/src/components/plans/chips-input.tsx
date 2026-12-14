"use client";

import { useState } from "react";
import { X } from "lucide-react";

/**
 * Type a value and press Enter: it becomes a fixed chip and the field is empty again for the
 * next one. Chips are removed with their ×, not edited in place.
 */
export function ChipsInput({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  label: string;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setText("");
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring">
      {value.map((chip) => (
        <span
          key={chip}
          className="inline-flex items-center gap-0.5 rounded-md border bg-muted py-0.5 pl-2 pr-0.5 text-meta text-foreground"
        >
          {chip}
          <button
            type="button"
            aria-label={`Remove ${chip}`}
            className="-my-0.5 inline-flex size-6 items-center justify-center rounded hover:bg-accent"
            onClick={() => onChange(value.filter((c) => c !== chip))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        aria-label={label}
        placeholder={value.length ? "Add another ↵" : placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        className="h-6 min-w-32 flex-1 bg-transparent px-1 text-body outline-none"
      />
    </div>
  );
}

/** Indicators are stored as one text column, one chip per line. */
export const toChips = (text: string) =>
  text
    .split("\n")
    .map((c) => c.trim())
    .filter(Boolean);
export const fromChips = (chips: string[]) => chips.join("\n");
