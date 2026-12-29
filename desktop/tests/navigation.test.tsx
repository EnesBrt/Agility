import { screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { button, findButton, mount, other, search, snapshot } from "./workspace";

test("skip navigation, traverse the sidebar and activate a page without changing data", async () => {
  const calls = vi.fn();
  const user = mount(snapshot([search]), calls);
  const skip = await findButton("Skip to content");
  await user.tab();
  expect(skip).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  const rail = within(screen.getByRole("navigation", { name: "Workspace" }));
  const home = rail.getByRole("button", { name: "Home" });
  home.focus();
  await user.keyboard("{ArrowUp}");
  expect(button("Keyboard shortcuts")).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(home).toHaveFocus();
  await user.keyboard("{End}{ArrowUp}");
  expect(button("Settings")).toHaveFocus();
  await user.keyboard("{Home}{ArrowDown}{ArrowDown}{ArrowDown}");
  expect(button("Board")).toHaveFocus();
  expect(home).toHaveAttribute("aria-current", "page");
  await user.keyboard("{Enter}");
  expect(button("Board")).toHaveAttribute("aria-current", "page");
  const main = within(screen.getByRole("main", { name: "Board" }));
  expect(main.getByRole("heading", { level: 1, name: "Project board" })).toHaveFocus();
  expect(main.getAllByRole("heading", { level: 2 })).toHaveLength(5);
  expect(document.title).toBe("Board · Agility");
  const card = button(/^AG-1 Search Idea · Normal priority Backlog$/);
  card.focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("dialog")).toHaveAccessibleName("AG-1 · Agility");
  expect(calls).not.toHaveBeenCalled();
});

test("the first project lands on its heading and announces the change in the toolbar", async () => {
  const empty = snapshot([]);
  empty.projects = [];
  const user = mount(empty, vi.fn().mockResolvedValue(snapshot([], "2")));
  await user.click(await findButton("Create project"));
  await user.type(screen.getByLabelText("Project name"), "Agility{Enter}");
  expect(await screen.findByRole("heading", { level: 1, name: "Agility" })).toHaveFocus();
  const status = screen.getByRole("status");
  expect(status).toHaveAttribute("aria-atomic", "true");
  expect(status).toHaveTextContent("Project created.");
  expect(status.closest("header")).not.toBeNull();
});

test("accessible task names follow visible text, including labels, projects and custom columns", async () => {
  const data = snapshot([{ ...other, labels: ["ui", "desktop", "beta"] }]);
  data.projects[0]!.columns[0]!.name = "Ideas";
  const user = mount(data, vi.fn());
  await user.click(await findButton("Board"));
  expect(button(/^AG-2 Export/)).toHaveAccessibleName(/ui.*desktop.*beta.*Idea · Normal priority Ideas/);
  await user.click(button("Backlog"));
  expect(screen.getByRole("heading", { level: 2, name: /Ideas/ })).toBeVisible();
  expect(button(/^AG-2 Export/)).toHaveAccessibleName(/Idea Normal priority, Ideas/);
  await user.keyboard("{Control>}k{/Control}");
  expect(screen.getByRole("searchbox", { name: "Search all tasks" })).toHaveFocus();
  expect(button(/^AG-2 Export/)).toHaveAccessibleName(/Agility · Idea · Normal priority.*Ideas/);
  await user.click(button("Skip to content"));
  expect(screen.getByRole("searchbox", { name: "Search all tasks" })).toHaveFocus();
});
