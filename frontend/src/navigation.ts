import { initialiserComparaison } from "./scenario-url.ts";

type Destination = { pathname: string; search: string };

/** Conserve les scénarios partageables lors du passage entre les espaces. */
export function cibleNavigation(pathname: string, search: string): Destination {
  let params = new URLSearchParams(search);
  if (pathname === "/comparaison") {
    for (const cle of ["secours", "st", "se", "sb", "sc", "sd"]) params.delete(cle);
    params = initialiserComparaison(params, params.has("comparer") ? 1 : 7);
  }
  if (pathname === "/") {
    for (const cle of ["b", "fb", "pb", "cb", "rb", "comparer"]) params.delete(cle);
  }
  return { pathname, search: params.size ? `?${params}` : "" };
}

/** Convertit les liens publiés avant la nouvelle navigation. */
export function ancienneDestination(pathname: string, search: string, id?: string): Destination {
  const params = new URLSearchParams(search);
  if (pathname.replace(/\/$/, "").split("/").at(-1) === "importer") {
    params.set("onglet", "import");
    return { pathname: "/travaux", search: `?${params}` };
  }
  const ligneId = id ?? pathname.match(/\/ligne\/(\d+)/)?.[1];
  if (ligneId) {
    params.set("ligne_id", ligneId);
    params.set("historique", "1");
  }
  if (pathname.includes("comparer")) {
    if (params.get("t1")) params.set("a", params.get("t1")!);
    if (params.get("t2")) params.set("b", params.get("t2")!);
    params.delete("t1");
    params.delete("t2");
    if (!params.has("b")) params.set("comparer", "1");
    return cibleNavigation("/comparaison", params.toString());
  }
  return { pathname: "/", search: params.size ? `?${params}` : "" };
}
