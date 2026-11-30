import { useEffect, useRef } from "react";

/* ── Shortcut Help Overlay ── */

export const SHORTCUTS: { key: string; description: string }[] = [
  { key: "j", description: "Move down in list view" },
  { key: "k", description: "Move up in list view" },
  { key: "Enter", description: "Open highlighted issue" },
  { key: "Escape", description: "Close detail panel / modal" },
  { key: "b", description: "Switch to board view" },
  { key: "i", description: "Switch to list view" },
  { key: "s", description: "Switch to sprint view" },
  { key: "c", description: "Create new issue" },
  { key: "?", description: "Show this help" },
  { key: "Ctrl+K / ⌘K", description: "Open command palette" },
];

export function ShortcutHelpOverlay({ onClose }: { onClose: () => void }) {
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      role="dialog"
      aria-label="Keyboard shortcuts"
    >
      <div className="w-full max-w-md mx-4 rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-3">
          <h2 className="text-sm font-semibold text-zinc-200">Keyboard Shortcuts</h2>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
            aria-label="Close shortcuts help"
          >
            ✕
          </button>
        </div>
        <div className="px-4 py-3 space-y-1">
          {SHORTCUTS.map((s) => (
            <div key={s.key} className="flex items-center justify-between py-1.5">
              <span className="text-sm text-zinc-300">{s.description}</span>
              <kbd className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-400">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
