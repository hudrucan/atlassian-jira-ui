import { useEscapeKey } from "../../lib/hooks";

export function ConfirmDialog({ title, message, confirmLabel, confirmColor, onConfirm, onCancel, isPending }: { title: string; message: string; confirmLabel: string; confirmColor?: string; onConfirm: () => void; onCancel: () => void; isPending?: boolean }) {
  useEscapeKey(onCancel);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="confirm-dialog">
      <div className="w-full max-w-sm rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label={title}>
        <h2 className="text-lg font-bold text-zinc-100 mb-2">{title}</h2>
        <p className="text-sm text-zinc-400 mb-5">{message}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancel</button>
          <button onClick={onConfirm} disabled={isPending} className={`rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 cursor-pointer ${confirmColor || "bg-blue-600 hover:bg-blue-500"}`} data-testid="confirm-action">
            {isPending ? "Processing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
