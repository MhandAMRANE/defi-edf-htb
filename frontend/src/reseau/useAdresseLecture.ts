import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

// Les pas automatiques changent le scénario affiché. La navigation reprend la date
// courante à la pause ou au départ de la page, sans naviguer au milieu de la lecture.
export function useAdresseLecture() {
  const { key, search } = useLocation();
  const [lecture, setLecture] = useState<{ entree: string; recherche: string } | null>(null);
  const recherche = lecture?.entree === key ? lecture.recherche : search;
  const url = useMemo(() => new URLSearchParams(recherche), [recherche]);

  const avancer = useCallback((cote: "a" | "b", instant: string) => {
    setLecture(precedente => {
      const params = new URLSearchParams(precedente?.entree === key ? precedente.recherche : search);
      const ancienInstant = params.get("instant");
      if (ancienInstant && !params.has("a")) params.set("a", ancienInstant.slice(0, 16));
      params.delete("instant");
      params.set(cote, instant);
      return { entree: key, recherche: "?" + params.toString() };
    });
  }, [key, search]);

  const enLecture = recherche !== search;
  const memoriserDepart = useCallback(() => {
    if (enLecture && window.location.search === search) {
      window.history.replaceState(window.history.state, "", window.location.pathname + recherche + window.location.hash);
    }
  }, [enLecture, recherche, search]);

  useEffect(() => {
    if (!enLecture) return;
    window.addEventListener("pagehide", memoriserDepart);
    return () => window.removeEventListener("pagehide", memoriserDepart);
  }, [enLecture, memoriserDepart]);

  return { url, avancer, enLecture, memoriserDepart };
}

export type AdresseLecture = ReturnType<typeof useAdresseLecture>;
