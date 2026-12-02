import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const CADA = 5 * 60 * 1000; // revisa si hay versión nueva cada 5 minutos

/**
 * Detecta cuando se publicó una versión nueva de la app.
 * - En el mapa (sin nada abierto) se actualiza sola, sin perder nada.
 * - Con una ficha u otra pantalla abierta, muestra un aviso para no cortar una edición.
 */
export function Actualizacion() {
  const { needRefresh: [hayNueva], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const revisar = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); };
      setInterval(revisar, CADA);
      document.addEventListener('visibilitychange', revisar); // al volver a la app
    }
  });

  const enMapa = () => location.hash === '' || location.hash === '#/' || location.hash === '#';

  useEffect(() => {
    if (!hayNueva) return;
    if (enMapa() && !document.querySelector('.modal')) { updateServiceWorker(true); return; }
    // si está en otra pantalla, se actualiza apenas vuelva al mapa
    const f = () => { if (enMapa()) updateServiceWorker(true); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, [hayNueva, updateServiceWorker]);

  if (!hayNueva) return null;
  return (
    <div className="actualizar" role="status">
      <span>Hay una versión nueva de la app.</span>
      <button className="btn pri" onClick={() => updateServiceWorker(true)}>Actualizar</button>
    </div>
  );
}
