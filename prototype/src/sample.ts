import type { Workspace } from "./workspace";

export function sampleWorkspace(now = Date.now()): Workspace {
  const daysAgo = (days: number) => now - days * 86_400_000;
  return {
    projects: [
      {
        id: "AG",
        name: "Agility",
        goal: "Pick up a development task after a break without losing context.",
        tasks: [
          {
            id: "AG-29",
            title: "Project colors",
            type: "Feature",
            priority: "Normal",
            stage: "Backlog",
            description: "Make projects easy to identify when switching between them.",
          },
          {
            id: "AG-31",
            title: "Quick capture",
            type: "Idea",
            priority: "Low",
            stage: "Backlog",
            description: "Capture an idea with just a title, from any view.",
          },
          {
            id: "AG-21",
            title: "Search",
            type: "Feature",
            priority: "Normal",
            stage: "Ready",
            description: "Find tasks by title or ID within one project.",
          },
          {
            id: "AG-22",
            title: "Export",
            type: "Feature",
            priority: "Low",
            stage: "Ready",
            description: "Export open tasks to Markdown.",
          },
          {
            id: "AG-24",
            title: "Keep cards in order after restart",
            type: "Bug",
            priority: "High",
            stage: "In Progress",
            started: daysAgo(7),
            paused: daysAgo(6),
            description:
              "Save manual ordering for keyboard moves and drag and drop using the same operation.",
            note: {
              result: "Drag order saves. Keyboard moves reset on restart.",
              next: "Move Search above Export, then reopen the board.",
              reference: "",
              saved: daysAgo(6),
            },
          },
          {
            id: "AG-19",
            title: "Restore archived tasks",
            type: "Feature",
            priority: "Low",
            stage: "Testing",
            description:
              "Check that restored tasks appear at the end of Backlog with their notes intact.",
            started: daysAgo(9),
            paused: daysAgo(8),
          },
          {
            id: "AG-12",
            title: "Add dark mode",
            type: "Feature",
            priority: "Normal",
            stage: "Done",
            description: "Follow the system appearance or switch manually in Settings.",
          },
        ],
      },
      {
        id: "BM",
        name: "Bookmarks",
        goal: "Save useful reading in one searchable list.",
        tasks: [
          {
            id: "BM-1",
            title: "Import bookmarks",
            type: "Feature",
            priority: "Normal",
            description: "Read bookmarks exported from a browser.",
            stage: "Ready",
          },
          {
            id: "BM-2",
            title: "Skip duplicate links",
            type: "Bug",
            priority: "High",
            description: "Check for an existing URL before adding a new link.",
            stage: "Backlog",
          },
        ],
      },
    ],
  };
}
