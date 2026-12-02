import proj4 from 'proj4';

/**
 * Convierte texto o número a decimal. Acepta:
 *  -32.8995  |  -32,8995  |  32°53'58.2"S  |  32 53 58.2 S  |  S 32° 53.97'
 */
export function parseCoord(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v).trim().toUpperCase().replace(/\s+/g, ' ');
  if (!s) return null;

  // Decimal simple (con coma o punto)
  if (/^[+-−]?\d+([.,]\d+)?$/.test(s)) return Number(s.replace('−', '-').replace(',', '.'));

  // Grados/minutos/segundos
  const neg = /[SOW]/.test(s) || /^[-−]/.test(s);
  s = s.replace(/[NSEOW]/g, ' ').replace(/^[-−+]/, '').replace(/,/g, '.');
  const partes = s.split(/[°º'’′"”″\s]+/).filter(Boolean).map(Number);
  if (!partes.length || partes.length > 3 || partes.some(n => !isFinite(n))) return null;
  const [g, m = 0, seg = 0] = partes;
  if (m >= 60 || seg >= 60) return null;
  const dec = g + m / 60 + seg / 3600;
  return neg ? -dec : dec;
}

/** Definición de POSGAR / Gauss-Krüger Argentina por faja (1 = oeste, meridiano -72°) */
export const defFaja = (faja: number) =>
  `+proj=tmerc +lat_0=-90 +lon_0=${-72 + 3 * (faja - 1)} +k=1 +x_0=${faja * 1e6 + 500000} +y_0=0 ` +
  `+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;

/**
 * Coordenadas planas POSGAR (Gauss-Krüger) a lat/lng.
 * Acepta los dos valores en cualquier orden: en Mendoza el "norte" ronda los 6.300.000
 * y el "este" empieza con el número de faja (2.5xx.xxx en faja 2), así que el este es el menor.
 * Si no se indica la faja, se toma del primer dígito del este.
 */
export function posgarALatLng(a: number, b: number, faja?: number): { lat: number; lng: number; faja: number } | null {
  if (!isFinite(a) || !isFinite(b) || a < 1e6 || b < 1e6) return null;
  const este = Math.min(a, b), norte = Math.max(a, b);
  const f = faja ?? Math.floor(este / 1e6);
  if (f < 1 || f > 7) return null;
  const [lng, lat] = proj4(defFaja(f), 'EPSG:4326', [este, norte]);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  return { lat, lng, faja: f };
}

export type Sistema = 'auto' | 'decimal' | 'posgar1' | 'posgar2';

/** Convierte un par de valores crudos (columna lat/Y y columna lng/X) según el sistema elegido */
export function convertir(latRaw: unknown, lngRaw: unknown, sistema: Sistema):
  { lat: number; lng: number; sistema: string; invertidas?: boolean } | null {
  const a = parseCoord(latRaw), b = parseCoord(lngRaw);
  if (a === null || b === null) return null;
  const planas = Math.abs(a) > 1000 || Math.abs(b) > 1000;
  if (sistema === 'decimal' || (sistema === 'auto' && !planas)) {
    if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
    // En Mendoza la latitud ronda -33 y la longitud -68: si vienen al revés, se corrigen
    if (a < -60 && a > -75 && b > -40 && b < -20) return { lat: b, lng: a, sistema: 'geográficas', invertidas: true };
    return { lat: a, lng: b, sistema: 'geográficas' };
  }
  const r = posgarALatLng(a, b, sistema === 'auto' ? undefined : Number(sistema.slice(-1)));
  return r ? { lat: r.lat, lng: r.lng, sistema: `POSGAR faja ${r.faja}` } : null;
}
