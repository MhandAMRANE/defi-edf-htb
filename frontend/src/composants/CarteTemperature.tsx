import {useEffect, useMemo, useRef, useState} from "react";
import {DomEvent, DomUtil} from "leaflet";
import {useMap} from "react-leaflet";
import type {Geometry} from "geojson";
import {lisible, useChargement} from "../api";
import {couleurTemperature, grillePourInstant, heureMeteo, temperatureAuPoint, type GrilleTemperature, type MeteoHoraire} from "../meteo";
import {useContourHeatmap} from "./useContourHeatmap";
import {isothermes} from "../isothermes";
import {VILLES_METEO} from "../villes-meteo";
import "./meteo.css";

const SOURCE_METEO_FRANCE = "https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires";

function ChampTemperature({grille,contour,locale}:{grille:GrilleTemperature|null; contour:GeoJSON.GeoJsonObject|null; locale:boolean}) {
  const carte=useMap();
  const toile=useRef<HTMLCanvasElement|null>(null);
  useEffect(()=>{
    const pane=carte.getPane("meteo-temperature") ?? carte.createPane("meteo-temperature");
    pane.style.zIndex="300";pane.style.pointerEvents="none";
    const canvas=document.createElement("canvas");canvas.className="temperature-toile leaflet-zoom-hide";
    canvas.setAttribute("aria-hidden","true");pane.appendChild(canvas);toile.current=canvas;
    return ()=>{canvas.remove();toile.current=null;};
  },[carte]);
  useEffect(()=>{
    const attribution = `Températures · <a href="${locale ? SOURCE_METEO_FRANCE : "https://open-meteo.com/"}" target="_blank" rel="noreferrer">${locale ? "Météo-France" : "Open-Meteo"}</a>`;
    carte.attributionControl?.addAttribution(attribution);
    return ()=>{carte.attributionControl?.removeAttribution(attribution);};
  },[carte,locale]);
  useEffect(()=>{
    const canvas=toile.current;
    if(!canvas)return;
    const dessiner=()=>{
      const {x:largeur,y:hauteur}=carte.getSize(),ratio=Math.min(window.devicePixelRatio || 1,2);
      canvas.width=Math.ceil(largeur*ratio);canvas.height=Math.ceil(hauteur*ratio);
      canvas.style.width=`${largeur}px`;canvas.style.height=`${hauteur}px`;
      DomUtil.setPosition(canvas,carte.containerPointToLayerPoint([0,0]));
      const ctx=canvas.getContext("2d");
      if(!ctx || !grille || largeur<=0 || hauteur<=0)return;
      const maille=4,colonnes=Math.ceil(largeur/maille)+1,lignes=Math.ceil(hauteur/maille)+1;
      const champ=document.createElement("canvas");champ.width=colonnes;champ.height=lignes;
      const pixels=champ.getContext("2d");if(!pixels)return;
      const image=pixels.createImageData(colonnes,lignes),valeurs:number[]=[];
      for(let y=0;y<lignes;y++)for(let x=0;x<colonnes;x++){
        const p=carte.containerPointToLatLng([x*maille,y*maille]);
        const t=temperatureAuPoint(grille,p.lat,p.lng);valeurs.push(t??NaN);if(t===null)continue;
        const couleur=couleurTemperature(Math.floor(t)),i=(y*colonnes+x)*4;
        image.data[i]=couleur[0];image.data[i+1]=couleur[1];image.data[i+2]=couleur[2];image.data[i+3]=255;
      }
      pixels.putImageData(image,0,0);ctx.scale(ratio,ratio);
      ctx.imageSmoothingEnabled=true;ctx.drawImage(champ,0,0,colonnes*maille,lignes*maille);
      const contours=isothermes(valeurs,colonnes,lignes,Array.from({length:87},(_,i)=>i-36));
      ctx.strokeStyle="rgba(255,255,255,.62)";ctx.lineWidth=.6;
      for(const iso of contours){ctx.beginPath();for(const [x,y,a,b] of iso.segments){ctx.moveTo(x*maille,y*maille);ctx.lineTo(a*maille,b*maille);}ctx.stroke();}
      // Côtes au-dessus du champ marin et des isothermes.
      if(contour){
        const coast=new Path2D();
        const tracer=(g:Geometry)=>{
          if(g.type==="GeometryCollection")return g.geometries.forEach(tracer);
          const polys=g.type==="MultiPolygon"?g.coordinates:g.type==="Polygon"?[g.coordinates]:[];
          for(const poly of polys)for(const ring of poly){ring.forEach(([lon,lat],i)=>{const p=carte.latLngToContainerPoint([lat,lon]);if(i===0)coast.moveTo(p.x,p.y);else coast.lineTo(p.x,p.y);});coast.closePath();}
        };
        const geo=contour as GeoJSON.GeoJSON;
        if(geo.type==="FeatureCollection")geo.features.forEach(f=>{if(f.geometry)tracer(f.geometry);});else if(geo.type==="Feature"){if(geo.geometry)tracer(geo.geometry);}else tracer(geo);
        ctx.strokeStyle="#161b22";ctx.lineWidth=1.5;ctx.stroke(coast);
      }
      const positions:number[][]=[];ctx.font="10px Arial";ctx.textAlign="center";ctx.textBaseline="middle";
      for(const iso of contours.filter(c=>c.valeur%2===0)){
        let nombre=0;
        for(const [x,y,a,b] of iso.segments){
          const cx=(x+a)/2*maille,cy=(y+b)/2*maille;
          if(cx<35||cx>largeur-35||cy<30||cy>hauteur-35||positions.some(([px,py])=>Math.hypot(px-cx,py-cy)<100))continue;
          ctx.lineWidth=2;ctx.strokeStyle="rgba(255,255,255,.35)";ctx.strokeText(String(iso.valeur),cx,cy);ctx.fillStyle="#202020";ctx.fillText(String(iso.valeur),cx,cy);positions.push([cx,cy]);if(++nombre===3)break;
        }
      }
      const etiquettes:number[][]=[];ctx.font="500 11px Arial";
      for(const ville of VILLES_METEO){
        const p=carte.latLngToContainerPoint([ville.lat,ville.lon]),w=ctx.measureText(ville.nom).width;
        if(p.x<w/2+8||p.x>largeur-w/2-8||p.y<24||p.y>hauteur-35||etiquettes.some(([x,y,l])=>Math.abs(p.y-y)<20&&Math.abs(p.x-x)<(w+l)/2+8))continue;
        ctx.fillStyle="#fff";ctx.strokeStyle="#1a2028";ctx.lineWidth=2.6;ctx.lineJoin="round";
        ctx.strokeText(ville.nom,p.x,p.y-10);ctx.fillText(ville.nom,p.x,p.y-10);
        ctx.beginPath();ctx.arc(p.x,p.y,1.8,0,2*Math.PI);ctx.fill();ctx.stroke();etiquettes.push([p.x,p.y,w]);
      }
      canvas.dataset.isothermes=String(contours.filter(c=>c.segments.length).length);
      canvas.dataset.villes=String(etiquettes.length);
    };
    dessiner();carte.on("moveend zoomend resize viewreset",dessiner);
    return ()=>{carte.off("moveend zoomend resize viewreset",dessiner);};
  },[carte,grille,contour]);
  return null;
}

export default function CarteTemperature({instant}:{instant:string}) {
  const carte=useMap();
  const [reseauVisible,setReseauVisible]=useState(true);
  const contour=useContourHeatmap(true);
  useEffect(()=>{
    const cadre=carte.getContainer().closest(".carte-cadre");
    cadre?.classList.toggle("meteo-avec-reseau",reseauVisible);
    if(!reseauVisible)carte.closePopup();
    return ()=>{cadre?.classList.remove("meteo-avec-reseau");};
  },[carte,reseauVisible]);
  const [revision,setRevision]=useState(0);
  // La requête dépend du jour, pas de l'heure : 24 images partagées pendant la relecture.
  const {donnees,erreur:erreurReseau,chargement}=useChargement<MeteoHoraire>("/meteo/horaire",{jour:instant.slice(0,10),essai:revision});
  const grille=useMemo(()=>grillePourInstant(donnees,instant),[donnees,instant]);
  const locale=donnees?.fournisseur === "meteo_france";
  const controle=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const element=controle.current;
    if(element) {DomEvent.disableClickPropagation(element);DomEvent.disableScrollPropagation(element);}
  },[]);
  const erreur=erreurReseau || (contour.erreur?"Contour de la Corse indisponible.":"");
  const indisponible=!chargement && !erreur && (!donnees?.disponible || !grille);
  const observationAbsente=locale && donnees?.disponible && !grille;
  return <>
    <ChampTemperature grille={grille} contour={contour.contour} locale={locale}/>
    <div className="temperature-controle" ref={controle} role="region" aria-label="Commandes de la carte météo" aria-busy={chargement}>
      <details className="temperature-options">
        <summary>Météo</summary>
        <div className="temperature-options-contenu">
          <p className="temperature-instant"><strong>Température · °C</strong><time dateTime={grille ? new Date(grille.instant*1000).toISOString() : instant}>{grille ? heureMeteo(grille.instant) : lisible(instant)}</time></p>
          <div className="temperature-outils"><label><input type="checkbox" checked={reseauVisible} onChange={e=>setReseauVisible(e.target.checked)}/> Tracé HTB</label><button type="button" onClick={()=>carte.fitBounds([[41.3,8.47],[43.08,9.63]],{padding:[30,30],maxZoom:9,animate:false})}>Vue Corse</button></div>
          {grille && <p className="temperature-source">{donnees?.source} · <a href={locale ? SOURCE_METEO_FRANCE : "https://open-meteo.com/"} target="_blank" rel="noreferrer">{locale ? "Archive locale" : "Open-Meteo"}</a></p>}
          <details className="temperature-aide"><summary>Sources et méthode</summary><p>{locale ? "Observations horaires Météo-France de Corse, conservées localement. Température et rafales sont interpolées depuis les quatre stations renseignées les plus proches à moins de 100 km. Le temps présent suit la station renseignée la plus proche. La carte, les secours et les créneaux utilisent cette même grille. Les zones et heures sans observation restent inconnues." : "Température de l’air à 2 m fournie par Open-Meteo. Archives ICON-EU à partir de novembre 2022, ERA5 avant cette date et prévisions à court terme. La carte suit l’heure de chaque scénario. Les dates au-delà de l’horizon de prévision restent sans météo."}</p></details>
        </div>
      </details>
      {(chargement || !contour.contour) && !erreur && !indisponible && <p className="temperature-etat" role="status">Chargement météo du {lisible(instant)}…</p>}
      {indisponible && <p className="temperature-etat" role="status">{observationAbsente ? `Aucune observation disponible le ${lisible(instant)} dans l’archive Météo-France. Choisissez une autre heure dans Relecture.` : donnees?.raison || "Aucune température disponible pour cette heure."}</p>}
      {(erreur || (indisponible && !observationAbsente)) && <p className="temperature-etat">{erreur && <span role="alert">{erreur} </span>}<button type="button" onClick={()=>{contour.reessayer();setRevision(r=>r+1);}}>Réessayer</button></p>}
    </div>
  </>;
}
