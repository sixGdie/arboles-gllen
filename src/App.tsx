import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ArbolLigero, Caja, Grupo, Perfil } from './types';
import { repo } from './data';
import { PRECISION_OK } from './config';
import { enZona, fmtDist } from './lib/geo';
import { ir, useGeo, useRuta } from './hooks';
import { Mapa } from './components/Mapa';
import { Ficha } from './components/Ficha';
import { Login, MiCuenta, Usuarios } from './components/Cuentas';
import { Icono, useUi } from './components/Ui';
import { Cercanos } from './components/Cercanos';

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
  // Solo la zona visible del mapa: con 100.000+ árboles no se baja todo
  const [zona, setZona] = useState<{ arboles: ArbolLigero[]; grupos: Grupo[] }>({ arboles: [], grupos: [] });
  const [total, setTotal] = useState<number | null>(null);
  const [cercanos, setCercanos] = useState<ArbolLigero[]>([]);
  const vista = useRef<{ caja: Caja; zoom: number } | null>(null);
  const pedido = useRef(0);
  const [nombres, setNombres] = useState(new Map<string, string>());
  const [seguir, setSeguir] = useState(false);
  const [irA, setIrA] = useState<{ pos: [number, number]; n: number } | null>(null);
  const [enfocar, setEnfocar] = useState<{ id: string; lat: number; lng: number; n: number } | null>(null);
  const [menu, setMenu] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [elegir, setElegir] = useState<{ pos: [number, number] } | null>(null);
  const resolverElegir = useRef<((p: [number, number] | null) => void) | null>(null);

  const rol = perfil?.rol;
  const aprobado = rol === 'lector' || rol === 'editor' || rol === 'admin';
  const editor = rol === 'editor' || rol === 'admin';
  const admin = rol === 'admin';

  const cargarZona = useCallback(async () => {
    if (!vista.current) return;
    const n = ++pedido.current;
    try {
      const r = await repo.area(vista.current.caja, vista.current.zoom);
      if (n !== pedido.current) return; // llegó una respuesta vieja: se descarta
      setZona(r.modo === 'arboles' ? { arboles: r.items, grupos: [] } : { arboles: [], grupos: r.items });
    } catch (e) { toast('Error cargando árboles: ' + (e as Error).message); }
  }, [toast]);

  const onVista = useCallback((caja: Caja, zoom: number) => {
    vista.current = { caja, zoom };
    cargarZona();
  }, [cargarZona]);

  const ultimaPos = useRef<{ pos: [number, number]; t: number } | null>(null);
  const cargarCercanos = useCallback(async (pos: [number, number], forzar = false) => {
    const u = ultimaPos.current;
    // solo si te moviste unos metros o pasaron 20 s (el GPS se actualiza cada segundo)
    if (!forzar && u && Math.abs(u.pos[0] - pos[0]) < 0.00003 && Math.abs(u.pos[1] - pos[1]) < 0.00004 && Date.now() - u.t < 20000) return;
    ultimaPos.current = { pos, t: Date.now() };
    try { setCercanos(await repo.cercanos(pos[0], pos[1], 8)); } catch { /* sin conexión: se mantiene la lista anterior */ }
  }, []);

  const posRef = useRef(geo.pos);
  posRef.current = geo.pos;
  const recargar = useCallback(async () => {
    cargarZona();
    repo.totalActivos().then(setTotal).catch(() => {});
    if (posRef.current) cargarCercanos(posRef.current, true);
  }, [cargarZona, cargarCercanos]);

  // al entrar o salir cambia lo que se puede ver: se recarga
  useEffect(() => {
    cargarZona();
    repo.totalActivos().then(setTotal).catch(() => {});
    if (aprobado) repo.perfiles().then(ps => setNombres(new Map(ps.map(p => [p.id, p.nombre || p.email || '—'])))).catch(() => {});
    else setNombres(new Map());
  }, [cargarZona, aprobado, perfil?.id]);

  // después de iniciar sesión, volver al mapa
  useEffect(() => { if (perfil && ruta === '/ingresar') ir('/'); }, [perfil, ruta]);

  useEffect(() => {
    // al volver a la app (otra pestaña, pantalla bloqueada) se traen los cambios de los demás
    const f = () => { if (!document.hidden) recargar(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [recargar]);

  // Ruta actual
  const fichaId = ruta.startsWith('/arbol/') ? ruta.slice(7) : null;
  const fichaAbierta = fichaId !== null || ruta === '/nuevo';
  const panel = fichaAbierta ? 'ficha'
    : ruta === '/importar' && editor ? 'importar'
    : ruta === '/usuarios' && admin ? 'usuarios'
    : ruta === '/cuenta' && perfil ? 'cuenta'
    : ruta === '/ingresar' && !perfil ? 'ingresar'
    : null;

  // Árboles cercanos: solo con buena precisión y dentro de Guaymallén
  const gpsUtil = !!(geo.pos && geo.precision !== null && geo.precision <= PRECISION_OK && enZona(geo.pos[0], geo.pos[1]));
  useEffect(() => { if (gpsUtil && geo.pos) cargarCercanos(geo.pos); }, [gpsUtil, geo.pos, cargarCercanos]);

  const onElegir = useCallback((desde: [number, number] | null) => new Promise<[number, number] | null>(res => {
    resolverElegir.current = res;
    setElegir({ pos: desde || geo.pos || [-32.9, -68.778] });
  }), [geo.pos]);

  const terminarElegir = (p: [number, number] | null) => {
    resolverElegir.current?.(p);
    resolverElegir.current = null;
    setElegir(null);
  };

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    const q = busqueda.trim();
    if (!q) return;
    // Acepta el ID de la app (A-0012 o 12) o el código municipal (ej. 1030053969)
    let a;
    try { a = await repo.buscar(q); } catch (err) { return toast((err as Error).message); }
    if (!a) return toast(`No encontré ningún árbol con el número ${q}`);
    (document.activeElement as HTMLElement)?.blur();
    if (!a.activo) return ir('/arbol/' + a.id);
    setSeguir(false);
    setEnfocar({ id: a.id, lat: a.lat, lng: a.lng, n: Date.now() });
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
        <h1 className="marca"><span className="marca-hoja" aria-hidden="true" />Arbolado</h1>
        <span className="count" title="Árboles en el mapa">{total === null ? '…' : total.toLocaleString('es-AR')}{repo.modo === 'demo' ? ' (demo)' : ''}</span>
        <form className="buscar" onSubmit={buscar}>
          <input type="search" inputMode="search" placeholder="Número o código municipal" value={busqueda} onChange={e => setBusqueda(e.target.value)} aria-label="Buscar árbol por ID" />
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

      <Mapa arboles={zona.arboles} grupos={zona.grupos} onVista={onVista} geo={geo} seguir={seguir} onArrastre={() => setSeguir(false)}
        onVer={id => ir('/arbol/' + id)} enfocar={enfocar} irA={irA}
        elegir={elegir ? { pos: elegir.pos, onMover: p => setElegir({ pos: p }) } : null} />

      {!elegir && !panel && (
        <>
          <button className={'fab locate' + (seguir ? ' on' : '')} onClick={centrarEnMi} aria-label="Centrar en mi ubicación" aria-pressed={seguir}>{Icono.mira}</button>
          {editor && <button className="fab nuevo" onClick={() => ir('/nuevo')}>{Icono.mas}Nuevo árbol</button>}
          {gpsUtil && cercanos.length ? (
            <Cercanos pos={geo.pos!} precision={geo.precision!} activos={cercanos} onVer={id => ir('/arbol/' + id)}
              onIr={id => {
                const a = cercanos.find(x => x.id === id);
                if (!a) return;
                setSeguir(false);
                setEnfocar({ id, lat: a.lat, lng: a.lng, n: Date.now() });
              }} />
          ) : (
          <div className="barra">
              <div className="grow small">
                {geo.error ? <>Sin ubicación: {geo.error}</>
                  : !geo.pos ? <>Buscando tu ubicación…</>
                  : !enZona(geo.pos[0], geo.pos[1]) ? <>Tu ubicación aparece fuera de Guaymallén (±{fmtDist(geo.precision!)}). Desde una PC es normal: la ubicación se estima por la red.</>
                  : total === 0 ? <>Todavía no hay árboles cargados.</>
                  : gpsUtil ? <>No hay árboles a menos de 2 km.</>
                  : <>Precisión baja: ±{fmtDist(geo.precision!)}. Esperá unos segundos al aire libre con el GPS activado.</>}
              </div>
          </div>
          )}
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
