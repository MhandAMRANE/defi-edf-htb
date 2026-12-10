import type { Periode } from "./api";

const heure = 3_600_000;
const civil = (iso: string) => Date.parse(iso + "Z");

/** Six heures au maximum, dans la couverture continue du scénario. */
export function prochainInstantLecture(instant: string, periode: Periode | null): string | null {
  const maintenant = civil(instant);
  if (!periode || !Number.isFinite(maintenant)) return null;
  const plages = [periode.historique, periode.prevision].filter(plage => plage != null);
  if (!plages.length && periode.debut && periode.fin) plages.push({ debut: periode.debut, fin: periode.fin });
  let fin = maintenant;
  for (const plage of plages.sort((a, b) => civil(a.debut) - civil(b.debut))) {
    if (civil(plage.debut) <= fin) fin = Math.max(fin, civil(plage.fin));
  }
  const dernierCreneau = Math.floor((fin - 1) / heure) * heure;
  const prochain = Math.min(maintenant + 6 * heure, dernierCreneau);
  return prochain > maintenant ? new Date(prochain).toISOString().slice(0, 16) : null;
}

/** S’arrêter à un changement connu même lorsqu’il se produit entre deux pas de six heures. */
export function arretIntermediaire(pas: string | null, changement?: number): string | null {
  if (!pas || changement === undefined || changement >= civil(pas)) return pas;
  return new Date(Math.ceil(changement / 60_000) * 60_000).toISOString().slice(0, 16);
}

/** Un seul chargement à la fois. La date affichée n’avance qu’à sa résolution. */
export function programmerLecture(
  preparer: (signal: AbortSignal) => Promise<void>, avancer: () => void,
  echec: (raison: unknown) => void, signalerAttente?: () => void,
) {
  const controleur = new AbortController();
  const minuterie = setTimeout(async () => {
    const attente = setTimeout(() => signalerAttente?.(), 1200);
    const limite = setTimeout(() => {
      controleur.abort();
      echec(new Error("Le serveur n’a pas répondu en 15 secondes. Relancez la lecture pour réessayer."));
    }, 15_000);
    const nettoyer = () => { clearTimeout(attente); clearTimeout(limite); };
    controleur.signal.addEventListener("abort", nettoyer, { once: true });
    try {
      await preparer(controleur.signal);
      if (!controleur.signal.aborted) avancer();
    } catch (raison) {
      if (!controleur.signal.aborted) echec(raison);
    } finally {
      nettoyer();
      controleur.signal.removeEventListener("abort", nettoyer);
    }
  }, 1000);
  return () => {
    clearTimeout(minuterie);
    controleur.abort();
  };
}
