import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import { Circle, CircleMarker, LayersControl, MapContainer, Marker, Pane, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { Arbol, ArbolLigero, Caja, Grupo } from '../types';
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
  const cuenta: Record<string, number> = {};
  for (const m of cluster.getAllChildMarkers()) {
    const e = estadoDe.get(m) || 'Bueno';
    cuenta[e] = (cuenta[e] || 0) + 1;
  }
  return dibujarGrupo(cluster.getChildCount(), cuenta);
}

/** Mismo dibujo para los grupos que arma el mapa (de cerca) y los que calcula el servidor (de lejos) */
function dibujarGrupo(total: number, cuenta: Record<string, number>) {
  let acum = 0;
  const tramos = ORDEN_ESTADOS.filter(e => cuenta[e]).map(e => {
    const desde = (acum / total) * 100;
    acum += cuenta[e];
    return `${ESTADOS[e]} ${desde.toFixed(2)}% ${((acum / total) * 100).toFixed(2)}%`;
  });
  const tam = total < 10 ? 28 : total < 100 ? 34 : total < 1000 ? 40 : 46;
  const detalle = ORDEN_ESTADOS.filter(e => cuenta[e]).map(e => `${cuenta[e]} ${NOMBRE[e][cuenta[e] === 1 ? 0 : 1]}`).join(', ');
  const texto = total >= 10000 ? `${Math.round(total / 1000)}k` : total >= 1000 ? `${(total / 1000).toFixed(1).replace('.', ',')}k` : String(total);
  return L.divIcon({
    className: 'grupo',
    html: `<div class="grupo-anillo" style="width:${tam}px;height:${tam}px;background:conic-gradient(${tramos.join(',')})" title="${total} árboles: ${detalle}"><span>${texto}</span></div>`,
    iconSize: [tam, tam],
    iconAnchor: [tam / 2, tam / 2]
  });
}

/** Si cambia algo de lo que muestra el pin o el globito, el marcador se rehace */
const firma = (a: ArbolLigero) => `${a.estado}|${a.especie}|${a.lat}|${a.lng}`;

const pinElegir = L.divIcon({
  className: 'pick-pin',
  html: '<div></div>',
  iconSize: [36, 46], iconAnchor: [18, 46]
});

/**
 * Árboles de la zona visible. De cerca llegan árboles sueltos (el mapa los agrupa si están muy juntos);
 * de lejos llegan grupos ya calculados por el servidor.
 */
function CapaArboles({ arboles, grupos, geo, onVer, enfocar }: {
  arboles: ArbolLigero[]; grupos: Grupo[]; geo: Geo; onVer: (id: string) => void;
  enfocar: { id: string; lat: number; lng: number; n: number } | null;
}) {
  const map = useMap();
  const cluster = useRef<MarkerClusterGroup | null>(null);
  const capaGrupos = useRef<L.LayerGroup | null>(null);
  const marcadores = useRef(new Map<string, L.Marker>());
  const pendiente = useRef<string | null>(null);
  const geoRef = useRef(geo);
  geoRef.current = geo;
  const onVerRef = useRef(onVer);
  onVerRef.current = onVer;

  const abrir = (id: string) => {
    const m = marcadores.current.get(id);
    if (!m || !cluster.current) return false;
    cluster.current.zoomToShowLayer(m, () => m.openPopup());
    return true;
  };

  useEffect(() => {
    const g = new MarkerClusterGroup({
      disableClusteringAtZoom: 18, showCoverageOnHover: false, maxClusterRadius: 50,
      iconCreateFunction: iconoGrupo as never
    });
    // los tipos de markercluster 2.x apuntan a Leaflet 2; en runtime es compatible con 1.9
    const capa = g as unknown as L.Layer;
    map.addLayer(capa);
    cluster.current = g;
    const lg = L.layerGroup().addTo(map);
    capaGrupos.current = lg;
    return () => { map.removeLayer(capa); map.removeLayer(lg); };
  }, [map]);

  // Al moverse el mapa llega la zona nueva: se agregan los árboles nuevos y se sacan los que quedaron afuera.
  // Los que siguen visibles no se tocan, así un globito abierto no se cierra por mover un poco el mapa.
  const firmas = useRef(new Map<string, string>());
  useEffect(() => {
    const g = cluster.current!;
    const nuevos = new Map(arboles.map(a => [a.id, a]));
    const quitar: L.Marker[] = [];
    for (const [id, m] of marcadores.current) {
      const a = nuevos.get(id);
      if (!a || firmas.current.get(id) !== firma(a)) { quitar.push(m); marcadores.current.delete(id); firmas.current.delete(id); }
    }
    if (quitar.length) g.removeLayers(quitar);
    const agregar = arboles.filter(a => !marcadores.current.has(a.id)).map(a => {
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
      firmas.current.set(a.id, firma(a));
      return m;
    });
    if (agregar.length) g.addLayers(agregar);
    // si se pidió ir a un árbol, se abre su globito apenas llega en la zona nueva
    if (pendiente.current && abrir(pendiente.current)) pendiente.current = null;
  }, [arboles]); // eslint-disable-line

  useEffect(() => {
    const lg = capaGrupos.current!;
    lg.clearLayers();
    for (const gr of grupos) {
      const m = L.marker([gr.lat, gr.lng], { icon: dibujarGrupo(gr.total, { Bueno: gr.Bueno, Regular: gr.Regular, Malo: gr.Malo, Seco: gr.Seco }), keyboard: true, title: `${gr.total} árboles` });
      m.on('click', () => map.setView([gr.lat, gr.lng], Math.min(map.getZoom() + 2, 18)));
      lg.addLayer(m);
    }
  }, [grupos, map]);

  useEffect(() => {
    if (!enfocar) return;
    if (!abrir(enfocar.id)) {
      pendiente.current = enfocar.id;
      map.setView([enfocar.lat, enfocar.lng], 19);
    }
  }, [enfocar]); // eslint-disable-line

  return null;
}

/**
 * Avisa qué zona se está mirando (con margen, para no recargar por cada pequeño movimiento).
 * El listener se engancha una sola vez: si se re-enganchara en cada render, un movimiento hecho
 * durante ese instante (por ejemplo al ir a un árbol buscado) se perdería y la zona no se recargaría.
 */
function Vista({ onVista }: { onVista: (caja: Caja, zoom: number) => void }) {
  const map = useMap();
  const onVistaRef = useRef(onVista);
  onVistaRef.current = onVista;
  useEffect(() => {
    let timer = 0;
    const avisar = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const b = map.getBounds().pad(0.25);
        onVistaRef.current({ minLat: b.getSouth(), minLng: b.getWest(), maxLat: b.getNorth(), maxLng: b.getEast() }, map.getZoom());
      }, 200);
    };
    map.whenReady(avisar);
    map.on('moveend', avisar);
    return () => { clearTimeout(timer); map.off('moveend', avisar); };
  }, [map]);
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
  const map = useMap();
  const ref = useRef(onArrastre);
  ref.current = onArrastre;
  useEffect(() => {
    const f = () => ref.current();
    map.on('dragstart', f);
    return () => { map.off('dragstart', f); };
  }, [map]);
  return null;
}

/** Recentrar desde afuera (botón "mi ubicación") */
function Ir({ destino }: { destino: { pos: [number, number]; n: number } | null }) {
  const map = useMap();
  useEffect(() => { if (destino) map.setView(destino.pos, Math.max(map.getZoom(), 18)); }, [destino, map]);
  return null;
}

export function Mapa(props: {
  arboles: ArbolLigero[];
  grupos: Grupo[];
  onVista: (caja: Caja, zoom: number) => void;
  geo: Geo;
  seguir: boolean;
  onArrastre: () => void;
  onVer: (id: string) => void;
  enfocar: { id: string; lat: number; lng: number; n: number } | null;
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
      <CapaArboles arboles={props.arboles} grupos={props.grupos} geo={props.geo} onVer={props.onVer} enfocar={props.enfocar} />
      <Vista onVista={props.onVista} />
      <EscalaPines />
      <CapaYo geo={props.geo} seguir={props.seguir} />
      <Arrastre onArrastre={props.onArrastre} />
      <Ir destino={props.irA} />
      {props.elegir && <CapaElegir pos={props.elegir.pos} onMover={props.elegir.onMover} />}
    </MapContainer>
  );
}
