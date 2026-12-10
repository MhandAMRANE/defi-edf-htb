import { useId } from "react";

type Props = { instant: string; libelle: string; afficherLibelle?: boolean; onValider: (instant: string) => void };

export default function DateScenario({ instant, libelle, afficherLibelle, onValider }: Props) {
  const id = useId();
  return <form className="network-date-form" onSubmit={event => {
    event.preventDefault();
    const valeur = new FormData(event.currentTarget).get("instant");
    if (typeof valeur === "string" && valeur && valeur !== instant) onValider(valeur);
  }}>
    <label htmlFor={id} className={afficherLibelle ? undefined : "platform-sr-only"}>{libelle}</label>
    <div><input key={instant} id={id} name="instant" type="datetime-local" required defaultValue={instant} />
      <button type="submit" aria-label={`Appliquer la date · ${libelle}`}>Appliquer</button></div>
  </form>;
}
