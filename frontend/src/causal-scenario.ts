import type { Scenario, Selection } from "./api";

export const selectionCausale = (id: string): Selection => id.startsWith("L:") ? { type: "ligne", nom: id.slice(2) } : id && id !== "consommation" ? { type: "equipement", nom: id } : null;

export function couvertureCausale(cible: "A" | "B" | "AB", a: boolean, b?: boolean): boolean {
  return cible === "AB" && b !== undefined ? a && b : cible === "B" && b !== undefined ? b : a;
}

export function appliquerRecours(s: Scenario, ids: string[]): Scenario {
  return {
    ...s,
    fictifs: s.fictifs.filter(f => !ids.includes(f)),
    consignations: s.consignations.filter(c => !ids.includes(c.id)),
    restitues: [...new Set([...(s.restitues ?? []), ...ids])],
  };
}
