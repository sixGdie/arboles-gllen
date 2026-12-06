import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import { Circle, CircleMarker, LayersControl, MapContainer, Marker, Pane, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { Arbol } from '../types';
import { CENTRO, ESTADOS, PRECISION_OK, ZOOM_INICIAL } from '../config';
import { dist, enZona, fmtDist } from '../lib/geo';
import type { Geo } from '../hooks';
import { letraEstado } from './Placa';

const pin = (color: string, letra: string) => L.divIcon({
  className: 'tree-pin',
  html: `<span style="background:${color}">${letra}</span>`,
  iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, -12]
});

const ORDEN_ESTADOS: Arbol['estado'][] = ['Bueno', 'Regular', 'Malo', 'Seco'];
const NOMBRE: Record<Arbol['estado'], [string, string]> = { Bueno: ['bueno', 'buenos'], Regular: ['regular', 'regulares'], Malo: ['malo', 'malos'], Seco: ['seco', 'secos'] };
const estadoDe = new WeakMap<L.Marker, Arbol['estado']>();

/**
 * Grupo de árboles: el número en el centro (neutro) y un anillo con la proporción de cada estado,
 * con los mismos colores que los pines. De lejos se ve qué zonas concentran árboles secos o en mal estado.
 */
function iconoGrupo(cluster: { getAllChildMarkers(): L.Marker[]; getChildCount(): number }) {
  const total = cluster.getChildCount();
  const cuenta: Record<string, number> = {};
  for (const m of cluster.getAllChildMarkers()) {
    const e = estadoDe.get(m) || 'Bueno';
    cuenta[e] = (cuenta[e] || 0) + 1;
  }
  let acum = 0;
  const tramos = ORDEN_ESTADOS.filter(e => cuenta[e]).map(e => {
    const desde = (acum / total) * 100;
    acum += cuenta[e];
    return `${ESTADOS[e]} ${desde.toFixed(2)}% ${((acum / total) * 100).toFixed(2)}%`;
  });
  const tam = total < 10 ? 28 : total < 100 ? 34 : total < 1000 ? 40 : 46;
  const detalle = ORDEN_ESTADOS.filter(e => cuenta[e]).map(e => `${cuenta[e]} ${NOMBRE[e][cuenta[e] === 1 ? 0 : 1]}`).join(', ');
  return L.divIcon({
    className: 'grupo',
    html: `<div class="grupo-anillo" style="width:${tam}px;height:${tam}px;background:conic-gradient(${tramos.join(',')})" title="${total} árboles: ${detalle}"><span>${total}</span></div>`,
    iconSize: [tam, tam],
    iconAnchor: [tam / 2, tam / 2]
  });
}

const pinElegir = L.divIcon({
  className: 'pick-pin',
  html: '<div></div>',
  iconSize: [36, 46], iconAnchor: [18, 46]
});

/** Capa de árboles agrupados: con miles de puntos el mapa sigue fluido */
function CapaArboles({ arboles, geo, onVer, enfocar }: {
  arboles: Arbol[]; geo: Geo; onVer: (id: string) => void; enfocar: { id: string; n: number } | null;
}) {
  const map = useMap();
  const grupo = useRef<MarkerClusterGroup | null>(null);
  const marcadores = useRef(new Map<string, L.Marker>());
  const geoRef = useRef(geo);
  geoRef.current = geo;
  const onVerRef = useRef(onVer);
  onVerRef.current = onVer;

  useEffect(() => {
    const g = new MarkerClusterGroup({
      disableClusteringAtZoom: 18, showCoverageOnHover: false, maxClusterRadius: 50,
      iconCreateFunction: iconoGrupo as never
    });
    // los tipos de markercluster 2.x apuntan a Leaflet 2; en runtime es compatible con 1.9
    const capa = g as unknown as L.Layer;
    map.addLayer(capa);
    grupo.current = g;
    return () => { map.removeLayer(capa); };
  }, [map]);

  useEffect(() => {
    const g = grupo.current!;
    g.clearLayers();
    marcadores.current.clear();
    const lista = arboles.filter(a => a.activo).map(a => {
      const m = L.marker([a.lat, a.lng], { icon: pin(ESTADOS[a.estado] || '#888', letraEstado(a.estado)), title: `${a.id}, ${a.especie}, ${a.estado}` });
      estadoDe.set(m, a.estado);
      m.bindPopup(() => {
        const d = document.createElement('div');
        d.className = 'pop';
        const id = document.createElement('span'); id.className = 'placa chica';
        const clavo = document.createElement('span'); clavo.className = 'clavo';
        id.append(clavo, a.id);
        const esp = document.createElement('div'); esp.className = 'pop-esp'; esp.textContent = a.especie;
        const sub = document.createElement('div'); sub.className = 'muted small';
        const { pos, precision } = geoRef.current;
        const lejos = pos && precision !== null && precision <= PRECISION_OK ? `, a ${fmtDist(dist(pos, [a.lat, a.lng]))} de vos` : '';
        sub.textContent = `Estado ${a.estado.toLowerCase()}${lejos}`;
        const b = document.createElement('button'); b.className = 'btn pri full'; b.textContent = 'Ver ficha';
        b.onclick = () => onVerRef.current(a.id);
        d.append(id, esp, sub, b);
        return d;
      });
      marcadores.current.set(a.id, m);
      return m;
    });
    g.addLayers(lista);
  }, [arboles]);

  useEffect(() => {
    if (!enfocar) return;
    const m = marcadores.current.get(enfocar.id);
    if (m && grupo.current) grupo.current.zoomToShowLayer(m, () => m.openPopup());
  }, [enfocar]);

  return null;
}

/** Punto azul con círculo de precisión; centra el mapa solo si la ubicación es útil */
function CapaYo({ geo, seguir }: { geo: Geo; seguir: boolean }) {
  const map = useMap();
  const centrado = useRef(false);
  const { pos, precision } = geo;
  useEffect(() => {
    if (!pos || precision === null) return;
    const util = enZona(pos[0], pos[1]) && precision <= 200;
    if (!centrado.current && util) {
      centrado.current = true;
      map.setView(pos, Math.max(map.getZoom(), 17));
    } else if (seguir && enZona(pos[0], pos[1])) {
      map.setView(pos, Math.max(map.getZoom(), 18));
    }
  }, [pos, precision, seguir, map]);
  if (!pos || precision === null) return null;
  const buena = precision <= PRECISION_OK;
  // Capa propia por encima de los árboles: el punto azul nunca queda tapado
  return (
    <Pane name="yo" style={{ zIndex: 650, pointerEvents: 'none' }}>
      <Circle center={pos} radius={precision} interactive={false}
        pathOptions={{ color: buena ? '#1B6FB8' : '#B86E00', weight: 1, fillOpacity: 0.1 }} />
      <CircleMarker center={pos} radius={8} interactive={false}
        pathOptions={{ color: '#fff', weight: 3, fillColor: buena ? '#1B6FB8' : '#B86E00', fillOpacity: 1 }} />
    </Pane>
  );
}

function CapaElegir({ pos, onMover }: { pos: [number, number]; onMover: (p: [number, number]) => void }) {
  const map = useMap();
  useEffect(() => { map.setView(pos, Math.max(map.getZoom(), 18)); }, []); // eslint-disable-line
  useMapEvents({ click: e => onMover([e.latlng.lat, e.latlng.lng]) });
  return (
    <Marker position={pos} icon={pinElegir} draggable zIndexOffset={2000}
      eventHandlers={{ dragend: e => { const ll = (e.target as L.Marker).getLatLng(); onMover([ll.lat, ll.lng]); } }} />
  );
}

/**
 * Escala de los pines según el zoom: de lejos un punto chico (ver dónde hay árboles sin tapar el mapa),
 * de cerca el pin completo con la letra del estado (identificar árbol por árbol).
 */
function EscalaPines() {
  const map = useMap();
  useEffect(() => {
    const aplicar = () => {
      const z = map.getZoom();
      map.getContainer().dataset.escala = z <= 15 ? 'lejos' : z <= 17 ? 'medio' : 'cerca';
    };
    aplicar();
    map.on('zoomend', aplicar);
    return () => { map.off('zoomend', aplicar); };
  }, [map]);
  return null;
}

/** Al arrastrar el mapa se corta el seguimiento */
function Arrastre({ onArrastre }: { onArrastre: () => void }) {
  useMapEvents({ dragstart: onArrastre });
  return null;
}

/** Recentrar desde afuera (botón "mi ubicación") */
function Ir({ destino }: { destino: { pos: [number, number]; n: number } | null }) {
  const map = useMap();
  useEffect(() => { if (destino) map.setView(destino.pos, Math.max(map.getZoom(), 18)); }, [destino, map]);
  return null;
}

export function Mapa(props: {
  arboles: Arbol[];
  geo: Geo;
  seguir: boolean;
  onArrastre: () => void;
  onVer: (id: string) => void;
  enfocar: { id: string; n: number } | null;
  irA: { pos: [number, number]; n: number } | null;
  elegir: { pos: [number, number]; onMover: (p: [number, number]) => void } | null;
}) {
  return (
    <MapContainer center={CENTRO} zoom={ZOOM_INICIAL} maxZoom={20} zoomControl={false} className="mapa">
      <LayersControl position="topright">
        <LayersControl.BaseLayer checked name="Calles">
          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={20} maxNativeZoom={19}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
        </LayersControl.BaseLayer>
        <LayersControl.BaseLayer name="Satélite">
          <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={20} maxNativeZoom={19} attribution="Imágenes &copy; Esri" />
        </LayersControl.BaseLayer>
      </LayersControl>
      <CapaArboles arboles={props.arboles} geo={props.geo} onVer={props.onVer} enfocar={props.enfocar} />
      <EscalaPines />
      <CapaYo geo={props.geo} seguir={props.seguir} />
      <Arrastre onArrastre={props.onArrastre} />
      <Ir destino={props.irA} />
      {props.elegir && <CapaElegir pos={props.elegir.pos} onMover={props.elegir.onMover} />}
    </MapContainer>
  );
}
