import Papa from 'papaparse';
import { kml } from '@tmcw/togeojson';
import type { ArbolInput, Estado } from '../types';
import { convertir, type Sistema } from './coords';
import { enZona } from './geo';

export interface Tabla { columnas: string[]; filas: Record<string, unknown>[] }

/** Campos destino del importador */
export const DESTINOS = ['id', 'especie', 'estado', 'distrito', 'altura_m', 'dap_cm', 'fecha_plantacion', 'direccion', 'observaciones', 'lat', 'lng'] as const;
export type Destino = typeof DESTINOS[number];
export type Mapeo = Partial<Record<Destino, string>>;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const SINONIMOS: Record<Destino, string[]> = {
  id: ['id', 'id_arbol', 'codigo', 'cod', 'nro', 'numero', 'n', 'arbol'],
  especie: ['especie', 'nombre_comun', 'nombre', 'name', 'species', 'tipo'],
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
  if (ext === 'kml' || ext === 'geojson' || ext === 'json') {
    let fc: { features?: { geometry?: { type: string; coordinates: number[] } | null; properties?: Record<string, unknown> | null }[] };
    if (ext === 'kml') {
      const doc = new DOMParser().parseFromString(await file.text(), 'text/xml');
      fc = kml(doc) as typeof fc;
    } else {
      fc = JSON.parse(await file.text());
    }
    const filas = (fc.features || [])
      .filter(f => f.geometry?.type === 'Point')
      .map(f => {
        const p = { ...(f.properties || {}) };
        // GeoJSON guarda [longitud, latitud]
        const [lng, lat] = f.geometry!.coordinates;
        delete p.styleUrl; delete p.styleHash; delete p['icon-scale']; delete p['icon-color'];
        return { ...p, lat, lng };
      });
    const columnas = [...new Set(filas.flatMap(f => Object.keys(f)))];
    return { columnas, filas };
  }
  if (ext === 'xls') throw new Error('El formato .xls (Excel viejo) no se puede leer: abrilo en Excel y guardalo como .xlsx o .csv');
  throw new Error('Formato no soportado. Usá CSV, Excel (.xlsx), KML o GeoJSON.');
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
