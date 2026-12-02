import { useEffect, useState } from 'react';

export interface Geo {
  pos: [number, number] | null;
  precision: number | null; // metros
  error: string | null;
}

/** Ubicación en vivo del dispositivo */
export function useGeo(): Geo {
  const [g, setG] = useState<Geo>({ pos: null, precision: null, error: null });
  useEffect(() => {
    if (!('geolocation' in navigator)) {
      setG(x => ({ ...x, error: 'Este navegador no da ubicación' }));
      return;
    }
    const id = navigator.geolocation.watchPosition(
      p => setG({ pos: [p.coords.latitude, p.coords.longitude], precision: p.coords.accuracy, error: null }),
      e => setG(x => ({ ...x, error: e.code === 1 ? 'Permiso de ubicación denegado' : 'No se pudo obtener la ubicación' })),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  return g;
}

/** Router mínimo por hash (#/arbol/A-0001): funciona en GitHub Pages sin configuración */
export function useRuta(): string {
  const leer = () => decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  const [r, setR] = useState(leer);
  useEffect(() => {
    const f = () => setR(leer());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return r;
}

export const ir = (ruta: string) => { location.hash = '#' + ruta; };
