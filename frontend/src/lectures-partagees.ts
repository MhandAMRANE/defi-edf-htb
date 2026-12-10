export function cleRequete(chemin: string, params: Record<string, string | number>, revision: number) {
  const valeurs = Object.fromEntries(Object.keys(params).sort().map(nom => [nom, params[nom]]));
  return JSON.stringify([chemin, valeurs, revision]);
}

type Lecture<T> = { controleur: AbortController; reponse: Promise<T>; lecteurs: number };

/** Partage uniquement les lectures en vol. Chaque abonné conserve son propre signal. */
export function creerLecturesPartagees<T>(charger: (cle: string, signal: AbortSignal) => Promise<T>) {
  const actives = new Map<string, Lecture<T>>();
  return (cle: string) => {
    let lecture = actives.get(cle);
    if (!lecture) {
      const controleur = new AbortController();
      const reponse = charger(cle, controleur.signal).finally(() => {
        if (actives.get(cle)?.controleur === controleur) actives.delete(cle);
      });
      lecture = { controleur, reponse, lecteurs: 0 };
      actives.set(cle, lecture);
    }

    const partagee = lecture;
    const abonne = new AbortController();
    partagee.lecteurs++;
    function quitter() {
      if (abonne.signal.aborted) return;
      abonne.abort();
      partagee.lecteurs--;
      if (partagee.lecteurs === 0 && actives.get(cle) === partagee) {
        actives.delete(cle);
        partagee.controleur.abort();
      }
    }
    return { reponse: partagee.reponse, signal: abonne.signal, quitter };
  };
}
