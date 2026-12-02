export interface Muestra { lat: number; lng: number; precision: number }
export interface Promedio { lat: number; lng: number; precision: number; n: number }

/**
 * Promedio ponderado por 1/precisión²: las lecturas buenas pesan mucho más que las malas.
 * La precisión resultante se estima de forma conservadora (no menos que la mitad de la mejor
 * lectura), porque los errores del GPS de lecturas seguidas no son independientes.
 */
export function promedioPonderado(m: Muestra[]): Promedio | null {
  const ok = m.filter(x => isFinite(x.lat) && isFinite(x.lng) && x.precision > 0);
  if (!ok.length) return null;
  let sw = 0, la = 0, ln = 0;
  for (const x of ok) {
    const w = 1 / (x.precision * x.precision);
    sw += w; la += x.lat * w; ln += x.lng * w;
  }
  const mejor = Math.min(...ok.map(x => x.precision));
  return { lat: la / sw, lng: ln / sw, precision: Math.max(1 / Math.sqrt(sw), mejor / 2), n: ok.length };
}

/**
 * Junta lecturas del GPS durante unos segundos y devuelve el promedio.
 * `detener()` corta antes y devuelve lo que haya.
 */
export function promediar(opts: {
  maxLecturas?: number;
  maxSegundos?: number;
  onProgreso: (p: Promedio) => void;
}): { resultado: Promise<Promedio | null>; detener: () => void } {
  const { maxLecturas = 10, maxSegundos = 15 } = opts;
  const muestras: Muestra[] = [];
  let terminar: () => void = () => {};
  const resultado = new Promise<Promedio | null>((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Este navegador no da ubicación'));
    let listo = false;
    const fin = () => {
      if (listo) return;
      listo = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      resolve(promedioPonderado(muestras));
    };
    terminar = fin;
    const id = navigator.geolocation.watchPosition(
      p => {
        muestras.push({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy });
        const r = promedioPonderado(muestras);
        if (r) opts.onProgreso(r);
        if (muestras.length >= maxLecturas) fin();
      },
      e => {
        // Sin permiso no tiene sentido seguir. Los demás errores (sin señal momentánea, demora)
        // son transitorios: se ignoran y se sigue esperando lecturas hasta el tiempo máximo.
        if (e.code === 1 && !listo) {
          listo = true; navigator.geolocation.clearWatch(id); clearTimeout(timer);
          reject(new Error('Permiso de ubicación denegado'));
        }
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: maxSegundos * 1000 }
    );
    const timer = setTimeout(fin, maxSegundos * 1000);
  });
  return { resultado, detener: () => terminar() };
}
