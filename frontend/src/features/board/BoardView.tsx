import { useQuery } from "@tanstack/react-query";
import { LoadingSpinner } from "../../components/ui/Feedback";
import { CategoryBoardView } from "./CategoryBoard";
import { JiraBoardView } from "./JiraBoard";
import { API, CACHE_STATIC } from "../../lib/api";
import type { Filters, Issue } from "../../types";

export type BoardViewProps = {
  project: string;
  filters: Filters;
  onIssuesLoaded?: (issues: Issue[]) => void;
  onSelectIssue?: (key: string) => void;
  isOnline?: boolean;
  queueMutation?: (url: string, method: string, body: unknown, desc: string) => Promise<void>;
};

export interface JiraBoardSummary { id: number; name: string; type: string; projectKey: string }

/** A project's own Jira board when it has one; otherwise the generic To Do / In Progress / Done board. */
export function BoardView(props: BoardViewProps) {
  const { project } = props;
  const { data: boards, isLoading } = useQuery({
    queryKey: ["boards", project],
    queryFn: async () => {
      const res = await fetch(`${API}/api/boards?project=${encodeURIComponent(project)}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return ((await res.json()) as { boards: JiraBoardSummary[] }).boards ?? [];
    },
    enabled: !!project,
    staleTime: CACHE_STATIC,
  });

  if (!project) return <CategoryBoardView {...props} />;
  if (isLoading) return <LoadingSpinner message="Loading board…" />;
  if (!boards?.length) return <CategoryBoardView {...props} />;
  return <JiraBoardView {...props} boards={boards} />;
}
