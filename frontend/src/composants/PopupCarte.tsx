import { useEffect, useRef } from "react";
import { point, type Popup as FenetreLeaflet } from "leaflet";
import { Popup, useMap, type PopupProps } from "react-leaflet";

// Une fenêtre ne pilote pas la caméra : près des limites géographiques, l'autoPan
// de Leaflet et la synchronisation A/B se renverraient le déplacement indéfiniment.
// Le contenu défile dans la carte et seule la fenêtre est décalée si nécessaire.
export default function PopupCarte({ children, maxWidth = 320, ...props }: PopupProps) {
  const carte = useMap();
  const fenetre = useRef<FenetreLeaflet>(null);

  useEffect(() => {
    const instance = fenetre.current;
    if (!instance) return;
    const popup = instance;
    let animation = 0;
    let observation: ResizeObserver | null = null;
    let origine: Element | null = null;

    function recaler() {
      animation = 0;
      if (!popup.isOpen()) return;
      const element = popup.getElement();
      if (!element) return;
      const taille = carte.getSize();
      const piedMeteo = carte.getContainer().querySelector(".temperature-legende")?.getBoundingClientRect().height ?? 0;
      popup.options.maxWidth = Math.max(50, Math.min(maxWidth, taille.x - 64));
      popup.options.minWidth = Math.min(50, popup.options.maxWidth);
      popup.options.maxHeight = Math.max(40, taille.y - piedMeteo - 72);
      popup.options.offset = point(0, 7);
      popup.update();

      const cadre = carte.getContainer().getBoundingClientRect();
      const boite = element.getBoundingClientRect();
      const dx = Math.max(cadre.left + 8 - boite.left, Math.min(0, cadre.right - 8 - boite.right));
      const dy = Math.max(cadre.top + 8 - boite.top, Math.min(0, cadre.bottom - piedMeteo - 8 - boite.bottom));
      const decalee = Math.abs(dx) > 1 || Math.abs(dy) > 1;
      // Une pointe déplacée désignerait un autre ouvrage ; la ligne reste surlignée.
      element.classList.toggle("carte-popup-decalee", decalee);
      if (decalee) {
        popup.options.offset = point(Math.round(dx), Math.round(dy) + 7);
        popup.update();
      }
    }

    function programmer() {
      if (popup.isOpen() && !animation) animation = requestAnimationFrame(recaler);
    }
    function clavier(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || !popup.isOpen() || popup.options.closeOnEscapeKey === false) return;
      event.preventDefault();
      event.stopPropagation();
      popup.close();
      if (origine?.isConnected && (origine instanceof HTMLElement || origine instanceof SVGElement)) origine.focus({ preventScroll: true });
    }
    function ouvrir() {
      origine = document.activeElement;
      carte.getContainer().addEventListener("keydown", clavier);
      observation?.disconnect();
      const contenu = popup.getElement()?.querySelector(".leaflet-popup-content");
      if (contenu) {
        observation = new ResizeObserver(programmer);
        observation.observe(contenu);
      }
      programmer();
    }
    function fermer() {
      carte.getContainer().removeEventListener("keydown", clavier);
      observation?.disconnect();
      if (animation) cancelAnimationFrame(animation);
      animation = 0;
    }
    popup.on("add", ouvrir);
    popup.on("remove", fermer);
    carte.on("resize moveend zoomend", programmer);
    if (popup.isOpen()) ouvrir();
    return () => {
      fermer();
      popup.off("add", ouvrir);
      popup.off("remove", fermer);
      carte.off("resize moveend zoomend", programmer);
    };
  }, [carte, maxWidth]);

  return <Popup {...props} ref={fenetre} maxWidth={maxWidth} autoPan={false} keepInView={false} className={`carte-popup ${props.className ?? ""}`}>{children}</Popup>;
}
