import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { CREATE_FIELD_CLASS } from "./CreateIssueModal";
import { API } from "../../lib/api";
import { useEscapeKey } from "../../lib/hooks";
import type { ProjectMember } from "../../types";

/* ── End Settings Page ───────────────────────────────────────────── */


/* ── Create Project Modal ────────────────────────────────────────── */
export function CreateProjectModal({
  onClose,
  members,
}: {
  onClose: () => void;
  members?: ProjectMember[];
}) {
  useEscapeKey(onClose);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [projectType, setProjectType] = useState("software");
  const [leadAccountId, setLeadAccountId] = useState("");
  const [keyManuallyEdited, setKeyManuallyEdited] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; key?: string }>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const queryClient = useQueryClient();

  // Auto-generate key from name (first letters of each word, uppercase, max 10 chars)
  useEffect(() => {
    if (keyManuallyEdited) return;
    const generated = name
      .split(/\s+/)
      .map((w) => w.charAt(0))
      .join("")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 10);
    setKey(generated);
  }, [name, keyManuallyEdited]);

  const handleSubmit = async () => {
    const newErrors: { name?: string; key?: string } = {};
    if (!name.trim()) newErrors.name = "Project name is required";
    if (!key.trim()) newErrors.key = "Project key is required";
    else if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key.toUpperCase()))
      newErrors.key = "Key must be 2-10 uppercase letters/numbers, starting with a letter";
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await fetch(`${API}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          key: key.toUpperCase(),
          project_type_key: projectType,
          lead_account_id: leadAccountId || null,
          description: description.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to create project");
      }
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create project. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const PROJECT_TYPES = [
    { value: "software", label: "Software" },
    { value: "service_desk", label: "Service Desk" },
    { value: "business", label: "Business" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="relative w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4"
        role="dialog"
        aria-modal="true"
        aria-label="Create project"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-zinc-100">Create Project</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300 cursor-pointer" aria-label="Close">✕</button>
        </div>

        {submitError && (
          <div role="alert" className="mb-3 rounded bg-red-900/40 border border-red-700 px-3 py-2 text-sm text-red-300">{submitError}</div>
        )}

        <div className="space-y-3">
          {/* Project name */}
          <div>
            <label htmlFor="create-project-name" className="block text-sm font-medium text-zinc-300 mb-1">
              Name <span className="text-red-400">*</span>
            </label>
            <input
              id="create-project-name"
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setErrors((prev) => ({ ...prev, name: undefined })); }}
              className={CREATE_FIELD_CLASS}
              placeholder="My Awesome Project"
              autoFocus
            />
            {errors.name && <p className="mt-1 text-xs text-red-400">{errors.name}</p>}
          </div>

          {/* Project key */}
          <div>
            <label htmlFor="create-project-key" className="block text-sm font-medium text-zinc-300 mb-1">
              Key <span className="text-red-400">*</span>
            </label>
            <input
              id="create-project-key"
              type="text"
              value={key}
              onChange={(e) => { setKey(e.target.value.toUpperCase()); setKeyManuallyEdited(true); setErrors((prev) => ({ ...prev, key: undefined })); }}
              className={CREATE_FIELD_CLASS}
              placeholder="MAP"
              maxLength={10}
            />
            <p className="mt-0.5 text-xs text-zinc-500">2-10 uppercase letters/numbers. Auto-generated from name.</p>
            {errors.key && <p className="mt-1 text-xs text-red-400">{errors.key}</p>}
          </div>

          {/* Type + Lead row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="create-project-type" className="block text-sm font-medium text-zinc-300 mb-1">Type</label>
              <select
                id="create-project-type"
                value={projectType}
                onChange={(e) => setProjectType(e.target.value)}
                className={CREATE_FIELD_CLASS}
              >
                {PROJECT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="create-project-lead" className="block text-sm font-medium text-zinc-300 mb-1">Lead</label>
              <SearchableSelect
                id="create-project-lead"
                value={leadAccountId}
                onChange={setLeadAccountId}
                options={(members || []).filter((m) => m.active).map((m) => ({ value: m.accountId, label: m.displayName }))}
                placeholder="Select lead..."
                className="w-full"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label htmlFor="create-project-desc" className="block text-sm font-medium text-zinc-300 mb-1">Description</label>
            <textarea
              id="create-project-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${CREATE_FIELD_CLASS} min-h-[80px] resize-y`}
              placeholder="What is this project about?"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 transition-colors hover:bg-zinc-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Creating..." : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}
