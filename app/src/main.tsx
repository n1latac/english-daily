import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initPwa } from "./pwa/register";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/screens.css";
import "./styles/setup.css";
import "./styles/motivation.css";
import "./styles/pwa.css";

initPwa();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
