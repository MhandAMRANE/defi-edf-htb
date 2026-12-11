import {useEffect, useRef, useState} from "react";
import {DomEvent, DomUtil} from "leaflet";
import {useMap} from "react-leaflet";
import type {Geometry} from "geojson";
import {API, erreurAPI} from "../api";
import {couleurTemperature, heureMeteo, PALETTE_TEMPERATURE, temperatureAuPoint, type GrilleTemperature, type Meteo} from "../meteo";
import {useContourHeatmap} from "./useContourHeatmap";
import Icone from "./Icone";
import "./meteo.css";

const attribution='Températures : <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>';
const limites: [[number,number],[number,number]]=[[41.3,8.4],[43.05,9.65]];
const degrade=PALETTE_TEMPERATURE.map(([t,c])=>`rgb(${c.join(" ")}) ${(t+10)*2}%`).join(",");

function ChampTemperature({grille,contour}:{grille:GrilleTemperature|null; contour:GeoJSON.GeoJsonObject|null}) {
  const carte=useMap();
  const toile=useRef<HTMLCanvasElement|null>(null);
  useEffect(()=>{
    const pane=carte.getPane("meteo-temperature") ?? carte.createPane("meteo-temperature");
    pane.style.zIndex="300";pane.style.pointerEvents="none";
    const canvas=document.createElement("canvas");
    canvas.className="temperature-toile leaflet-zoom-hide";
    canvas.setAttribute("aria-hidden","true");
    pane.appendChild(canvas);toile.current=canvas;
    carte.attributionControl?.addAttribution(attribution);
    return ()=>{canvas.remove();toile.current=null;carte.attributionControl?.removeAttribution(attribution);};
  },[carte]);
  useEffect(()=>{
    const canvas=toile.current;
    if(!canvas) return;
    const dessiner=()=>{
      const {x:largeur,y:hauteur}=carte.getSize();
      const ratio=Math.min(window.devicePixelRatio || 1,2);
      canvas.width=Math.ceil(largeur*ratio);canvas.height=Math.ceil(hauteur*ratio);
      canvas.style.width=`${largeur}px`;canvas.style.height=`${hauteur}px`;
      DomUtil.setPosition(canvas,carte.containerPointToLayerPoint([0,0]));
      const ctx=canvas.getContext("2d");
      if(!ctx || !grille || !contour || largeur<=0 || hauteur<=0) return;
      const masque=new Path2D();
      const tracer=(geometry:Geometry)=>{
        if(geometry.type==="GeometryCollection") return geometry.geometries.forEach(tracer);
        const polygones=geometry.type==="MultiPolygon"?geometry.coordinates:geometry.type==="Polygon"?[geometry.coordinates]:[];
        for(const polygone of polygones) for(const anneau of polygone) {
          anneau.forEach(([lon,lat],i)=>{const p=carte.latLngToContainerPoint([lat,lon]);if(!i)masque.moveTo(p.x,p.y);else masque.lineTo(p.x,p.y);});
          masque.closePath();
        }
      };
      const geo=contour as GeoJSON.GeoJSON;
      if(geo.type==="FeatureCollection") geo.features.forEach(f=>{if(f.geometry)tracer(f.geometry);});
      else if(geo.type==="Feature") {if(geo.geometry)tracer(geo.geometry);}
      else tracer(geo);
      const maille=3;
      const champ=document.createElement("canvas");
      champ.width=Math.ceil(largeur/maille);champ.height=Math.ceil(hauteur/maille);
      const pixels=champ.getContext("2d");
      if(!pixels) return;
      const image=pixels.createImageData(champ.width,champ.height);
      for(let y=0;y<champ.height;y++) for(let x=0;x<champ.width;x++) {
        const p=carte.containerPointToLatLng([(x+.5)*maille,(y+.5)*maille]);
        const temperature=temperatureAuPoint(grille,p.lat,p.lng);
        if(temperature===null) continue;
        // Plages de 2 °C : les zones suivent les températures, avec une échelle fixe.
        const couleur=couleurTemperature(Math.round(temperature/2)*2), i=(y*champ.width+x)*4;
        image.data[i]=couleur[0];image.data[i+1]=couleur[1];image.data[i+2]=couleur[2];image.data[i+3]=255;
      }
      pixels.putImageData(image,0,0);
      ctx.scale(ratio,ratio);ctx.clip(masque,"evenodd");
      ctx.imageSmoothingEnabled=true;ctx.drawImage(champ,0,0,largeur,hauteur);
      ctx.strokeStyle="#3c596c";ctx.lineWidth=1;ctx.stroke(masque);
    };
    dessiner();carte.on("moveend zoomend resize viewreset",dessiner);
    return ()=>{carte.off("moveend zoomend resize viewreset",dessiner);};
  },[carte,grille,contour]);
  return null;
}

export default function CarteTemperature() {
  const carte=useMap();
  const contour=useContourHeatmap(true);
  const [revision,setRevision]=useState(0);
  const [etat,setEtat]=useState<{grille:GrilleTemperature|null;erreur:string;chargement:boolean}>({grille:null,erreur:"",chargement:true});
  const legende=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const precedente={centre:carte.getCenter(),zoom:carte.getZoom()};
    const frame=requestAnimationFrame(()=>carte.fitBounds(limites,{padding:[40,45],maxZoom:8.5,animate:false}));
    const element=legende.current;
    if(element) {DomEvent.disableClickPropagation(element);DomEvent.disableScrollPropagation(element);}
    return ()=>{cancelAnimationFrame(frame);if(carte.getPane("mapPane"))carte.setView(precedente.centre,precedente.zoom,{animate:false});};
  },[carte]);
  useEffect(()=>{
    let termine=false;
    let controleur:AbortController;
    async function charger() {
      controleur?.abort();controleur=new AbortController();
      setEtat(ancien=>({...ancien,chargement:true,erreur:""}));
      const limite=setTimeout(()=>controleur.abort(),15000);
      try {
        const r=await fetch(`${API}/meteo/actuelle`,{signal:controleur.signal});
        if(!r.ok) throw new Error(await erreurAPI(r));
        const data=await r.json() as Meteo;
        if(!termine)setEtat({grille:data.grille,erreur:"",chargement:false});
      } catch(e) {if(!termine)setEtat({grille:null,erreur:e instanceof Error && e.name!=="AbortError"?e.message:"Températures indisponibles.",chargement:false});}
      finally {clearTimeout(limite);}
    }
    void charger();
    const timer=setInterval(()=>{if(!document.hidden)void charger();},1800000);
    return ()=>{termine=true;clearInterval(timer);controleur?.abort();};
  },[revision]);
  const erreur=etat.erreur || (contour.erreur?"Contour de la Corse indisponible.":"");
  return <>
    <ChampTemperature grille={etat.grille} contour={contour.contour}/>
    <div className="temperature-legende" ref={legende} role="region" aria-label="Légende des températures météo">
      <div className="temperature-legende-entete"><strong>Température · °C</strong>{etat.grille && <time dateTime={new Date(etat.grille.instant*1000).toISOString()}>{heureMeteo(etat.grille.instant)}</time>}
        <details className="temperature-aide"><summary className="aide-icone" aria-label="Comprendre la carte des températures" title="Aide : températures météo"><Icone nom="aide"/></summary><p>Température de l’air à 2 m, issue des modèles Open-Meteo. Les zones sont interpolées entre les points de la grille, par plages de 2 °C. Bleu : froid ; jaune : doux ; orange et rouge : chaud. L’heure météo est indépendante de la date du réseau. Internet est nécessaire. Les températures sont actualisées toutes les 30 minutes.</p></details>
      </div>
      <div className="temperature-degrade" style={{background:`linear-gradient(90deg,${degrade})`}} aria-hidden="true"/>
      <div className="temperature-reperes" aria-label="Échelle fixe de moins 10 à 40 degrés Celsius">{[-10,0,10,20,30,40].map(t=><span key={t}>{t}°</span>)}</div>
      {(etat.chargement || !contour.contour) && !erreur && <p role="status">Chargement des températures…</p>}
      {erreur && <p role="alert">{erreur} <button type="button" onClick={()=>{contour.reessayer();setRevision(r=>r+1);}}>Réessayer</button></p>}
    </div>
  </>;
}
