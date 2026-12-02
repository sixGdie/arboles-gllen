import { ESTADOS } from '../config';
import type { Estado } from '../types';

/**
 * El ID del árbol como la plaqueta de aluminio que se clava en el tronco.
 * Es el elemento de identidad de la app: aparece en la ficha, el mapa y la lista de cercanos.
 */
export function Placa({ id, tam = 'chica' }: { id: string; tam?: 'chica' | 'grande' }) {
  return (
    <span className={'placa ' + tam} aria-label={`Árbol ${id}`}>
      <span className="clavo" aria-hidden="true" />
      {id}
    </span>
  );
}

const LETRA: Record<Estado, string> = { Bueno: 'B', Regular: 'R', Malo: 'M', Seco: 'S' };

/** Estado con color y letra: se distingue aunque no se vean bien los colores */
export function Estado({ estado }: { estado: Estado }) {
  return (
    <span className="estado">
      <span className="estado-marca" style={{ background: ESTADOS[estado] }} aria-hidden="true">{LETRA[estado]}</span>
      {estado}
    </span>
  );
}

export const letraEstado = (e: Estado) => LETRA[e];
