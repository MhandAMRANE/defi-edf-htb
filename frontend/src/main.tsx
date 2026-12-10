// Point d'entrée : React affiche <App /> dans la page.
// BrowserRouter permet d'avoir plusieurs écrans avec leur propre adresse (/, /comparer, /ligne/3, /importer).
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL} useTransitions={false}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
