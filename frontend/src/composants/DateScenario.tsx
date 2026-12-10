import { useId, useLayoutEffect, useRef } from "react";

type Props = { instant: string; libelle: string; afficherLibelle?: boolean; onEdition?: () => void; onValider: (instant: string) => void };

export default function DateScenario({ instant, libelle, afficherLibelle, onEdition, onValider }: Props) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (champ.current && champ.current.value !== instant) champ.current.value = instant;
  }, [instant]);
  return <form className="network-date-form" onSubmit={event => {
    event.preventDefault();
    const valeur = new FormData(event.currentTarget).get("instant");
    if (typeof valeur === "string" && valeur && valeur !== instant) onValider(valeur);
  }}>
    <label htmlFor={id} className={afficherLibelle ? undefined : "platform-sr-only"}>{libelle}</label>
    <div><input ref={champ} id={id} name="instant" type="datetime-local" onFocus={onEdition} required defaultValue={instant} />
      <button type="submit" aria-label={`Appliquer la date · ${libelle}`}>Appliquer</button></div>
  </form>;
}
