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
export const DESTINOS = ['id', 'especie', 'estado', 'distrito', 'altura_m', 'dap_cm', 'fecha_plantacion', 'direccion', 'observaciones', 'lat', 'lng'] as const;
export type Destino = typeof DESTINOS[number];
export type Mapeo = Partial<Record<Destino, string>>;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const SINONIMOS: Record<Destino, string[]> = {
  id: ['id', 'id_arbol', 'codigo', 'cod', 'nro', 'numero', 'n', 'arbol'],
  especie: ['especie', 'nombre_comun', 'nombre', 'name', 'title', 'titulo', 'species', 'tipo'],
  estado: ['estado', 'condicion', 'estado_sanitario', 'state'],
  distrito: ['distrito', 'barrio', 'zona'],
  altura_m: ['altura_m', 'altura', 'alto', 'height'],
  dap_cm: ['dap_cm', 'dap', 'diametro', 'diametro_cm'],
  fecha_plantacion: ['fecha_plantacion', 'plantacion', 'fecha_de_plantacion', 'fecha'],
  direccion: ['direccion', 'domicilio', 'calle', 'ubicacion', 'referencia'],
  observaciones: ['observaciones', 'obs', 'notas', 'comentarios', 'description', 'descripcion'],
  lat: ['lat', 'latitud', 'latitude', 'y', 'coord_y', 'norte', 'northing'],
  lng: ['lng', 'lon', 'long', 'longitud', 'longitude', 'x', 'coord_x', 'este', 'easting']
};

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
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (ext === 'csv' || ext === 'txt') {
    const texto = await file.text();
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
      const xml = ext === 'kmz' ? await kmlDeKmz(file) : await file.text();
      fc = kml(new DOMParser().parseFromString(xml, 'text/xml')) as typeof fc;
    } else {
      try { fc = JSON.parse(await file.text()); }
      catch { throw new Error('El archivo .json no es un GeoJSON válido'); }
    }
    const todos = fc.features || [];
    const puntos = todos.filter(f => f.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates));
    const filas = puntos.map(f => {
      const p = aplanar(f.properties || {});
      // Propiedades de estilo que agregan Google My Maps / Google Earth: no son datos
      for (const k of Object.keys(p)) if (/^(styleUrl|styleHash|styleMapHash|icon|icon-.*|stroke.*|fill.*|gx_media_links|visibility)$/i.test(k)) delete p[k];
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
}

const ESTADOS_MAP: Record<string, Estado> = {
  bueno: 'Bueno', b: 'Bueno', bien: 'Bueno', sano: 'Bueno',
  regular: 'Regular', r: 'Regular',
  malo: 'Malo', m: 'Malo', mal: 'Malo',
  seco: 'Seco', s: 'Seco', muerto: 'Seco'
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return isFinite(n) ? n : null;
};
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
  const vistos = new Set<string>();
  return tabla.filas.map((f, i) => {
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
    if (idRaw) {
      if (/^A-\d+$/i.test(idRaw)) id = idRaw.toUpperCase();
      else if (/^\d+$/.test(idRaw)) id = 'A-' + idRaw.padStart(4, '0');
      else {
        avisos.push(`El código "${idRaw}" no es un ID de la app: se asigna uno nuevo y el código queda en observaciones`);
        obs = [`Código original: ${idRaw}`, obs].filter(Boolean).join('. ');
      }
      if (id) {
        if (vistos.has(id)) { errores.push(`ID ${id} repetido en el archivo`); }
        vistos.add(id);
      }
    }

    let especie = txt(get(f, 'especie'));
    if (!especie) { especie = 'Sin identificar'; avisos.push('Sin especie: queda "Sin identificar"'); }

    let estado: Estado = 'Bueno';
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

    const dato: ArbolInput | null = errores.length || !c ? null : {
      ...(id ? { id } : {}),
      especie, estado, distrito,
      altura_m: num(get(f, 'altura_m')),
      dap_cm: num(get(f, 'dap_cm')),
      fecha_plantacion: fp,
      direccion: txt(get(f, 'direccion')),
      observaciones: obs,
      lat: Math.round(c.lat * 1e7) / 1e7,
      lng: Math.round(c.lng * 1e7) / 1e7
    };
    return { n: i + 1, dato, errores, avisos };
  });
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
