import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { button, findButton, mount, search, snapshot } from "./workspace";

function cards(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    ...search,
    id: crypto.randomUUID(),
    code: "AG-" + (i + 1),
    title: "Record " + (i + 1),
  }));
}

test("a long board renders one range at a time and filtering searches all rows", async () => {
  const writes = vi.fn();
  const user = mount(snapshot(cards(5000)), writes);
  await user.click(await findButton("Board"));
  const lane = within(screen.getByRole("region", { name: "Backlog" }));
  const chooser = lane.getByRole("combobox", { name: "Backlog task range" });
  expect(lane.getAllByRole("button", { name: /^AG-/ })).toHaveLength(50);
  expect(chooser).toHaveDisplayValue("1–50 of 5000");
  await user.click(button("Next 50 in Backlog"));
  expect(chooser).toHaveFocus();
  expect(chooser).toHaveDisplayValue("51–100 of 5000");
  expect(button(/^AG-51 /)).toBeVisible();
  await user.selectOptions(chooser, "99");
  expect(button(/^AG-5000 /)).toBeVisible();
  await user.click(button("Backlog"));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "AG-5000" } });
  expect(button(/^AG-5000 /)).toBeVisible();
  expect(screen.queryByLabelText("Backlog task range")).toBeNull();
  await user.clear(input);
  expect(screen.getByLabelText("Backlog task range")).toHaveDisplayValue("1–50 of 5000");
  expect(writes).not.toHaveBeenCalled();
});

test("moving the last visible card to the next range uses its real neighbor and follows focus", async () => {
  const original = cards(54);
  const reordered = original.slice();
  const task = original[49]!;
  reordered.splice(49, 2, original[50]!, task);
  const writes = vi.fn().mockResolvedValue(snapshot(reordered, "2"));
  const user = mount(snapshot(original), writes);
  await user.click(await findButton("Board"));
  button(/^AG-50 /).focus();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(writes.mock.calls[0]?.[1].action).toMatchObject({
    type: "move",
    id: task.id,
    before: original[51]!.id,
  });
  await waitFor(() => expect(button(/^AG-50 /)).toHaveFocus());
  expect(screen.getByLabelText("Backlog task range")).toHaveDisplayValue("51–54 of 54");
  expect(screen.getByText("AG-50 · Backlog · 51 of 54")).toBeVisible();
});

test("a drop at a range boundary inserts before the next hidden task", async () => {
  const original = cards(102);
  const first = original[50]!;
  const reordered = original.slice();
  reordered.splice(50, 1);
  reordered.splice(99, 0, first);
  const writes = vi.fn().mockResolvedValue(snapshot(reordered, "2"));
  const user = mount(snapshot(original), writes);
  await user.click(await findButton("Board"));
  await user.selectOptions(screen.getByLabelText("Backlog task range"), "1");
  const card = button(/^AG-51 /);
  const lane = screen.getByRole("region", { name: "Backlog" });
  vi.spyOn(lane, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 0, 180, 500));
  const pointer = {
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    button: 0,
    clientX: 65,
    clientY: 80,
  };
  fireEvent.pointerDown(card, pointer);
  fireEvent.pointerMove(card, { ...pointer, clientY: 480 });
  fireEvent.pointerUp(card, { ...pointer, clientY: 480 });
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
  expect(writes.mock.calls[0]?.[1].action).toMatchObject({
    type: "move",
    id: first.id,
    before: original[100]!.id,
  });
  expect(await screen.findByText("AG-51 · Backlog · 100 of 102")).toBeVisible();
});

test("sprint scope keeps selections across ranges and a search", async () => {
  const user = mount(snapshot(cards(101)), vi.fn());
  await user.click(await findButton("Sprint"));
  await user.click(button("Plan sprint"));
  const picker = screen.getByLabelText("Sprint task range");
  await user.click(screen.getByLabelText("Include AG-1 Record 1"));
  await user.selectOptions(picker, "2");
  expect(picker).toHaveDisplayValue("101 of 101");
  await user.click(screen.getByLabelText("Include AG-101 Record 101"));
  await user.selectOptions(picker, "0");
  expect(screen.getByLabelText("Include AG-1 Record 1")).toBeChecked();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "AG-101" } });
  expect(screen.getByLabelText("Include AG-101 Record 101")).toBeChecked();
});
