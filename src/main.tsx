import "./lib/storageMigration";
import { MotionConfig } from "framer-motion";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/console.css";
import "./styles/rtl.css";
import "./uiText";
import { initGpuTier } from "./lib/gpuTier";
import { App } from "./App";

import {initializeCursor} from "./components/CursorPreference";

initializeCursor();
initGpuTier();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user"><App /></MotionConfig>
  </StrictMode>
);
