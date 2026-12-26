import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Test bridge for the local E2E suite. Vite resolves MODE at build time, so
// this import is dropped from every build except `pnpm e2e:build`.
if (import.meta.env.MODE === "e2e") void import("@wdio/tauri-plugin");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
