import { createContext, useContext } from "react";
import { creerNomsPostes } from "./libelles-postes";

export const ContexteNomsPostes = createContext(creerNomsPostes([]));
export const useNomsPostes = () => useContext(ContexteNomsPostes);
