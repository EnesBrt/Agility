import { screen, waitFor } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import { relevantCommits, type RepositoryView } from "../src/workspace/git";
import { button, findButton, mount, other, search, paused, projectId, snapshot, now } from "./workspace";

const ref = "b".repeat(40),
  branch = "fix/AG-1";
const view: RepositoryView = {
  folder: "/project",
  current: "main",
  branch,
  branches: ["main", branch],
  commits: [
    { id: "a".repeat(40), subject: "AG-10 is unrelated", at: now - 100 },
    { id: ref, subject: "Repair exports", at: now - 120 },
    { id: "c".repeat(40), subject: "[AG-1] Keep order", at: now - 130 },
  ],
};

test("the current task selects exact references, whole codes and new linked branch work", () => {
  const project = snapshot([paused]).projects[0]!;
  const actual = () => relevantCommits(project, paused, view).map((c) => c.subject);
  expect(actual()).toEqual(["[AG-1] Keep order"]);
  project.git.links.push({ kind: "commit", reference: ref, taskId: paused.id });
  expect(actual()).toEqual(["Repair exports", "[AG-1] Keep order"]);
  project.git.links.push({ kind: "branch", reference: branch, taskId: paused.id });
  expect(actual()).toEqual(["Repair exports", "[AG-1] Keep order", "AG-10 is unrelated"]);
  expect(
    relevantCommits(project, paused, { ...view, commits: view.commits.map((c) => ({ ...c, at: 1 })) }),
  ).toHaveLength(2);
});

test("no repository reads before explicit connection, cancel leaves it disconnected", async () => {
  const writes = vi.fn().mockResolvedValue(null);
  const user = mount(snapshot([search]), writes);
  await user.click(await findButton("Journal"));
  await user.click(button("Git"));
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Connect repository"));
  expect(writes).toHaveBeenCalledWith(
    "choose_repository",
    expect.objectContaining({ projectId, disconnect: false }),
  );
  expect(await findButton("Connect repository")).toBeEnabled();
  expect(writes).toHaveBeenCalledTimes(1);
});

test("select a task, link a local branch and commit, and read the references on its card", async () => {
  const home = snapshot([search, other]);
  home.projects[0]!.git.connected = true;
  const saved = structuredClone(home);
  saved.projects[0]!.git.links = [{ taskId: search.id, kind: "branch", reference: branch }];
  const linked = structuredClone(saved);
  linked.projects[0]!.git.links.push({ taskId: search.id, kind: "commit", reference: ref });
  let changes = 0;
  const writes = vi.fn(async (cmd: string) =>
    cmd === "read_repository" ? view : ++changes === 1 ? saved : linked,
  );
  const user = mount(home, writes);
  await user.click(await findButton("Journal"));
  await user.click(button("Git"));
  await user.selectOptions(await screen.findByLabelText("Task"), search.id);
  await user.selectOptions(await screen.findByLabelText("Browse branch"), branch);
  await user.click(await findButton("Link branch " + branch));
  await user.click(await findButton("Link commit " + ref.slice(0, 12)));
  expect(await findButton("Unlink " + ref + " from AG-1")).toBeVisible();
  expect(writes).toHaveBeenCalledWith(
    "task_action",
    expect.objectContaining({
      action: {
        type: "gitLink",
        projectId,
        link: { taskId: search.id, kind: "commit", reference: ref },
        linked: true,
      },
    }),
  );
  await user.click(button("Backlog"));
  await user.click(await findButton(/AG-1.*Search/));
  expect(screen.getByRole("dialog")).toHaveTextContent(branch);
});

test("Home reads relevant local changes and does not block resume when a folder moves", async () => {
  const home = snapshot([paused], "1", paused.id);
  home.projects[0]!.git.connected = true;
  const invoke = vi.fn().mockResolvedValue(view);
  const user = mount(home, invoke);
  expect(await screen.findByText(/Keep order/)).toBeVisible();
  expect(invoke).toHaveBeenCalledWith("read_repository", { projectId, branch: null, taskId: paused.id });
  invoke.mockRejectedValue("invalidRepository");
  await user.click(button("Journal"));
  await user.click(button("Git"));
  await waitFor(() => expect(screen.getByText(/keep working offline/)).toBeVisible());
  expect(button("Change folder")).toBeEnabled();
  await user.click(button("Home"));
  expect(await findButton(/Resume task/)).toBeEnabled();
});
