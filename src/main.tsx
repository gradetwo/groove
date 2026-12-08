import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import "./styles/desktopTokens.css";
import { applyStoredSkin } from "./hooks/useSkin";
import { applyStoredLightPlayer } from "./hooks/useLightPlayer";
import { initPwa } from "./utils/pwa";
import { initIosAudioUnlock } from "./audio/iosAudioUnlock";
(window as unknown as { __grooveLaunchSearch?: string }).__grooveLaunchSearch = window.location.search;
applyStoredSkin();
applyStoredLightPlayer();
initPwa();
initIosAudioUnlock();
import { ErrorBoundary } from "./components/ErrorBoundary";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Groove Lab 系统初始化异常 / Application Init Error">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
