import { createContext, useContext } from "react";
import { FONDS, type FondCarte } from "./api";

export type Preferences = { fond: FondCarte; transits: boolean; equipements: boolean; risques: boolean };
export const PREFERENCES_PAR_DEFAUT: Preferences = { fond: "contour", transits: false, equipements: false, risques: true };
const CLE = "htb-preferences-v1";
export function chargerPreferences(): Preferences {
  try {
    const valeur = JSON.parse(localStorage.getItem(CLE) ?? "{}");
    const fond = valeur.fond ?? localStorage.getItem("fond-carte");
    return {
      fond: FONDS.some(f => f.valeur === fond) ? fond : PREFERENCES_PAR_DEFAUT.fond,
      transits: typeof valeur.transits === "boolean" ? valeur.transits : false,
      equipements: typeof valeur.equipements === "boolean" ? valeur.equipements : false,
      risques: typeof valeur.risques === "boolean" ? valeur.risques : true,
    };
  } catch { return { ...PREFERENCES_PAR_DEFAUT }; }
}
export const ContextePreferences = createContext<{
  preferences: Preferences;
  setPreferences: (valeurs: Partial<Preferences>) => void;
  stockageDisponible: boolean;
} | null>(null);

export function usePreferences() {
  const contexte = useContext(ContextePreferences);
  if (!contexte) throw new Error("PreferencesProvider manquant");
  return contexte;
}
