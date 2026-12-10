import type { ReactNode } from "react";
const dessins: Record<string, ReactNode> = {
  reseau: <><path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16" /></>,
  comparaison: <><path d="M12 3v18M3 5h6v14H3zm12 0h6v14h-6z" /></>,
  travaux: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M7 3v4m10-4v4" /></>,
  rapports: <><path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8m-8 4h6" /></>,
  parametres: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" /><circle cx="16" cy="12" r="2" /><circle cx="10" cy="18" r="2" /></>,
  export: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></>,
};
export default function Icone({ nom }: { nom: string }) {
  return <svg className="platform-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{dessins[nom] ?? dessins.reseau}</svg>;
}
