import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { followLanguage } from "./i18n";

// Test bridge for the local E2E suite. Vite resolves MODE at build time, so
// this import is dropped from every build except `pnpm e2e:build`.
if (import.meta.env.MODE === "e2e") void import("@wdio/tauri-plugin");

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
// After the language is known, so the window doesn't flash in English.
void followLanguage()
  .catch(console.error)
  .then(() =>
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    ),
  );
