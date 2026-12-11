export type Isotherme = { valeur: number; segments: [number, number, number, number][] };

/** Marching squares sur le champ réel interpolé, sans tracer dans une cellule inconnue. */
export function isothermes(champ: readonly number[], largeur: number, hauteur: number, seuils: readonly number[]): Isotherme[] {
  return seuils.map(valeur => {
    const segments: Isotherme["segments"] = [];
    for (let y=0;y<hauteur-1;y++) for(let x=0;x<largeur-1;x++) {
      const v=[champ[y*largeur+x],champ[y*largeur+x+1],champ[(y+1)*largeur+x+1],champ[(y+1)*largeur+x]];
      if(v.some(n=>!Number.isFinite(n)))continue;
      const coins=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]];
      const points:number[][]=[];
      for(let i=0;i<4;i++) {
        const j=(i+1)%4;
        if((v[i]>=valeur)===(v[j]>=valeur))continue;
        const t=(valeur-v[i])/(v[j]-v[i]);
        points.push([coins[i][0]+t*(coins[j][0]-coins[i][0]),coins[i][1]+t*(coins[j][1]-coins[i][1])]);
      }
      const ajouter=(a:number,b:number)=>segments.push([points[a][0],points[a][1],points[b][0],points[b][1]]);
      if(points.length===2)ajouter(0,1);
      else if(points.length===4) {
        const centre=v.reduce((a,b)=>a+b)/4;
        if((v[0]>=valeur)===(centre>=valeur)){ajouter(0,1);ajouter(2,3);}
        else{ajouter(0,3);ajouter(1,2);}
      }
    }
    return {valeur,segments};
  });
}
