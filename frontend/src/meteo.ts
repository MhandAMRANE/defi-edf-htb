export type GrilleTemperature = {latitudes:number[]; longitudes:number[]; temperatures:(number|null)[]; instant:number};
export type Meteo = {grille:GrilleTemperature; actualise_le:string};
export const PALETTE_TEMPERATURE: readonly (readonly [number,readonly [number,number,number]])[] = [
  [-10,[36,88,166]], [0,[109,200,235]], [5,[195,237,241]], [10,[255,240,170]],
  [20,[251,152,77]], [30,[223,58,51]], [40,[143,18,55]],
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
  const fy=(lat-y[0])/(y.at(-1)!-y[0])*(y.length-1), fx=(lon-x[0])/(x.at(-1)!-x[0])*(x.length-1);
  const i=Math.min(Math.floor(fy),y.length-2), j=Math.min(Math.floor(fx),x.length-2), dy=fy-i, dx=fx-j;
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
