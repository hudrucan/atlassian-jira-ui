import { Suspense, lazy } from "react";
import type { ComponentProps } from "react";
import type { RichTextEditor as Editor } from "./RichTextEditor";

// TipTap/ProseMirror is the largest part of the bundle (~120KB gzip) and only needed once you
// edit a description or write a comment, so it loads on first use instead of with the app.
const LazyEditor = lazy(() => import("./RichTextEditor").then((m) => ({ default: m.RichTextEditor })));

export function RichTextEditor(props: ComponentProps<typeof Editor>) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[120px] items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-xs text-zinc-500" data-testid="editor-loading">
          Loading editor…
        </div>
      }
    >
      <LazyEditor {...props} />
    </Suspense>
  );
}

/** Start downloading the editor early (e.g. when an issue opens) so clicking Edit feels instant. */
export function preloadRichTextEditor() {
  void import("./RichTextEditor");
}
