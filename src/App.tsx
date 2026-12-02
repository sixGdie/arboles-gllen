import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Arbol, Perfil } from './types';
import { repo } from './data';
import { PRECISION_OK } from './config';
import { dist, enZona, fmtDist } from './lib/geo';
import { ir, useGeo, useRuta } from './hooks';
import { Mapa } from './components/Mapa';
import { Ficha } from './components/Ficha';
import { Login, MiCuenta, Usuarios } from './components/Cuentas';
import { Icono, useUi } from './components/Ui';

// El importador (lectores de CSV/Excel/KML y conversión POSGAR) se carga solo cuando se usa
const Importador = lazy(() => import('./components/Importador').then(m => ({ default: m.Importador })));

export default function App() {
  const [perfil, setPerfil] = useState<Perfil | null | undefined>(undefined);
  useEffect(() => repo.onAuth(setPerfil), []);

  if (perfil === undefined) return <div className="centro muted">Cargando…</div>;
  // Sin sesión también se entra: el mapa y las fichas son públicos (solo lectura)
  return <Principal perfil={perfil} />;
}

function Principal({ perfil }: { perfil: Perfil | null }) {
  const { toast, dialogo } = useUi();
  const ruta = useRuta();
  const geo = useGeo();
  const [arboles, setArboles] = useState<Arbol[]>([]);
  const [cargado, setCargado] = useState(false);
  const [nombres, setNombres] = useState(new Map<string, string>());
  const [seguir, setSeguir] = useState(false);
  const [irA, setIrA] = useState<{ pos: [number, number]; n: number } | null>(null);
  const [enfocar, setEnfocar] = useState<{ id: string; n: number } | null>(null);
  const [menu, setMenu] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [elegir, setElegir] = useState<{ pos: [number, number] } | null>(null);
  const resolverElegir = useRef<((p: [number, number] | null) => void) | null>(null);

  const rol = perfil?.rol;
  const aprobado = rol === 'lector' || rol === 'editor' || rol === 'admin';
  const editor = rol === 'editor' || rol === 'admin';
  const admin = rol === 'admin';

  const recargar = useCallback(async () => {
    try { setArboles(await repo.listar()); }
    catch (e) { toast('Error cargando árboles: ' + (e as Error).message); }
    finally { setCargado(true); }
  }, [toast]);

  // al entrar o salir cambia lo que se puede ver: se recarga
  useEffect(() => {
    recargar();
    if (aprobado) repo.perfiles().then(ps => setNombres(new Map(ps.map(p => [p.id, p.nombre || p.email || '—'])))).catch(() => {});
    else setNombres(new Map());
  }, [recargar, aprobado, perfil?.id]);

  // después de iniciar sesión, volver al mapa
  useEffect(() => { if (perfil && ruta === '/ingresar') ir('/'); }, [perfil, ruta]);

  useEffect(() => {
    // al volver a la app (otra pestaña, pantalla bloqueada) se traen los cambios de los demás
    const f = () => { if (!document.hidden) recargar(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [recargar]);

  const activos = useMemo(() => arboles.filter(a => a.activo), [arboles]);

  // Ruta actual
  const fichaId = ruta.startsWith('/arbol/') ? ruta.slice(7) : null;
  const fichaAbierta = fichaId !== null || ruta === '/nuevo';
  const panel = fichaAbierta ? 'ficha'
    : ruta === '/importar' && editor ? 'importar'
    : ruta === '/usuarios' && admin ? 'usuarios'
    : ruta === '/cuenta' && perfil ? 'cuenta'
    : ruta === '/ingresar' && !perfil ? 'ingresar'
    : null;

  // Árbol más cercano: solo con buena precisión y dentro de Guaymallén
  const gpsUtil = geo.pos && geo.precision !== null && geo.precision <= PRECISION_OK && enZona(geo.pos[0], geo.pos[1]);
  const cercano = useMemo(() => {
    if (!gpsUtil) return null;
    let best: Arbol | null = null, bd = Infinity;
    for (const a of activos) { const d = dist(geo.pos!, [a.lat, a.lng]); if (d < bd) { bd = d; best = a; } }
    return best ? { a: best, d: bd } : null;
  }, [gpsUtil, geo.pos, activos]);

  const onElegir = useCallback((desde: [number, number] | null) => new Promise<[number, number] | null>(res => {
    resolverElegir.current = res;
    setElegir({ pos: desde || geo.pos || [-32.9, -68.778] });
  }), [geo.pos]);

  const terminarElegir = (p: [number, number] | null) => {
    resolverElegir.current?.(p);
    resolverElegir.current = null;
    setElegir(null);
  };

  function buscar(e: React.FormEvent) {
    e.preventDefault();
    let q = busqueda.trim().toUpperCase();
    if (!q) return;
    if (/^\d+$/.test(q)) q = 'A-' + q.padStart(4, '0');
    const a = arboles.find(x => x.id.toUpperCase() === q);
    if (!a) return toast('No encontré ' + q);
    (document.activeElement as HTMLElement)?.blur();
    if (!a.activo) return ir('/arbol/' + a.id);
    setEnfocar({ id: a.id, n: Date.now() });
  }

  function centrarEnMi() {
    if (!geo.pos) return toast(geo.error || 'Buscando tu ubicación…');
    if (!enZona(geo.pos[0], geo.pos[1])) return toast(`Tu ubicación aparece fuera de Guaymallén (±${fmtDist(geo.precision || 0)})`);
    const s = !seguir;
    setSeguir(s);
    if (s) setIrA({ pos: geo.pos, n: Date.now() });
  }

  async function restaurarDemo() {
    setMenu(false);
    if (await dialogo({ titulo: 'Restaurar datos de ejemplo', texto: 'Se pierden los cambios hechos en este navegador.', ok: 'Restaurar', peligro: true })) {
      await repo.reset?.(); await recargar(); ir('/');
    }
  }

  return (
    <div className="app">
      <header className="top">
        <h1>Arbolado</h1>
        <span className="count">{cargado ? activos.length : '…'}{repo.modo === 'demo' ? ' · demo' : ''}</span>
        <form className="buscar" onSubmit={buscar}>
          <input type="search" inputMode="search" placeholder="Buscar ID (ej. 12)" value={busqueda} onChange={e => setBusqueda(e.target.value)} aria-label="Buscar árbol por ID" />
        </form>
        <button className="iconbtn" aria-label="Menú" aria-expanded={menu} onClick={() => setMenu(m => !m)}>{Icono.menu}</button>
        {menu && (
          <nav className="menu" onClick={() => setMenu(false)}>
            {!perfil && <a href="#/ingresar">Ingresar o crear cuenta</a>}
            {editor && <a href="#/importar">Importar árboles</a>}
            {admin && repo.modo === 'supabase' && <a href="#/usuarios">Usuarios</a>}
            {perfil && <a href="#/cuenta">Mi cuenta</a>}
            {repo.modo === 'demo' && <button onClick={e => { e.stopPropagation(); restaurarDemo(); }}>Restaurar datos de ejemplo</button>}
          </nav>
        )}
      </header>

      {perfil?.rol === 'pendiente' && !panel && (
        <div className="banner">Tu cuenta espera la aprobación de un administrador. Mientras tanto podés ver el mapa y las fichas.</div>
      )}

      <Mapa arboles={arboles} geo={geo} seguir={seguir} onArrastre={() => setSeguir(false)}
        onVer={id => ir('/arbol/' + id)} enfocar={enfocar} irA={irA}
        elegir={elegir ? { pos: elegir.pos, onMover: p => setElegir({ pos: p }) } : null} />

      {!elegir && !panel && (
        <>
          <button className={'fab locate' + (seguir ? ' on' : '')} onClick={centrarEnMi} aria-label="Centrar en mi ubicación" aria-pressed={seguir}>{Icono.mira}</button>
          {editor && <button className="fab nuevo" onClick={() => ir('/nuevo')}>{Icono.mas}Nuevo árbol</button>}
          <div className="barra">
            {cercano ? (
              <>
                <div className="grow">
                  Más cercano: <b>{cercano.a.id}</b>
                  <div className="muted small">{cercano.a.especie} · a {fmtDist(cercano.d)} · GPS ±{fmtDist(geo.precision!)}</div>
                </div>
                <button className="btn pri" onClick={() => ir('/arbol/' + cercano.a.id)}>Ver ficha</button>
              </>
            ) : (
              <div className="grow small">
                {geo.error ? <>Sin ubicación: {geo.error}</>
                  : !geo.pos ? <>Buscando tu ubicación…</>
                  : !enZona(geo.pos[0], geo.pos[1]) ? <>Tu ubicación aparece fuera de Guaymallén (±{fmtDist(geo.precision!)}). Desde una PC es normal: la ubicación se estima por la red.</>
                  : <>Precisión baja: ±{fmtDist(geo.precision!)}. Esperá unos segundos al aire libre con el GPS activado.</>}
              </div>
            )}
          </div>
        </>
      )}

      {elegir && (
        <div className="barra elegir">
          <p>Arrastrá el pin o tocá el mapa donde está el árbol.</p>
          <div className="row">
            <button className="btn" onClick={() => terminarElegir(null)}>Cancelar</button>
            <button className="btn" onClick={() => geo.pos ? setElegir({ pos: geo.pos }) : toast('Todavía no hay ubicación')}>Mi ubicación</button>
            <button className="btn pri grow" onClick={() => terminarElegir(elegir.pos)}>Confirmar</button>
          </div>
        </div>
      )}

      {fichaAbierta && (
        <Ficha key={fichaId ?? 'nuevo'} id={fichaId} perfil={perfil} nombres={nombres} geo={geo} oculta={!!elegir}
          onElegir={onElegir} onCerrar={() => ir('/')}
          onCambio={async destino => { await recargar(); if (destino) ir(destino); }} />
      )}
      {panel === 'importar' && <Suspense fallback={<div className="panel centro muted">Cargando…</div>}><Importador onCerrar={() => ir('/')} onCambio={recargar} /></Suspense>}
      {panel === 'usuarios' && perfil && <Usuarios perfil={perfil} onCerrar={() => ir('/')} />}
      {panel === 'cuenta' && perfil && <MiCuenta perfil={perfil} onCerrar={() => ir('/')} />}
      {panel === 'ingresar' && <Login onCerrar={() => ir('/')} />}
    </div>
  );
}
