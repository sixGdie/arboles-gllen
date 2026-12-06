import { useEffect, useMemo, useRef, useState } from 'react';
import type { Arbol, ArbolInput, Estado, Foto, Historial, Perfil } from '../types';
import { DISTRITOS, ESTADOS, ETIQUETAS, PRECISION_OK } from '../config';
import { repo } from '../data';
import { dist, enZona, fmtDist, fmtFecha } from '../lib/geo';
import { comprimir, leerExif } from '../lib/imagen';
import { promediar } from '../lib/gps';
import type { Geo } from '../hooks';
import { Icono, useUi } from './Ui';
import { Estado as EstadoChip, Placa } from './Placa';

const CAMPOS_FORM = ['codigo_municipal', 'especie', 'estado', 'distrito', 'altura_m', 'dap_cm', 'fecha_plantacion', 'direccion', 'observaciones',
  'riego', 'implantacion', 'dist_acequia_m', 'dist_linea_municipal_m', 'fecha_relevamiento', 'lat', 'lng'] as const;
type Form = Record<typeof CAMPOS_FORM[number], string>;

const vacio: Form = {
  codigo_municipal: '', especie: '', estado: 'Bueno', distrito: 'Villa Nueva', altura_m: '', dap_cm: '', fecha_plantacion: '', direccion: '',
  observaciones: '', riego: '', implantacion: '', dist_acequia_m: '', dist_linea_municipal_m: '', fecha_relevamiento: '', lat: '', lng: ''
};

const aForm = (a: Arbol): Form => Object.fromEntries(CAMPOS_FORM.map(k => [k, a[k] === null || a[k] === undefined ? '' : String(a[k])])) as Form;

const nOrNull = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const tOrNull = (s: string) => s.trim() || null;

function aInput(f: Form): ArbolInput {
  return {
    codigo_municipal: tOrNull(f.codigo_municipal),
    especie: f.especie.trim(), estado: f.estado as Estado, distrito: tOrNull(f.distrito),
    altura_m: nOrNull(f.altura_m), dap_cm: nOrNull(f.dap_cm), fecha_plantacion: tOrNull(f.fecha_plantacion),
    direccion: tOrNull(f.direccion), observaciones: tOrNull(f.observaciones),
    riego: tOrNull(f.riego), implantacion: tOrNull(f.implantacion),
    dist_acequia_m: nOrNull(f.dist_acequia_m), dist_linea_municipal_m: nOrNull(f.dist_linea_municipal_m),
    fecha_relevamiento: tOrNull(f.fecha_relevamiento),
    lat: Number(f.lat.replace(',', '.')), lng: Number(f.lng.replace(',', '.'))
  };
}

const RIEGO = ['Acequia', 'Sin acequia'];
const IMPLANTACION = ['Vereda', 'Fondo de acequia', 'No se observa'];

/** Otros datos traídos del archivo importado (columnas sin campo propio) */
function OtrosDatos({ datos }: { datos: Record<string, string> | null }) {
  const filas = Object.entries(datos || {}).filter(([, v]) => v !== '' && v !== null);
  if (!filas.length) return null;
  return (
    <section className="seccion">
      <h3>Otros datos del relevamiento</h3>
      <dl className="datos">
        {filas.map(([k, v]) => (
          <div key={k} className={String(v).length > 28 ? 'ancha' : ''}>
            <dt>{k.replace(/_/g, ' ')}</dt>
            <dd>{/^https:\/\//.test(String(v)) ? <a href={String(v)} target="_blank" rel="noreferrer">Abrir enlace</a> : String(v)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

interface Pendiente { blob: Blob; url: string; fecha: string | null }

export function Ficha({ id, perfil, nombres, geo, oculta, onElegir, onCambio, onCerrar }: {
  id: string | null;               // null = alta nueva
  perfil: Perfil | null;           // null = sin sesión (solo lectura)
  nombres: Map<string, string>;
  geo: Geo;
  oculta: boolean;                 // se oculta (sin desmontar) mientras se elige en el mapa
  onElegir: (desde: [number, number] | null) => Promise<[number, number] | null>;
  onCambio: (irA?: string) => void;
  onCerrar: () => void;
}) {
  const { toast, dialogo } = useUi();
  const nuevo = id === null;
  const rol = perfil?.rol;
  const aprobado = rol === 'lector' || rol === 'editor' || rol === 'admin';
  const editor = rol === 'editor' || rol === 'admin';
  const admin = rol === 'admin';

  const [arbol, setArbol] = useState<Arbol | null>(null);
  const [form, setForm] = useState<Form>(vacio);
  const [hist, setHist] = useState<Historial[] | null>(null);
  const [fotos, setFotos] = useState<Foto[] | null>(null);
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [cargando, setCargando] = useState(!nuevo);
  const inputFoto = useRef<HTMLInputElement>(null);
  const inputFotoPos = useRef<HTMLInputElement>(null);

  const set = (k: keyof Form, v: string) => setForm(f => ({ ...f, [k]: v }));
  const gpsOk = geo.pos && geo.precision !== null && geo.precision <= PRECISION_OK;

  async function cargar() {
    if (nuevo) return;
    setCargando(true);
    try {
      const a = await repo.obtener(id);
      setArbol(a);
      if (a) setForm(aForm(a));
      if (aprobado) repo.historial(id).then(setHist).catch(() => setHist([]));
      repo.fotos(id).then(setFotos).catch(() => setFotos([]));
    } catch (e) { toast((e as Error).message); }
    finally { setCargando(false); }
  }

  // Las fichas existentes se abren en modo lectura; "Editar" muestra el formulario
  const [editando, setEditando] = useState(false);

  useEffect(() => {
    setPendientes([]); setHist(null); setFotos(null); setArbol(null); setEditando(false);
    if (nuevo) {
      setForm({ ...vacio, ...(gpsOk ? { lat: geo.pos![0].toFixed(7), lng: geo.pos![1].toFixed(7) } : {}) });
    } else cargar();
  }, [id]); // eslint-disable-line

  const coords = useMemo(() => {
    const lat = Number(form.lat.replace(',', '.')), lng = Number(form.lng.replace(',', '.'));
    return form.lat && form.lng && isFinite(lat) && isFinite(lng) ? [lat, lng] as [number, number] : null;
  }, [form.lat, form.lng]);

  // "Usar mi ubicación": promedia ~10 lecturas del GPS (unos 10 s) para ubicar mejor el árbol
  const [promedio, setPromedio] = useState<{ n: number; precision: number } | null>(null);
  const detenerPromedio = useRef<(() => void) | null>(null);
  useEffect(() => () => detenerPromedio.current?.(), []);

  async function usarMiUbicacion() {
    if (geo.error && !geo.pos) return toast(geo.error);
    setPromedio({ n: 0, precision: geo.precision ?? 0 });
    const { resultado, detener } = promediar({
      maxLecturas: 10, maxSegundos: 15,
      onProgreso: p => setPromedio({ n: p.n, precision: p.precision })
    });
    detenerPromedio.current = detener;
    try {
      const r = await resultado;
      if (!r) return toast('No se pudo obtener la ubicación');
      if (r.precision > PRECISION_OK) {
        const ok = await dialogo({
          titulo: 'Ubicación poco precisa',
          texto: `Después de ${r.n} lecturas el margen de error es de ±${fmtDist(r.precision)}. Conviene moverte a un lugar más despejado o ubicar el pin en el mapa. ¿Usarla igual?`,
          ok: 'Usar igual'
        });
        if (!ok) return;
      }
      setForm(f => ({ ...f, lat: r.lat.toFixed(7), lng: r.lng.toFixed(7) }));
      toast(`Ubicación promediada de ${r.n} lecturas (±${fmtDist(r.precision)})`);
    } catch (e) { toast((e as Error).message); }
    finally { setPromedio(null); detenerPromedio.current = null; }
  }

  async function elegirEnMapa() {
    const p = await onElegir(coords || (gpsOk ? geo.pos : null));
    if (p) setForm(f => ({ ...f, lat: p[0].toFixed(7), lng: p[1].toFixed(7) }));
  }

  async function agregarFotos(files: FileList | null, usarPosicion: boolean) {
    if (!files?.length) return;
    setOcupado(true);
    try {
      for (const file of Array.from(files)) {
        const exif = await leerExif(file);
        if (usarPosicion) {
          if (exif.lat !== null && exif.lng !== null) {
            setForm(f => ({ ...f, lat: exif.lat!.toFixed(7), lng: exif.lng!.toFixed(7) }));
            toast(enZona(exif.lat, exif.lng) ? 'Ubicación tomada de la foto' : 'Ubicación tomada de la foto (queda fuera de Guaymallén)');
          } else toast('La foto no tiene ubicación GPS guardada');
        }
        const jpeg = await comprimir(file);
        if (nuevo) setPendientes(p => [...p, { blob: jpeg, url: URL.createObjectURL(jpeg), fecha: exif.fecha }]);
        else await repo.subirFoto(id, jpeg, exif.fecha);
      }
      if (!nuevo) { setFotos(await repo.fotos(id)); toast('Foto subida'); }
    } catch (e) { toast((e as Error).message); }
    finally { setOcupado(false); }
  }

  async function borrarFoto(f: Foto) {
    if (!(await dialogo({ titulo: 'Borrar foto', texto: 'No se puede deshacer.', ok: 'Borrar', peligro: true }))) return;
    try { await repo.borrarFoto(f); setFotos(x => x?.filter(y => y.id !== f.id) ?? null); }
    catch (e) { toast((e as Error).message); }
  }

  async function guardar() {
    const d = aInput(form);
    if (!d.especie) return toast('Falta la especie');
    if (!coords || Math.abs(d.lat) > 90 || Math.abs(d.lng) > 180) return toast('Faltan las coordenadas o son inválidas');
    if (!enZona(d.lat, d.lng) && !(await dialogo({ titulo: 'Fuera de Guaymallén', texto: 'La ubicación queda fuera del departamento. ¿Guardar igual?', ok: 'Guardar' }))) return;
    setOcupado(true);
    try {
      if (nuevo) {
        const a = await repo.crear(d);
        for (const p of pendientes) await repo.subirFoto(a.id, p.blob, p.fecha);
        toast(`Árbol ${a.id} dado de alta`);
        onCambio('/arbol/' + a.id);
      } else {
        await repo.actualizar(id, d);
        toast('Cambios guardados');
        setEditando(false);
        onCambio();
        await cargar();
      }
    } catch (e) { toast((e as Error).message); }
    finally { setOcupado(false); }
  }

  async function baja() {
    const motivo = await dialogo({
      titulo: `Dar de baja ${id}`, texto: 'Deja de verse en el mapa, pero queda guardado con su historial y se puede reactivar.',
      input: { placeholder: 'Motivo (ej. extraído, caído)' }, ok: 'Dar de baja', peligro: true
    });
    if (motivo === null) return;
    try { await repo.setActivo(id!, false, String(motivo)); toast(`${id} dado de baja`); onCambio(); await cargar(); }
    catch (e) { toast((e as Error).message); }
  }

  async function reactivar() {
    try { await repo.setActivo(id!, true); toast('Reactivado'); onCambio(); await cargar(); }
    catch (e) { toast((e as Error).message); }
  }

  const ro = !editor || (arbol !== null && !arbol.activo);
  const verFicha = !!arbol && (ro || !editando);
  const hayCambios = !!arbol && editando && JSON.stringify(form) !== JSON.stringify(aForm(arbol));

  function cancelarEdicion() {
    if (arbol) setForm(aForm(arbol));
    setEditando(false);
  }

  /** Salir (al mapa o cancelar la edición) sin perder cambios por un toque accidental */
  async function confirmarDescarte(): Promise<boolean> {
    const hay = nuevo ? !!(form.especie || pendientes.length) : hayCambios;
    if (!hay) return true;
    return !!(await dialogo({ titulo: 'Descartar cambios', texto: 'Hay cambios sin guardar. Si salís, se pierden.', ok: 'Descartar', peligro: true }));
  }
  const campo = (k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <div>
      <label htmlFor={'f_' + k}>{label}</label>
      <input id={'f_' + k} className="f" value={form[k]} readOnly={ro} onChange={e => set(k, e.target.value)} {...extra} />
    </div>
  );

  const fecha = (iso: string | null) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }) : null);
  const distanciaAVos = gpsOk && arbol ? fmtDist(dist(geo.pos!, [arbol.lat, arbol.lng])) : null;
  const comoLlegar = arbol ? `https://www.google.com/maps/dir/?api=1&destination=${arbol.lat},${arbol.lng}&travelmode=walking` : '';

  const seccionFotos = (
    <section className="seccion">
      <div className="seccion-cab">
        <h3>Fotos</h3>
        {editor && (arbol?.activo ?? true) && (
          <button className="btn" disabled={ocupado} onClick={() => inputFoto.current?.click()}>
            <span className="ic">{Icono.camara}</span>{ocupado ? 'Procesando…' : 'Agregar foto'}
          </button>
        )}
      </div>
      <input ref={inputFoto} type="file" accept="image/*" multiple hidden onChange={e => { agregarFotos(e.target.files, false); e.target.value = ''; }} />
      <div className="galeria">
        {nuevo && pendientes.map((p, i) => <figure key={i}><img src={p.url} alt="" /><figcaption>Se sube al guardar</figcaption></figure>)}
        {!nuevo && fotos === null && <p className="muted">Cargando fotos…</p>}
        {!nuevo && fotos?.length === 0 && (
          <p className="muted vacio">{editor ? 'Todavía no tiene fotos. Una foto ayuda a reconocerlo cuando hay varios árboles juntos.' : 'Todavía no tiene fotos.'}</p>
        )}
        {fotos?.map(f => (
          <figure key={f.id}>
            <a href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={`Foto de ${id}`} loading="lazy" /></a>
            <figcaption>
              <span>{fmtFecha(f.tomada_en || f.creado_en)}{f.subida_por && nombres.get(f.subida_por) ? `, ${nombres.get(f.subida_por)}` : ''}</span>
              {admin && <button className="link-danger" onClick={() => borrarFoto(f)}>Borrar</button>}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );

  return (
    <section className={'panel' + (oculta ? ' oculto' : '')} aria-label="Ficha del árbol">
      <div className="phead">
        <button className="iconbtn" onClick={async () => { if (await confirmarDescarte()) onCerrar(); }} aria-label="Volver al mapa">{Icono.atras}<span>Mapa</span></button>
        <h2 className="grow">{nuevo ? 'Nuevo árbol' : editando ? 'Editando' : 'Ficha del árbol'}</h2>
        {arbol && !ro && (editando
          ? <button className="phead-accion" onClick={async () => { if (await confirmarDescarte()) cancelarEdicion(); }}>Cancelar</button>
          : <button className="phead-accion" onClick={() => setEditando(true)}>{Icono.lapiz}Editar</button>)}
      </div>
      <div className="pbody">
        {cargando && <p className="muted">Cargando…</p>}
        {!cargando && !nuevo && !arbol && <p>No existe el árbol {id}{!aprobado ? ', o fue dado de baja' : ''}.</p>}
        {(nuevo || arbol) && (
          <>
            {arbol && (
              <header className="ficha-hero">
                <Placa id={arbol.id} tam="grande" />
                <div className="hero-texto">
                  <h1 className="especie">{arbol.especie}</h1>
                  {arbol.codigo_municipal && <p className="codigo-mun">Código municipal {arbol.codigo_municipal}</p>}
                  <div className="hero-linea">
                    <EstadoChip estado={arbol.estado} />
                    {distanciaAVos && <span className="a-vos">a {distanciaAVos} de vos</span>}
                  </div>
                </div>
              </header>
            )}

            {arbol && !arbol.activo && (
              <div className="aviso-baja">
                <span><b>Dado de baja</b>{arbol.motivo_baja ? `: ${arbol.motivo_baja}` : ''}. No aparece en el mapa.</span>
                {admin && <button className="btn" onClick={reactivar}>Reactivar</button>}
              </div>
            )}

            {/* Quien solo consulta ve una ficha técnica; quien edita, el formulario */}
            {verFicha ? (
              <>
                <dl className="datos">
                  <div><dt>Altura</dt><dd>{arbol.altura_m != null ? `${arbol.altura_m} m` : '—'}</dd></div>
                  <div><dt>Diámetro del tronco</dt><dd>{arbol.dap_cm != null ? `${arbol.dap_cm} cm` : '—'}</dd></div>
                  <div><dt>Distrito</dt><dd>{arbol.distrito || '—'}</dd></div>
                  <div><dt>Plantado</dt><dd>{fecha(arbol.fecha_plantacion) || '—'}</dd></div>
                  {(arbol.riego || arbol.implantacion) && <>
                    <div><dt>Riego</dt><dd>{arbol.riego || '—'}</dd></div>
                    <div><dt>Implantado en</dt><dd>{arbol.implantacion || '—'}</dd></div>
                  </>}
                  {(arbol.dist_acequia_m != null || arbol.dist_linea_municipal_m != null) && <>
                    <div><dt>Distancia a la acequia</dt><dd>{arbol.dist_acequia_m != null ? `${arbol.dist_acequia_m} m` : '—'}</dd></div>
                    <div><dt>Distancia a la línea municipal</dt><dd>{arbol.dist_linea_municipal_m != null ? `${arbol.dist_linea_municipal_m} m` : '—'}</dd></div>
                  </>}
                  {arbol.fecha_relevamiento && <div className="ancha"><dt>Relevado</dt><dd>{fecha(arbol.fecha_relevamiento)}</dd></div>}
                  <div className="ancha"><dt>Dirección</dt><dd>{arbol.direccion || '—'}</dd></div>
                  {arbol.observaciones && <div className="ancha"><dt>Observaciones</dt><dd>{arbol.observaciones}</dd></div>}
                </dl>
                {seccionFotos}
                <OtrosDatos datos={arbol.datos_extra} />
                <section className="seccion">
                  <h3>Ubicación</h3>
                  <p className="coords">{arbol.lat.toFixed(6)}, {arbol.lng.toFixed(6)}</p>
                  <a className="btn" href={comoLlegar} target="_blank" rel="noreferrer">Cómo llegar caminando</a>
                </section>
              </>
            ) : (
              <>
                {arbol && seccionFotos}
                <section className="seccion">
                  <h3>Datos</h3>
                  <div className="grid">
                    <div className="full">{campo('especie', 'Especie *', { list: 'especies' })}</div>
                    <div className="full">{campo('codigo_municipal', 'Código municipal', { inputMode: 'numeric' })}</div>
                    <div>
                      <label htmlFor="f_estado">Estado</label>
                      <select id="f_estado" className="f" value={form.estado} disabled={ro} onChange={e => set('estado', e.target.value)}>
                        {Object.keys(ESTADOS).map(e => <option key={e}>{e}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="f_distrito">Distrito</label>
                      <select id="f_distrito" className="f" value={form.distrito} disabled={ro} onChange={e => set('distrito', e.target.value)}>
                        <option value="">—</option>
                        {DISTRITOS.map(d => <option key={d}>{d}</option>)}
                      </select>
                    </div>
                    {campo('altura_m', 'Altura (m)', { inputMode: 'decimal' })}
                    {campo('dap_cm', 'Diámetro del tronco (cm)', { inputMode: 'decimal' })}
                    <div className="full">{campo('fecha_plantacion', 'Fecha de plantación', { type: 'date' })}</div>
                    <div className="full">{campo('direccion', 'Dirección o referencia')}</div>
                    <div>
                      <label htmlFor="f_riego">Riego</label>
                      <select id="f_riego" className="f" value={form.riego} disabled={ro} onChange={e => set('riego', e.target.value)}>
                        <option value="">—</option>
                        {[...new Set([...RIEGO, form.riego].filter(Boolean))].map(o => <option key={o}>{o}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="f_implantacion">Implantado en</label>
                      <select id="f_implantacion" className="f" value={form.implantacion} disabled={ro} onChange={e => set('implantacion', e.target.value)}>
                        <option value="">—</option>
                        {[...new Set([...IMPLANTACION, form.implantacion].filter(Boolean))].map(o => <option key={o}>{o}</option>)}
                      </select>
                    </div>
                    {campo('dist_acequia_m', 'Distancia a la acequia (m)', { inputMode: 'decimal' })}
                    {campo('dist_linea_municipal_m', 'Distancia a la línea municipal (m)', { inputMode: 'decimal' })}
                    <div className="full">{campo('fecha_relevamiento', 'Fecha de relevamiento', { type: 'date' })}</div>
                    <div className="full">
                      <label htmlFor="f_obs">Observaciones</label>
                      <textarea id="f_obs" className="f" value={form.observaciones} readOnly={ro} onChange={e => set('observaciones', e.target.value)} />
                    </div>
                  </div>
                  <datalist id="especies">
                    {['Morera', 'Plátano', 'Fresno americano', 'Olmo', 'Acacia visco', 'Paraíso', 'Aguaribay', 'Jacarandá', 'Tipa', 'Álamo', 'Sin identificar'].map(e => <option key={e} value={e} />)}
                  </datalist>
                </section>

                <section className="seccion">
                  <h3>Ubicación</h3>
                  <div className="grid">
                    {campo('lat', 'Latitud', { inputMode: 'decimal' })}
                    {campo('lng', 'Longitud', { inputMode: 'decimal' })}
                  </div>
                  {!ro && (
                    <div className="row ubic">
                      <button className="btn" onClick={usarMiUbicacion} disabled={!!promedio}>
                        Usar mi ubicación{geo.precision !== null ? ` (±${fmtDist(geo.precision)})` : ''}
                      </button>
                      <button className="btn" onClick={elegirEnMapa}>Elegir en el mapa</button>
                      {nuevo && <button className="btn" onClick={() => inputFotoPos.current?.click()}>Tomar de una foto</button>}
                    </div>
                  )}
                  {promedio && (
                    <div className="promedio" role="status">
                      <span className="grow">Quedate quieto junto al árbol. {promedio.n} de 10 lecturas{promedio.n ? `, ±${fmtDist(promedio.precision)}` : ''}</span>
                      <button className="btn" onClick={() => detenerPromedio.current?.()} disabled={!promedio.n}>Listo</button>
                      <div className="barrita"><span style={{ width: `${promedio.n * 10}%` }} /></div>
                    </div>
                  )}
                  <input ref={inputFotoPos} type="file" accept="image/*" hidden onChange={e => { agregarFotos(e.target.files, true); e.target.value = ''; }} />
                </section>

                {nuevo && seccionFotos}
                {arbol && <OtrosDatos datos={arbol.datos_extra} />}

                {editor && (arbol?.activo ?? true) && (
                  <div className="acciones">
                    <button className="btn pri grande" disabled={ocupado || (!nuevo && !hayCambios)} onClick={guardar}>{nuevo ? 'Dar de alta' : 'Guardar cambios'}</button>
                    {!nuevo && <button className="btn grande" onClick={async () => { if (await confirmarDescarte()) cancelarEdicion(); }}>Cancelar</button>}
                    {admin && !nuevo && <button className="btn danger" onClick={baja}>Dar de baja</button>}
                  </div>
                )}
              </>
            )}

            {!nuevo && !perfil && (
              <p className="muted small pie">Para cargar cambios o ver el historial, <a href="#/ingresar">ingresá con tu cuenta</a>.</p>
            )}

            {!nuevo && aprobado && arbol && (
              <section className="seccion">
                <h3>Historial</h3>
                <p className="muted small">Última modificación: {nombres.get(arbol.modificado_por || '') || 'sin dato'}, {fmtFecha(arbol.modificado_en)}</p>
                {hist === null ? <p className="muted">Cargando…</p> : !hist.length ? <p className="muted">Sin cambios registrados.</p> : (
                  <ol className="hist">
                    {hist.map(h => (
                      <li key={h.id}>
                        <div><b className="accion">{h.accion}</b> <span className="muted">{nombres.get(h.usuario || '') || 'sin usuario'}, {fmtFecha(h.fecha)}</span></div>
                        {h.cambios && Object.entries(h.cambios).filter(([k]) => ETIQUETAS[k]).map(([k, c]) => (
                          <div key={k} className="cambio"><span className="muted">{ETIQUETAS[k]}</span> <s>{fmtValor(c.antes)}</s> {fmtValor(c.despues)}</div>
                        ))}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const fmtValor = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : v === true ? 'sí' : v === false ? 'no' : String(v));
