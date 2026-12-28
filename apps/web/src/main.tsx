import { createRoot } from "react-dom/client";
import { App } from "./app/app.js";
import { installBaseLinkFixer } from "./lib/base.js";
import "../../../packages/react/src/table/table.css";
import "./styles/site.css";
import "./styles/site-dark.css";
import "./styles/plugin-surfaces.css";
import "./styles/chart-theme.css";
import "./styles/chart-editor.css";

createRoot(document.getElementById("root")!).render(<App />);
installBaseLinkFixer();
