import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import LandingPage from "./pages/LandingPage.jsx";
import "./styles.css";

const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
const isAppRoute = currentPath === "/app";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isAppRoute ? <App /> : <LandingPage />}
  </React.StrictMode>,
);
