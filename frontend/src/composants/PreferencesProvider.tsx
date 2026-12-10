import { useState, type ReactNode } from "react";
import { chargerPreferences, ContextePreferences, type Preferences } from "../preferences";

export default function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, modifier] = useState(chargerPreferences);
  const [stockageDisponible, setStockageDisponible] = useState(true);
  function setPreferences(valeurs: Partial<Preferences>) {
    const prochaines = { ...preferences, ...valeurs };
    try {
      localStorage.setItem("htb-preferences-v1", JSON.stringify(prochaines));
      localStorage.setItem("fond-carte", prochaines.fond);
      setStockageDisponible(true);
    } catch { setStockageDisponible(false); }
    modifier(prochaines);
  }
  return <ContextePreferences.Provider value={{ preferences, setPreferences, stockageDisponible }}>{children}</ContextePreferences.Provider>;
}
