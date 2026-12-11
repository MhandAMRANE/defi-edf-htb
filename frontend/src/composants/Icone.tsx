import type { ReactNode } from "react";
const dessins: Record<string, ReactNode> = {
  meteo: <><path d="M6 17a4 4 0 0 1 0-8 6 6 0 0 1 11-2 4.5 4.5 0 1 1 1 9H6" /><path d="m9 19-1 2m6-2-1 2" /></>,
  temperature: <><path d="M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0Z" /><path d="M12 7v11m6-12h3m-3 4h3" /></>,
  vent: <><path d="M3 8h12a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h6a3 3 0 1 1-3 3" /></>,
  fleche: <path d="M4 12h16m-6-6 6 6-6 6" />,
  aide: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 4.1 1.9c-1 .7-1.6 1.1-1.6 2.6m0 3v.1" /></>,
  reseau: <><path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16" /></>,
  comparaison: <><path d="M12 3v18M3 5h6v14H3zm12 0h6v14h-6z" /></>,
  travaux: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M7 3v4m10-4v4" /></>,
  rapports: <><path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8m-8 4h6" /></>,
  parametres: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" /><circle cx="16" cy="12" r="2" /><circle cx="10" cy="18" r="2" /></>,
  export: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></>,
  etat: <><circle cx="12" cy="12" r="8.5" /><path d="m8 12 2.7 2.7L16 9" /></>,
  alimentation: <><path d="M8 3v4m8-4v4M6 7h12v3a6 6 0 0 1-12 0zM12 16v5" /></>,
  transit: <><path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4" /></>,
  distance: <><path d="m3 15 12-12 6 6L9 21zM12 6l3 3m-6 0 2 2m-5 1 3 3" /></>,
  secours: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="m5.6 5.6 3.6 3.6m5.6 5.6 3.6 3.6m0-12.8-3.6 3.6m-5.6 5.6-3.6 3.6" /></>,
  tension: <path d="m14 2-9 12h6l-1 8 9-13h-6z" />,
  poste: <><path d="M3 21h18M5 21V9l7-5 7 5v12M9 10h6m-6 4h6m-6 4h6" /></>,
  reference: <path d="m10 3-3 18m10-18-3 18M4 9h16M3 15h16" />,
  localisation: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  schema: <><rect x="9" y="3" width="6" height="5" rx="1" /><path d="M12 8v4M5 16v-4h14v4" /><rect x="2" y="16" width="6" height="5" rx="1" /><rect x="16" y="16" width="6" height="5" rx="1" /></>,
  annotations: <><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 3v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" /><path d="M7 9h10M7 13h7" /></>,
  historique: <><path d="M3 10a9 9 0 1 1 .8 6M3 5v5h5m4-3v5l3 2" /></>,
  contraintes: <><path d="m10.5 4-8 14a1.7 1.7 0 0 0 1.5 2.5h16a1.7 1.7 0 0 0 1.5-2.5l-8-14a1.7 1.7 0 0 0-3 0Z" /><path d="M12 9v4m0 3v.2" /></>,
  consommation: <path d="M4 3v17h17M8 16v-4m5 4V6m5 10V9" />,
  equipement: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 3v3m6-3v3m-6 12v3m6-3v3M3 9h3m12 0h3M3 15h3m12 0h3" /><rect x="10" y="10" width="4" height="4" rx=".5" /></>,
};
export default function Icone({ nom }: { nom: string }) {
  return <svg className="platform-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{dessins[nom] ?? dessins.reseau}</svg>;
}
