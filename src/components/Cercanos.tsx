import { useEffect, useMemo, useState } from 'react';
import type { Arbol, ArbolLigero } from '../types';
import { ESTADOS } from '../config';
import { cardinal, dist, fmtDist, radioCandidatos, rumbo, type LatLng } from '../lib/geo';
import { repo } from '../data';
import { Estado, Placa } from './Placa';

const MAX = 6;

/**
 * Barra inferior con los árboles cercanos. Cuando hay varios dentro del margen de error del GPS
 * no se adivina cuál es: se listan con especie, estado, dirección y foto para elegir mirando.
 */
export function Cercanos({ pos, precision, activos, onVer, onIr }: {
  pos: LatLng; precision: number; activos: ArbolLigero[];  // los más cercanos (los calcula el servidor)
  onVer: (id: string) => void;   // abrir la ficha
  onIr: (id: string) => void;    // llevar el mapa hasta el árbol
}) {
  const [abierto, setAbierto] = useState(false);
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const radio = radioCandidatos(precision);

  const lista = useMemo(() => {
    const todos = activos.map(a => ({ a, d: dist(pos, [a.lat, a.lng]), r: rumbo(pos, [a.lat, a.lng]) })).sort((x, y) => x.d - y.d);
    const dentro = todos.filter(x => x.d <= radio).slice(0, MAX);
    return dentro.length ? dentro : todos.slice(0, 1);
  }, [pos, radio, activos]);

  const ids = lista.map(x => x.a.id).join(',');
  useEffect(() => {
    const faltan = lista.map(x => x.a.id).filter(id => !(id in fotos));
    if (!faltan.length) return;
    repo.fotosPrincipales(faltan)
      .then(r => setFotos(f => ({ ...f, ...Object.fromEntries(faltan.map(id => [id, r[id] || ''])) })))
      .catch(() => {});
  }, [ids]); // eslint-disable-line

  if (!lista.length) return null;
  const varios = lista.length > 1 && lista[0].d <= radio;
  const [primero] = lista;

  return (
    <div className={'barra cercanos' + (abierto && varios ? ' abierto' : '')}>
      {!varios ? (
        <>
          {/* Tocar el árbol lleva el mapa hasta él (útil cuando está lejos) */}
          <button className="fila-btn" onClick={() => onIr(primero.a.id)} aria-label={`Ver ${primero.a.especie} ${primero.a.id} en el mapa`}>
            <Miniatura url={fotos[primero.a.id]} estado={primero.a.estado} />
            <span className="grow">
              <span className="fila-tit"><b>{primero.a.especie}</b> <Placa id={primero.a.id} /></span>
              <span className="small muted block">Más cercano, a {fmtDist(primero.d)} <Flecha grados={primero.r} /> {cardinal(primero.r)}</span>
            </span>
          </button>
          {primero.d > radio
            ? <button className="btn pri" onClick={() => onIr(primero.a.id)}>Ir al árbol</button>
            : <button className="btn pri" onClick={() => onVer(primero.a.id)}>Ver ficha</button>}
        </>
      ) : (
        <>
          <button className="cab" onClick={() => setAbierto(a => !a)} aria-expanded={abierto}>
            <span className="grow">
              <b>{lista.length} árboles</b> a menos de {fmtDist(radio)}
              <span className="muted small block">{abierto ? 'Elegí el que tenés enfrente por la especie y la foto.' : 'El GPS no alcanza para saber cuál es. Tocá para elegir.'}</span>
            </span>
            <span className={'chevron' + (abierto ? ' up' : '')} aria-hidden="true">▾</span>
          </button>
          {abierto && (
            <ul className="candidatos">
              {lista.map(({ a, d, r }) => (
                <li key={a.id}>
                  <button onClick={() => onVer(a.id)}>
                    <Miniatura url={fotos[a.id]} estado={a.estado} />
                    <span className="grow">
                      <span className="fila-tit"><b>{a.especie}</b> <Placa id={a.id} /></span>
                      <span className="small block fila-sub">
                        <Estado estado={a.estado} />
                        {a.altura_m ? <span className="muted">{a.altura_m} m de alto</span> : null}
                      </span>
                    </span>
                    <span className="dist">{fmtDist(d)}<span className="small block muted"><Flecha grados={r} /> {cardinal(r)}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Miniatura({ url, estado }: { url?: string; estado: Arbol['estado'] }) {
  return url
    ? <img className="mini" src={url} alt="" loading="lazy" />
    : <span className="mini vacia" style={{ borderColor: ESTADOS[estado] }} aria-hidden="true" />;
}

/** Flecha hacia el árbol, con el norte arriba (como el mapa) */
function Flecha({ grados }: { grados: number }) {
  return (
    <svg className="flecha" viewBox="0 0 12 12" style={{ transform: `rotate(${grados}deg)` }} aria-label={`hacia el ${cardinal(grados)}`}>
      <path d="M6 0.5 L11 6 H7.6 V11.5 H4.4 V6 H1 Z" fill="currentColor" />
    </svg>
  );
}
