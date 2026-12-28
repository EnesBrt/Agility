import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/roboto";
import "@fontsource-variable/source-serif-4/standard.css";
import { App } from "./App";
import "./styles.css";
import "./features/workflow.css";
import "./features/checks.css";
import "./features/sprint.css";
import "./features/search.css";
import "./features/planning.css";
import "./features/dependencies.css";
import "./features/columns.css";
import "./features/product.css";
import "./features/insights.css";
import "./features/journal.css";
import "./features/git.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
