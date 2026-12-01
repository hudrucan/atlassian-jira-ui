import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AdfNode, IssueComment } from "../../types";
import { AgentRunsSection } from "./AgentRunsSection";
import { agentRunTimeline } from "./IssueContext";

/* Shapes follow the Agent run bot's real comments: a heading, "Label: value" lines split by hard
 * breaks, a PR list under "PR(s):", and a test list with ✅/❌ and a failure reason. */

const t = (text: string, href?: string): AdfNode => (href ? { type: "text", text, marks: [{ type: "link", attrs: { href } }] } : { type: "text", text });
const br: AdfNode = { type: "hardBreak" };
const para = (...content: AdfNode[]): AdfNode => ({ type: "paragraph", content });
const heading = (text: string, level = 2): AdfNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
const list = (...items: AdfNode[][]): AdfNode => ({ type: "bulletList", content: items.map((c) => ({ type: "listItem", content: [para(...c)] })) });
const RUN = "https://agents.example/runs/500";

function comment(id: string, created: string, ...content: AdfNode[]): IssueComment {
  return {
    id, created, updated: null, updateAuthor: null, visibility: null, jsdPublic: true, parentId: null,
    author: { accountId: "bot", displayName: "Agent run Bot", avatarUrl: "" },
    bodyAdf: { type: "doc", content },
  };
}

const implemented = (id: string, created: string) => comment(id, created,
  heading("✅ Automated implementation complete"),
  para(t("Ticket: "), t("BAH-1", "https://x/browse/BAH-1"), br, t("Action: automated implementation"), br, t("Agent run: "), t("Run #500", RUN), br, t("PR(s): ")),
  list([t("PR #1234 (frontend)", "https://github.com/acme/frontend/pull/1234")]),
  para(t("Branch: agent/bah-1/run-500/t1"), br, t("Tasks completed: T1")),
  para(t("Implemented automatically by Claude Code — agentRun")),
);

const qaException = comment("q1", "2026-11-30T18:39:26.000+1000",
  heading("Completed with a QA exception"),
  para(t("Run 500 was completed with a QA exception. QA did not pass cleanly, so the results need review.")),
  para(t("Reason: PR is merged, fixed in other Run")),
  para(t("Review the QA results", `${RUN}#qa-review-overview`)),
  heading("Tests (2): 1 passed, 1 failed", 3),
  list([t("✅ Passed — Page fits the viewport")], [t("❌ Failed — Joined labels stay visible — Reason: Behaviour mismatch")]),
);

const comments = [
  implemented("i1", "2026-11-30T16:02:00.000+1000"),
  implemented("i2", "2026-11-30T18:38:00.000+1000"),
  qaException,
  comment("x", "2026-11-30T19:00:00.000+1000", para(t("A human comment, not Agent run"))),
];

describe("Feature: Agent run timeline from the bot's comments", () => {
  it("Given the bot's reports, then they become steps, newest first, with repeats folded and details parsed", () => {
    const [qa, impl] = agentRunTimeline(comments);
    expect(agentRunTimeline(comments)).toHaveLength(2); // the human comment is ignored, the two identical reports fold

    expect(qa).toMatchObject({
      stage: "qa-exception", title: "Completed with a QA exception", reason: "PR is merged, fixed in other Run",
      reviewUrl: `${RUN}#qa-review-overview`, testsHeading: "Tests (2): 1 passed, 1 failed",
    });
    expect(qa.tests).toEqual([
      { ok: true, text: "Page fits the viewport", reason: undefined },
      { ok: false, text: "Joined labels stay visible", reason: "Behaviour mismatch" },
    ]);

    expect(impl).toMatchObject({ stage: "pr-ready", runUrl: RUN, branch: "agent/bah-1/run-500/t1", tasks: "T1", repeats: 2 });
    expect(impl.prs).toEqual([{ href: "https://github.com/acme/frontend/pull/1234", text: "PR #1234 (frontend)" }]);
  });

  it("Given a QA exception, then the latest step is open with its failing test and reason; older steps open on click", async () => {
    const user = userEvent.setup();
    render(<AgentRunsSection comments={comments} />);
    const card = screen.getByTestId("agent-run-card");
    expect(within(card).getByTestId("agent-run-chip")).toHaveTextContent("QA exception");
    expect(within(card).getByRole("link", { name: /Run #500/ })).toHaveAttribute("href", RUN);
    expect(within(card).getByRole("link", { name: /QA results/ })).toHaveAttribute("href", `${RUN}#qa-review-overview`);

    const [latest, older] = within(card).getAllByTestId("agent-run-step");
    expect(within(latest).getByText(/PR is merged, fixed in other Run/)).toBeInTheDocument();
    const tests = within(latest).getByTestId("agent-run-tests"); // failing tests open by default
    expect(tests).toHaveTextContent("Joined labels stay visible — Behaviour mismatch");

    expect(within(older).getByText("×2")).toBeInTheDocument();
    expect(within(older).queryByTestId("agent-run-details")).not.toBeInTheDocument();
    expect(within(within(card).getByTestId("agent-run-prs")).getByRole("link", { name: /PR #1234.*frontend/ })).toBeInTheDocument(); // latest PRs up top
    await user.click(within(older).getByRole("button", { name: /Implementation complete/ }));
    expect(within(older).getByTitle("Copy branch name")).toHaveTextContent("agent/bah-1/run-500/t1");
    expect(within(older).queryByRole("link", { name: /PR #1234/ })).not.toBeInTheDocument(); // not repeated
    expect(within(card).getAllByRole("link", { name: /PR #1234/ })).toHaveLength(1);
  });

  it("Given the latest step is an implementation, then it starts folded (its PRs are at the top)", async () => {
    const user = userEvent.setup();
    render(<AgentRunsSection comments={[implemented("i1", "2026-11-30T16:02:00.000+1000")]} />);
    const [step] = screen.getAllByTestId("agent-run-step");
    expect(within(step).queryByTestId("agent-run-details")).not.toBeInTheDocument();
    await user.click(within(step).getByRole("button", { name: /Implementation complete/ }));
    expect(within(step).getByTitle("Copy branch name")).toBeInTheDocument();
  });

  it("Given no Agent run comments, then nothing is shown", () => {
    const { container } = render(<AgentRunsSection comments={[comment("x", "2026-11-30T19:00:00.000+1000", para(t("hello")))]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
