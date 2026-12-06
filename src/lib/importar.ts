import Papa from 'papaparse';
import { kml } from '@tmcw/togeojson';
import type { ArbolInput, Estado } from '../types';
import { convertir, type Sistema } from './coords';
import { enZona } from './geo';

export interface Tabla {
  columnas: string[];
  filas: Record<string, unknown>[];
  /** Elementos del archivo que no son puntos (líneas o áreas de My Maps): no se importan */
  ignorados?: number;
}

/** Campos destino del importador */
export const DESTINOS = ['id', 'codigo_municipal', 'especie', 'estado', 'distrito', 'altura_m', 'dap_cm', 'fecha_plantacion', 'direccion', 'observaciones',
  'riego', 'implantacion', 'dist_acequia_m', 'dist_linea_municipal_m', 'fecha_relevamiento', 'lat', 'lng'] as const;
export type Destino = typeof DESTINOS[number];
export type Mapeo = Partial<Record<Destino, string>>;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// El orden importa: se toma la primera columna que coincida (ej. "Taxonomía" antes que el nombre del punto)
const SINONIMOS: Record<Destino, string[]> = {
  id: ['id', 'id_arbol', 'arbol', 'nro_arbol'],
  codigo_municipal: ['codigo_municipal', 'id_sitio', 'idsitio', 'cod_municipal', 'id_municipal', 'codigo_sitio', 'codigo', 'cod', 'nro', 'numero'],
  especie: ['especie', 'taxonomia', 'nombre_comun', 'nombre_cientifico', 'species', 'nombre', 'name', 'title', 'titulo', 'tipo'],
  estado: ['estado', 'condicion', 'estado_sanitario', 'state'],
  distrito: ['distrito', 'barrio', 'zona'],
  altura_m: ['altura_m', 'altura', 'altura_total', 'alto', 'height'],
  dap_cm: ['dap_cm', 'dap', 'diametro', 'diametro_cm'],
  fecha_plantacion: ['fecha_plantacion', 'plantacion', 'fecha_de_plantacion'],
  direccion: ['direccion', 'domicilio', 'calle', 'ubicacion', 'referencia'],
  observaciones: ['observaciones', 'obs', 'notas', 'comentarios', 'description', 'descripcion'],
  riego: ['riego', 'tecnologia_de_riego', 'tecnologia_riego', 'tipo_de_riego', 'tipo_riego'],
  implantacion: ['implantacion', 'altura_implante', 'implante', 'lugar_de_implante'],
  dist_acequia_m: ['dist_acequia_m', 'distancia_acequia', 'distancia_a_acequia', 'dist_acequia'],
  dist_linea_municipal_m: ['dist_linea_municipal_m', 'distancia_linea_municipal', 'distancia_a_linea_municipal', 'dist_linea_municipal'],
  fecha_relevamiento: ['fecha_relevamiento', 'fecha_de_relevamiento', 'fecha_alta', 'fecha'],
  lat: ['lat', 'latitud', 'latitude', 'y', 'coord_y', 'norte', 'northing'],
  lng: ['lng', 'lon', 'long', 'longitud', 'longitude', 'x', 'coord_x', 'este', 'easting']
};

/** Columnas que nunca van a "otros datos": son coordenadas repetidas o texto generado */
const NO_EXTRA = new Set(['lat', 'lng', 'latitud', 'longitud', 'latitude', 'longitude', 'x', 'y', 'coord_x', 'coord_y', 'description', 'descripcion', 'name', 'title']);

export function detectarMapeo(columnas: string[]): Mapeo {
  const m: Mapeo = {};
  const usadas = new Set<string>();
  for (const d of DESTINOS) {
    for (const sin of SINONIMOS[d]) {
      const c = columnas.find(col => !usadas.has(col) && norm(col) === sin);
      if (c) { m[d] = c; usadas.add(c); break; }
    }
  }
  return m;
}

/** Lee CSV, Excel, KML o GeoJSON y devuelve una tabla plana */
export async function leerArchivo(file: File): Promise<Tabla> {
  return unificarColumnas(await leerCrudo(file));
}

/** Columnas que solo difieren en acentos, mayúsculas o espacios se tratan como una sola */
function unificarColumnas(t: Tabla): Tabla {
  const canon = new Map<string, string>();
  for (const c of t.columnas) if (!canon.has(norm(c))) canon.set(norm(c), c);
  const filas = t.filas.map(f => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) {
      const destino = canon.get(norm(k)) ?? k;
      if (o[destino] === undefined || o[destino] === null || o[destino] === '') o[destino] = v;
    }
    return o;
  });
  return { ...t, columnas: [...canon.values()], filas };
}

async function leerCrudo(file: File): Promise<Tabla> {
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (ext === 'csv' || ext === 'txt') {
    const texto = await leerTexto(file);
    const r = Papa.parse<Record<string, unknown>>(texto, { header: true, skipEmptyLines: 'greedy', transformHeader: h => h.trim() });
    return { columnas: r.meta.fields || [], filas: r.data };
  }
  if (ext === 'xlsx') {
    const { readSheet } = await import('read-excel-file/browser');
    const datos = await readSheet(file);
    const [enc = [], ...resto] = datos;
    const columnas = enc.map((c, i) => (c === null || c === '' ? `Columna ${i + 1}` : String(c).trim()));
    const filas = resto
      .filter(f => f.some(c => c !== null && c !== ''))
      .map(f => Object.fromEntries(columnas.map((c, i) => [c, f[i] instanceof Date ? (f[i] as Date).toISOString().slice(0, 10) : f[i]])));
    return { columnas, filas };
  }
  if (ext === 'kml' || ext === 'kmz' || ext === 'geojson' || ext === 'json') {
    type Feature = { geometry?: { type: string; coordinates: number[] } | null; properties?: Record<string, unknown> | null };
    let fc: { features?: Feature[] };
    if (ext === 'kml' || ext === 'kmz') {
      const xml = ext === 'kmz' ? await kmlDeKmz(file) : await leerTexto(file);
      fc = kml(new DOMParser().parseFromString(xml, 'text/xml')) as typeof fc;
    } else {
      try { fc = JSON.parse(await leerTexto(file)); }
      catch { throw new Error('El archivo .json no es un GeoJSON válido'); }
    }
    const todos = fc.features || [];
    const puntos = todos.filter(f => f.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates));
    const filas = puntos.map(f => {
      const props = { ...(f.properties || {}) };
      // Google Earth / My Maps a veces guardan la descripción como { "@type": "html", value: "..." }
      const desc = props.description as { value?: unknown } | undefined;
      if (desc && typeof desc === 'object' && 'value' in desc) props.description = String(desc.value ?? '');
      const p = aplanar(props);
      // Propiedades de estilo que agregan Google My Maps / Google Earth: no son datos
      for (const k of Object.keys(p)) if (/^(styleUrl|styleHash|styleMapHash|icon|icon-.*|label-.*|stroke.*|fill.*|gx_media_links|visibility)$/i.test(k)) delete p[k];
      // Si el punto tiene columnas propias, My Maps repite todas en la descripción: se descarta
      const propias = Object.keys(p).filter(k => !['name', 'description', 'timestamp', 'begin', 'end'].includes(k));
      if (propias.length && typeof p.description === 'string') delete p.description;
      // My Maps escribe la descripción en HTML: se pasa a texto
      for (const k of Object.keys(p)) if (typeof p[k] === 'string' && /<[a-z][\s\S]*>/i.test(p[k] as string)) p[k] = htmlATexto(p[k] as string);
      // GeoJSON guarda [longitud, latitud]
      const [lng, lat] = f.geometry!.coordinates;
      return { ...p, lat, lng };
    });
    const columnas = [...new Set(filas.flatMap(f => Object.keys(f)))];
    return { columnas, filas, ignorados: todos.length - puntos.length };
  }
  if (ext === 'xls') throw new Error('El formato .xls (Excel viejo) no se puede leer: abrilo en Excel y guardalo como .xlsx o .csv');
  throw new Error('Formato no soportado. Usá CSV, Excel (.xlsx), KML o KMZ (Google My Maps / Earth) o GeoJSON.');
}

export interface FilaProcesada {
  n: number;                // número de fila en el archivo (1 = primera fila de datos)
  dato: ArbolInput | null;  // null = no se puede importar
  errores: string[];
  avisos: string[];
  combinadas?: number;      // cuántas filas del archivo se unieron en esta (mismo código municipal)
  estadoReal?: boolean;
  especieReal?: boolean;
}

const ESTADOS_MAP: Record<string, Estado> = {
  bueno: 'Bueno', b: 'Bueno', bien: 'Bueno', sano: 'Bueno',
  regular: 'Regular', r: 'Regular',
  malo: 'Malo', m: 'Malo', mal: 'Malo',
  seco: 'Seco', s: 'Seco', muerto: 'Seco'
};

/** Acepta 7,5 | 7.5 | 1,065.31 | 1.065,31 */
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let t = String(v).trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',') && t.includes('.')) {
    t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else t = t.replace(',', '.');
  const n = Number(t);
  return isFinite(n) ? n : null;
};

/** Códigos numéricos largos que Excel o My Maps escriben en notación científica: 1.030053969E9 -> "1030053969" */
export function codigo(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const t = String(v).trim();
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(t) || /^\d+\.0+$/.test(t) || typeof v === 'number') {
    const n = Number(t);
    if (isFinite(n) && Number.isSafeInteger(Math.round(n))) return String(Math.round(n));
  }
  return t || null;
}

/** "SIN ACEQUIA" -> "Sin acequia" (los valores en mayúsculas se pasan a formato oración) */
const oracion = (v: unknown): string | null => {
  const t = txt(v);
  if (!t) return null;
  return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t;
};

const SIN_ESPECIE = new Set(['sin_especificar', 'sin_identificar', 's_d', 'sd', 'n_d', 'nd', 'desconocida', 'desconocido']);
const txt = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s || null;
};

function fecha(v: unknown): string | null {
  const s = txt(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); // dd/mm/aaaa
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{4}$/.test(s)) return `${s}-01-01`;
  return null;
}

export function procesar(tabla: Tabla, mapeo: Mapeo, sistema: Sistema, distritos: string[]): FilaProcesada[] {
  const get = (f: Record<string, unknown>, d: Destino) => (mapeo[d] ? f[mapeo[d]!] : undefined);
  const mapeadas = new Set(Object.values(mapeo));
  const vistos = new Set<string>();
  const porCodigo = new Map<string, FilaProcesada>();
  const salida: FilaProcesada[] = [];

  tabla.filas.forEach((f, i) => {
    const errores: string[] = [], avisos: string[] = [];
    const c = convertir(get(f, 'lat'), get(f, 'lng'), sistema);
    if (!c) errores.push('Coordenadas vacías o inválidas');
    else {
      if (c.invertidas) avisos.push('Latitud y longitud estaban invertidas; se corrigieron');
      if (!enZona(c.lat, c.lng)) avisos.push('Queda fuera de Guaymallén');
    }

    let id: string | undefined;
    const idRaw = txt(get(f, 'id'));
    let obs = txt(get(f, 'observaciones'));
    let cod = codigo(get(f, 'codigo_municipal'));
    if (idRaw) {
      if (/^A-\d+$/i.test(idRaw)) id = idRaw.toUpperCase();
      else if (/^\d{1,6}$/.test(idRaw)) id = 'A-' + idRaw.padStart(4, '0');
      else if (!cod) {
        // un código largo o con letras no es un ID de la app: se guarda como código municipal
        cod = codigo(idRaw);
        avisos.push(`"${cod}" se guarda como código municipal y se asigna un ID nuevo`);
      }
      if (id) {
        if (vistos.has(id)) errores.push(`ID ${id} repetido en el archivo`);
        vistos.add(id);
      }
    }

    let especie = txt(get(f, 'especie'));
    if (especie && /^[\d.,eE+\-\s]+$/.test(especie)) {
      avisos.push(`La especie "${especie}" parece un código: queda "Sin identificar"`);
      especie = null;
    } else if (especie && SIN_ESPECIE.has(norm(especie))) especie = null;
    if (especie) especie = especie.charAt(0).toUpperCase() + especie.slice(1);

    let estado: Estado | null = null;
    const estRaw = txt(get(f, 'estado'));
    if (estRaw) {
      const e = ESTADOS_MAP[norm(estRaw)];
      if (e) estado = e; else avisos.push(`Estado "${estRaw}" desconocido: queda "Bueno"`);
    }

    let distrito = txt(get(f, 'distrito'));
    if (distrito) {
      const d = distritos.find(x => norm(x) === norm(distrito!));
      if (d) distrito = d; else avisos.push(`Distrito "${distrito}" no está en la lista`);
    }

    const fechaRaw = get(f, 'fecha_plantacion');
    const fp = fecha(fechaRaw);
    if (txt(fechaRaw) && !fp) avisos.push(`Fecha "${txt(fechaRaw)}" no reconocida: se ignora`);
    const fr = fecha(get(f, 'fecha_relevamiento'));

    // altura 0 en los relevamientos significa "sin dato"
    const altura = num(get(f, 'altura_m'));

    // el resto de las columnas con dato se guarda como "otros datos del relevamiento"
    const extra: Record<string, string> = {};
    for (const [k, v] of Object.entries(f)) {
      if (mapeadas.has(k) || NO_EXTRA.has(norm(k))) continue;
      let t = txt(v instanceof Date ? v.toISOString().slice(0, 10) : v);
      if (t && /^(falso|false)$/i.test(t)) t = 'No';
      else if (t && /^(verdadero|true)$/i.test(t)) t = 'Sí';
      if (t) extra[k] = t;
    }

    const dato: ArbolInput | null = errores.length || !c ? null : {
      ...(id ? { id } : {}),
      codigo_municipal: cod,
      especie: especie || 'Sin identificar',
      estado: estado || 'Bueno',
      distrito,
      altura_m: altura === 0 ? null : altura,
      dap_cm: num(get(f, 'dap_cm')),
      fecha_plantacion: fp,
      direccion: txt(get(f, 'direccion')),
      observaciones: obs,
      riego: oracion(get(f, 'riego')),
      implantacion: oracion(get(f, 'implantacion')),
      dist_acequia_m: num(get(f, 'dist_acequia_m')),
      dist_linea_municipal_m: num(get(f, 'dist_linea_municipal_m')),
      fecha_relevamiento: fr,
      datos_extra: Object.keys(extra).length ? extra : null,
      lat: Math.round(c.lat * 1e7) / 1e7,
      lng: Math.round(c.lng * 1e7) / 1e7
    };

    // Mismo código municipal más de una vez (ej. el mapa tiene dos capas con los mismos árboles):
    // se combinan en una sola fila, completando los datos que falten
    const previa = cod && dato ? porCodigo.get(cod) : undefined;
    if (previa?.dato && dato) {
      const p = previa.dato as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(dato)) {
        if (k === 'datos_extra') continue;
        if (v !== null && v !== undefined && (p[k] === null || p[k] === undefined)) p[k] = v;
      }
      // estado y especie "por defecto" de la primera aparición se reemplazan si la otra trae el dato real
      if (!previa.estadoReal && estado) { p.estado = estado; previa.estadoReal = true; }
      if (!previa.especieReal && especie) { p.especie = especie; previa.especieReal = true; }
      if (dato.datos_extra) p.datos_extra = { ...(p.datos_extra as object || {}), ...dato.datos_extra };
      previa.combinadas = (previa.combinadas || 1) + 1;
      return;
    }
    const fila: FilaProcesada = { n: i + 1, dato, errores, avisos, estadoReal: !!estado, especieReal: !!especie };
    if (cod && dato) porCodigo.set(cod, fila);
    salida.push(fila);
  });

  return salida;
}

/** Un KMZ es un ZIP con un .kml adentro (normalmente doc.kml) */
async function kmlDeKmz(file: File): Promise<string> {
  const { unzipSync, strFromU8 } = await import('fflate');
  let archivos: Record<string, Uint8Array>;
  try { archivos = unzipSync(new Uint8Array(await file.arrayBuffer())); }
  catch { throw new Error('No se pudo abrir el KMZ: el archivo parece dañado'); }
  const nombres = Object.keys(archivos).filter(n => n.toLowerCase().endsWith('.kml'));
  const elegido = nombres.find(n => n.toLowerCase() === 'doc.kml') || nombres[0];
  if (!elegido) throw new Error('El KMZ no contiene ningún archivo .kml');
  return strFromU8(archivos[elegido]);
}

/** Objetos anidados (ej. Saved Places.json de Google Takeout) pasan a columnas "location.Address" */
function aplanar(o: Record<string, unknown>, prefijo = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    const clave = prefijo ? `${prefijo}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) Object.assign(out, aplanar(v as Record<string, unknown>, clave));
    else out[clave] = v;
  }
  return out;
}

function htmlATexto(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
  return (doc.body.textContent || '').split('\n').map(l => l.trim()).filter(Boolean).join('. ');
}

/**
 * Lee un archivo de texto en UTF-8 y, si no lo es, como Windows-1252 (Latin-1), que es como suelen
 * exportar Excel y muchos sistemas del Estado: así las tildes y la ñ no se rompen.
 */
export async function leerTexto(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
