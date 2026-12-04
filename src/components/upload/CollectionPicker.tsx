"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, FolderPlus } from "lucide-react";
import { cn } from "@/lib/utils";

type Choice = { value: string; label: string; isNew?: boolean };

/**
 * A collection field: pick one of the user's collections from the list, or
 * type a name to make a new one. The list shows every collection until
 * something is typed, then the ones that match, and "New collection …" when
 * none is called exactly that. Name it with a <label htmlFor={id}>.
 */
export function CollectionPicker({
  id,
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The user's collections, by title. */
  options: string[];
  placeholder?: string;
  disabled?: boolean;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  /** Filter the list only once the user types (opening it shows them all). */
  const [typing, setTyping] = useState(false);
  const [active, setActive] = useState(-1);

  const typed = value.replace(/\s+/g, " ").trim();
  const lower = typed.toLowerCase();
  const matches = typing && typed ? options.filter((option) => option.toLowerCase().includes(lower)) : options;
  const exists = options.some((option) => option.toLowerCase() === lower);
  const choices: Choice[] = [
    ...matches.map((option) => ({ value: option, label: option })),
    ...(typed && !exists ? [{ value: typed, label: `New collection “${typed}”`, isNew: true }] : []),
  ];
  const showList = open && !disabled && choices.length > 0;

  const close = () => {
    setOpen(false);
    setTyping(false);
    setActive(-1);
  };
  const pick = (choice: Choice) => {
    onChange(choice.value);
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showList) {
        setOpen(true);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + choices.length) % choices.length);
    } else if (e.key === "Enter") {
      if (!showList) return;
      e.preventDefault();
      if (active >= 0 && choices[active]) pick(choices[active]);
      else close();
    } else if (e.key === "Escape" && showList) {
      // Only the list closes, not the window around it.
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  return (
    <div
      // Its list opens over what's below (photo tiles have layers of their own).
      className={cn("relative", showList && "z-40")}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={50}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setTyping(true);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
        className="w-full bg-transparent border-b border-border pl-0 pr-8 py-2 outline-none focus:border-foreground transition-colors text-base font-medium disabled:opacity-50"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show your collections"
        disabled={disabled}
        // Keeps the keyboard in the field.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (showList) close();
          else {
            setOpen(true);
            inputRef.current?.focus();
          }
        }}
        className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
      >
        <ChevronDown size={16} className={cn("transition-transform", showList && "rotate-180")} aria-hidden />
      </button>
      <ul
        id={listId}
        role="listbox"
        aria-label="Collections"
        hidden={!showList}
        className="absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto overscroll-contain rounded-lg border border-border bg-card py-1 shadow-xl animate-pop-in origin-top"
      >
        {choices.map((choice, index) => (
          <li
            key={`${choice.isNew ? "new" : "old"}-${choice.value}`}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={!choice.isNew && choice.value.toLowerCase() === lower}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => pick(choice)}
            className={cn(
              "flex items-center gap-2 px-3 py-2 text-sm cursor-pointer select-none",
              index === active && "bg-muted",
              choice.isNew ? "font-semibold text-foreground" : "text-foreground/85",
            )}
          >
            {choice.isNew ? (
              <FolderPlus size={14} className="shrink-0 text-muted-foreground" aria-hidden />
            ) : (
              <Check size={14} className={cn("shrink-0", choice.value.toLowerCase() === lower ? "opacity-100" : "opacity-0")} aria-hidden />
            )}
            <span className="truncate">{choice.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
