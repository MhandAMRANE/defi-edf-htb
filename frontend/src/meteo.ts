export type GrilleTemperature = {latitudes:number[]; longitudes:number[]; temperatures:(number|null)[]; instant:number};
export type Meteo = {grille:GrilleTemperature; actualise_le:string};
// Palette météorologique fixe : les couleurs représentent les mêmes degrés à toutes les dates.
export const PALETTE_TEMPERATURE: readonly (readonly [number,readonly [number,number,number]])[] = [
  [-36,[235,20,225]],[-27,[115,0,180]],[-18,[30,15,155]],[-9,[45,145,235]],
  [0,[220,242,241]],[6,[75,185,123]],[12,[214,224,45]],[18,[255,183,0]],
  [24,[255,101,0]],[30,[235,25,0]],[36,[130,0,12]],[42,[190,70,100]],[46,[245,245,245]],[50,[120,120,120]],
];
export function couleurTemperature(temperature:number): readonly number[] {
  if(temperature<=PALETTE_TEMPERATURE[0][0]) return PALETTE_TEMPERATURE[0][1];
  for(let i=1;i<PALETTE_TEMPERATURE.length;i++) {
    const [max,fin]=PALETTE_TEMPERATURE[i], [min,debut]=PALETTE_TEMPERATURE[i-1];
    if(temperature<=max) return debut.map((v,j)=>Math.round(v+(fin[j]-v)*(temperature-min)/(max-min)));
  }
  return PALETTE_TEMPERATURE.at(-1)![1];
}
export function temperatureAuPoint(grille:GrilleTemperature, lat:number, lon:number):number|null {
  const {latitudes:y,longitudes:x,temperatures:v}=grille;
  if(y.length<2 || x.length<2 || lat<y[0] || lat>y.at(-1)! || lon<x[0] || lon>x.at(-1)!) return null;
  const intervalle=(axe:number[],v:number)=>{let a=0,b=axe.length-1;while(b-a>1){const m=(a+b)>>1;if(axe[m]<=v)a=m;else b=m;}return a;};
  const i=intervalle(y,lat),j=intervalle(x,lon),dy=(lat-y[i])/(y[i+1]-y[i]),dx=(lon-x[j])/(x[j+1]-x[j]);
  const coins=[[i,j,(1-dy)*(1-dx)],[i,j+1,(1-dy)*dx],[i+1,j,dy*(1-dx)],[i+1,j+1,dy*dx]];
  let resultat=0;
  for(const [ligne,colonne,poids] of coins) {
    if(poids<1e-10) continue;
    const valeur=v[ligne*x.length+colonne];
    if(valeur==null || !Number.isFinite(valeur)) return null;
    resultat+=valeur*poids;
  }
  return resultat;
}
export const heureMeteo=(instant:number)=>new Date(instant*1000).toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});

export type MeteoHoraire = {
  jour: string; disponible: boolean; source: string | null; source_url?: string; fournisseur?: string; raison: string | null;
  grille: { latitudes: number[]; longitudes: number[]; heures: { instant: number; local: string }[]; temperatures: (number | null)[][] } | null;
};

/** Une image correspond exactement à l'heure civile du scénario ; aucune ancienne heure en secours. */
export function grillePourInstant(meteo: MeteoHoraire | null, instant: string): GrilleTemperature | null {
  if (!meteo?.disponible || !meteo.grille || meteo.jour !== instant.slice(0, 10)) return null;
  const grille = meteo.grille;
  const index = grille.heures.findIndex(h => h.local.slice(0, 13) === instant.slice(0, 13));
  const temperatures = grille.temperatures[index];
  if (index < 0 || !temperatures || temperatures.length !== grille.latitudes.length * grille.longitudes.length
    || !temperatures.some(t => typeof t === "number" && Number.isFinite(t))) return null;
  return { latitudes: grille.latitudes, longitudes: grille.longitudes, temperatures, instant: grille.heures[index].instant };
}
