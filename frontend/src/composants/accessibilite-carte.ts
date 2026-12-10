import type { LeafletEventHandlerFnMap, Path } from "leaflet";

/** Les tracés SVG Leaflet utilisent les mêmes actions au clavier et à la souris. */
export function clavierOuvrage(libelle: string): LeafletEventHandlerFnMap {
  return {
    add: ({ target }) => {
      const element = (target as Path).getElement() as SVGElement | undefined;
      if (!element) return;
      element.setAttribute("tabindex", "0");
      element.setAttribute("role", "button");
      element.setAttribute("aria-label", libelle);
      element.setAttribute("data-carte-ouvrage", "true");
    },
    keydown: ({ originalEvent, target }) => {
      if (originalEvent.key !== "Enter" && originalEvent.key !== " ") return;
      originalEvent.preventDefault();
      originalEvent.stopPropagation();
      target.fire("click");
    },
  };
}
