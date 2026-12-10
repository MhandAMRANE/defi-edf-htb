import { useRef, useState, type ReactNode } from "react";
import { chargerPreferences, ContextePreferences, type Preferences } from "../preferences";

function stockageLisible(): boolean {
  try { localStorage.getItem("htb-preferences-v1"); return true; }
  catch { return false; }
}

export default function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, modifier] = useState(chargerPreferences);
  const courantes = useRef(preferences);
  const [stockageDisponible, setStockageDisponible] = useState(stockageLisible);
  function setPreferences(valeurs: Partial<Preferences>) {
    const prochaines = { ...courantes.current, ...valeurs };
    courantes.current = prochaines;
    modifier(prochaines);
    try {
      localStorage.setItem("htb-preferences-v1", JSON.stringify(prochaines));
      localStorage.setItem("fond-carte", prochaines.fond);
      setStockageDisponible(true);
    } catch { setStockageDisponible(false); }
  }
  return <ContextePreferences.Provider value={{ preferences, setPreferences, stockageDisponible }}>{children}</ContextePreferences.Provider>;
}
