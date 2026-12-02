import { ZONA } from '../config';

export type LatLng = [number, number];

/** Distancia en metros (haversine) */
export function dist(a: LatLng, b: LatLng): number {
  const R = 6371000, r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(b[0] - a[0]), dLng = r(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const fmtDist = (m: number) =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

export const enZona = (lat: number, lng: number) =>
  lat >= ZONA.minLat && lat <= ZONA.maxLat && lng >= ZONA.minLng && lng <= ZONA.maxLng;

export const fmtFecha = (iso: string | null | undefined) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }); }
  catch { return iso; }
};

/** Rumbo en grados (0 = norte, 90 = este) desde a hacia b */
export function rumbo(a: LatLng, b: LatLng): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const y = Math.sin(r(b[1] - a[1])) * Math.cos(r(b[0]));
  const x = Math.cos(r(a[0])) * Math.sin(r(b[0])) - Math.sin(r(a[0])) * Math.cos(r(b[0])) * Math.cos(r(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export const cardinal = (grados: number) =>
  ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(grados / 45) % 8];

/**
 * Radio de búsqueda de candidatos: el árbol real puede estar a "precisión del GPS"
 * de donde creés estar, más el error con que se cargó su coordenada (~5 m).
 */
export const radioCandidatos = (precision: number) => Math.min(Math.max(precision + 5, 8), 30);
