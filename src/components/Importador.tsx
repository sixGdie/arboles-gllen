import { useMemo, useState } from 'react';
import { repo } from '../data';
import { DISTRITOS } from '../config';
import type { Sistema } from '../lib/coords';
import { DESTINOS, detectarMapeo, leerArchivo, procesar, type Destino, type Mapeo, type Tabla } from '../lib/importar';
import { Icono, useUi } from './Ui';

const NOMBRES: Record<Destino, string> = {
  id: 'ID de la app (opcional)', codigo_municipal: 'Código municipal', especie: 'Especie', estado: 'Estado', distrito: 'Distrito', altura_m: 'Altura (m)',
  dap_cm: 'DAP (cm)', fecha_plantacion: 'Fecha plantación', direccion: 'Dirección', observaciones: 'Observaciones',
  riego: 'Riego', implantacion: 'Implantación', dist_acequia_m: 'Distancia a la acequia (m)',
  dist_linea_municipal_m: 'Distancia a la línea municipal (m)', fecha_relevamiento: 'Fecha de relevamiento',
  lat: 'Latitud / Y / Norte *', lng: 'Longitud / X / Este *'
};

export function Importador({ onCerrar, onCambio }: { onCerrar: () => void; onCambio: () => void }) {
  const { toast, dialogo } = useUi();
  const [archivo, setArchivo] = useState<string>('');
  const [tabla, setTabla] = useState<Tabla | null>(null);
  const [mapeo, setMapeo] = useState<Mapeo>({});
  const [sistema, setSistema] = useState<Sistema>('auto');
  const [soloProblemas, setSoloProblemas] = useState(false);
  const [estado, setEstado] = useState<'idle' | 'leyendo' | 'importando'>('idle');
  const [resultado, setResultado] = useState<string | null>(null);
  const [progreso, setProgreso] = useState<{ hechas: number; total: number } | null>(null);

  async function elegir(f: File | undefined) {
    if (!f) return;
    setEstado('leyendo'); setResultado(null);
    try {
      const t = await leerArchivo(f);
      if (!t.filas.length) throw new Error(t.ignorados ? 'El archivo no tiene puntos: solo líneas o áreas' : 'El archivo no tiene filas');
      setTabla(t); setArchivo(f.name); setMapeo(detectarMapeo(t.columnas));
    } catch (e) { toast((e as Error).message); setTabla(null); }
    finally { setEstado('idle'); }
  }

  const filas = useMemo(() => (tabla && mapeo.lat && mapeo.lng ? procesar(tabla, mapeo, sistema, DISTRITOS) : []), [tabla, mapeo, sistema]);
  const validas = filas.filter(f => f.dato);
  const conError = filas.length - validas.length;
  const conAviso = filas.filter(f => f.dato && f.avisos.length).length;
  const actualiza = validas.filter(f => f.dato!.id || f.dato!.codigo_municipal).length;
  const combinadas = tabla ? tabla.filas.length - filas.length : 0;
  const sistemaDetectado = useMemo(() => {
    if (!tabla || !mapeo.lat || !mapeo.lng) return '';
    const raw = tabla.filas.find(f => f[mapeo.lat!] !== '' && f[mapeo.lat!] != null);
    if (!raw) return '';
    const v = Math.abs(Number(String(raw[mapeo.lat!]).replace(',', '.')));
    return isFinite(v) && v > 1000 ? 'planas (POSGAR)' : 'geográficas (grados)';
  }, [tabla, mapeo]);

  async function importar() {
    const ok = await dialogo({
      titulo: `Importar ${validas.length} árboles`,
      texto: `${validas.length - actualiza} sin código${actualiza ? ` y ${actualiza} con ID o código municipal (si ya existen en el mapa se actualizan, no se duplican)` : ''}.` +
        (conError ? ` ${conError} filas con error no se importan.` : ''),
      ok: 'Importar'
    });
    if (!ok) return;
    setEstado('importando');
    try {
      setProgreso({ hechas: 0, total: validas.length });
      const r = await repo.importar(validas.map(f => f.dato!), (hechas, total) => setProgreso({ hechas, total }));
      setResultado(`Listo: ${r.nuevos} nuevos y ${r.actualizados} actualizados.`);
      setTabla(null);
      onCambio();
    } catch (e) { toast((e as Error).message); }
    finally { setEstado('idle'); setProgreso(null); }
  }

  const vista = (soloProblemas ? filas.filter(f => f.errores.length || f.avisos.length) : filas).slice(0, 200);

  return (
    <section className="panel" aria-label="Importar árboles">
      <div className="phead">
        <button className="iconbtn" onClick={onCerrar}>{Icono.atras}<span>Mapa</span></button>
        <h2>Importar árboles</h2>
      </div>
      <div className="pbody ancho">
        {resultado && <div className="aviso-ok">{resultado}</div>}
        <div className="card">
          <h3>1. Archivo</h3>
          <p className="muted small">CSV, Excel (.xlsx), KML o KMZ (Google My Maps o Google Earth) y GeoJSON. En CSV y Excel, la primera fila tiene que tener los nombres de las columnas.</p>
          <label className="btn pri filebtn">
            {estado === 'leyendo' ? 'Leyendo…' : archivo ? 'Elegir otro archivo' : 'Elegir archivo'}
            <input type="file" accept=".csv,.txt,.xlsx,.kml,.kmz,.geojson,.json" hidden onChange={e => { elegir(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {archivo && tabla && <span className="muted small" style={{ marginLeft: 8 }}>{archivo}: {tabla.filas.length} puntos</span>}
          {tabla?.ignorados ? <p className="muted small">{tabla.ignorados === 1 ? 'Se ignoró 1 elemento que no es un punto' : `Se ignoraron ${tabla.ignorados} elementos que no son puntos`} (líneas o áreas).</p> : null}
        </div>

        {tabla && (
          <>
            <div className="card">
              <h3>2. Columnas</h3>
              <p className="muted small">Ya están detectadas por nombre; corregí las que hagan falta.</p>
              <div className="grid">
                {DESTINOS.map(d => (
                  <div key={d}>
                    <label htmlFor={'m_' + d}>{NOMBRES[d]}</label>
                    <select id={'m_' + d} className="f" value={mapeo[d] || ''} onChange={e => setMapeo(m => ({ ...m, [d]: e.target.value || undefined }))}>
                      <option value="">— no importar —</option>
                      {tabla.columnas.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h3>3. Sistema de coordenadas</h3>
              <select className="f" value={sistema} onChange={e => setSistema(e.target.value as Sistema)}>
                <option value="auto">Detectar automáticamente{sistemaDetectado ? ` (parecen ${sistemaDetectado})` : ''}</option>
                <option value="decimal">Grados (decimales o grados/minutos/segundos)</option>
                <option value="posgar2">POSGAR / Gauss-Krüger faja 2 (Guaymallén)</option>
                <option value="posgar1">POSGAR / Gauss-Krüger faja 1</option>
              </select>
            </div>

            {(!mapeo.lat || !mapeo.lng) ? <p className="aviso-baja">Elegí las columnas de latitud y longitud para continuar.</p> : (
              <div className="card">
                <div className="row between">
                  <h3>4. Revisión</h3>
                  <label className="small check"><input type="checkbox" checked={soloProblemas} onChange={e => setSoloProblemas(e.target.checked)} /> Solo filas con problemas</label>
                </div>
                <p className="resumen">
                  <span className="ok">{validas.length} se importan</span>
                  {conAviso > 0 && <span className="warn">{conAviso} con avisos</span>}
                  {conError > 0 && <span className="err">{conError} con errores (se omiten)</span>}
                  {combinadas > 0 && <span className="muted">{combinadas} filas repetidas combinadas</span>}
                </p>
                <div className="scroll">
                  <table className="tabla">
                    <thead><tr><th>Fila</th><th>ID / código</th><th>Especie</th><th>Estado</th><th>Lat</th><th>Lng</th><th>Observaciones</th></tr></thead>
                    <tbody>
                      {vista.map(f => (
                        <tr key={f.n} className={f.errores.length ? 'err' : f.avisos.length ? 'warn' : ''}>
                          <td>{f.n}</td>
                          <td>{f.dato?.id || f.dato?.codigo_municipal || 'nuevo'}</td>
                          <td>{f.dato?.especie}</td>
                          <td>{f.dato?.estado}</td>
                          <td className="num">{f.dato?.lat.toFixed(6)}</td>
                          <td className="num">{f.dato?.lng.toFixed(6)}</td>
                          <td className="small">
                            {[...f.errores, ...f.avisos].join('. ')}
                            {f.combinadas ? <span className="muted block">Unido con {f.combinadas - 1} {f.combinadas === 2 ? 'fila repetida' : 'filas repetidas'}</span> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filas.length > 200 && <p className="muted small">Se muestran las primeras 200 filas.</p>}
              </div>
            )}

            {mapeo.lat && mapeo.lng && (
              // Barra fija abajo: el botón queda siempre a mano, sin bajar por toda la vista previa
              <div className="barra-importar">
                <div className="grow small">
                  {progreso
                    ? <><b>Importando {progreso.hechas.toLocaleString('es-AR')} de {progreso.total.toLocaleString('es-AR')}</b><span className="block muted">No cierres la app hasta que termine.</span></>
                    : <><b>{validas.length.toLocaleString('es-AR')} árboles</b> listos para importar</>}
                  {conError > 0 && <span className="block err-txt">{conError} con errores se omiten</span>}
                </div>
                <button className="btn pri grande" disabled={!validas.length || estado === 'importando'} onClick={importar}>
                  {estado === 'importando' ? (progreso ? `${Math.round((progreso.hechas / progreso.total) * 100)}%` : 'Importando…') : 'Importar'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
