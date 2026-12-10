import { createContext, useContext } from "react";
import { lirePreferences, PREFERENCES_PAR_DEFAUT, type Preferences } from "./preferences-stockage";
export { PREFERENCES_PAR_DEFAUT, type Preferences } from "./preferences-stockage";

export function chargerPreferences(): Preferences {
  try { return lirePreferences(localStorage); }
  catch { return { ...PREFERENCES_PAR_DEFAUT }; }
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
