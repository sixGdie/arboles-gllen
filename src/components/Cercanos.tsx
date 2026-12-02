import { useEffect, useMemo, useState } from 'react';
import type { Arbol } from '../types';
import { ESTADOS } from '../config';
import { cardinal, dist, fmtDist, radioCandidatos, rumbo, type LatLng } from '../lib/geo';
import { repo } from '../data';

const MAX = 6;

/**
 * Barra inferior con los árboles cercanos. Cuando hay varios dentro del margen de error del GPS
 * no se adivina cuál es: se listan con especie, estado, dirección y foto para elegir mirando.
 */
export function Cercanos({ pos, precision, activos, onVer }: {
  pos: LatLng; precision: number; activos: Arbol[]; onVer: (id: string) => void;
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
          <Miniatura url={fotos[primero.a.id]} estado={primero.a.estado} />
          <div className="grow">
            Más cercano: <b>{primero.a.id}</b>
            <div className="muted small">{primero.a.especie} · a {fmtDist(primero.d)} <Flecha grados={primero.r} /> · GPS ±{fmtDist(precision)}</div>
          </div>
          <button className="btn pri" onClick={() => onVer(primero.a.id)}>Ver ficha</button>
        </>
      ) : (
        <>
          <button className="cab" onClick={() => setAbierto(a => !a)} aria-expanded={abierto}>
            <span className="grow">
              <b>{lista.length} árboles</b> a menos de {fmtDist(radio)}
              <span className="muted small block">El GPS no alcanza para saber cuál es: elegilo mirando especie y foto (±{fmtDist(precision)})</span>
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
                      <b>{a.especie}</b> <span className="muted">· {a.id}</span>
                      <span className="small block">
                        <span className="dot" style={{ background: ESTADOS[a.estado] }} />{a.estado}
                        {a.altura_m ? ` · ${a.altura_m} m de alto` : ''}{a.dap_cm ? ` · DAP ${a.dap_cm} cm` : ''}
                      </span>
                    </span>
                    <span className="dist">{fmtDist(d)}<span className="small block"><Flecha grados={r} /> {cardinal(r)}</span></span>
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
      <path d="M6 1 L10 10 L6 8 L2 10 Z" fill="currentColor" />
    </svg>
  );
}
