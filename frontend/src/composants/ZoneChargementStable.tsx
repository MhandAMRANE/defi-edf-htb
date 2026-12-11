import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "../chargement-stable.css";

// La réponse précédente n'est jamais réutilisée comme donnée du nouveau scénario.
// Seule sa place dans la page est réservée pendant le calcul suivant.
export default function ZoneChargementStable({ busy, children, className = "" }: {
  busy: boolean;
  children: ReactNode;
  className?: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [hauteur, setHauteur] = useState(0);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || busy) return;
    const mesurer = () => {
      const mesure = node.getBoundingClientRect().height;
      if (mesure > 0) setHauteur(Math.ceil(mesure));
    };
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(node);
    return () => observateur.disconnect();
  }, [busy]);
  return <div ref={element} className={`chargement-stable ${className}`} aria-busy={busy || undefined}
    style={busy && hauteur ? { minHeight: hauteur } : undefined}>
    {children}
  </div>;
}
