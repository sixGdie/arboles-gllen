import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type { Arbol, ArbolLigero, Cambio, Estado, Foto, Grupo, Historial, Perfil, Repo } from '../types';
import { CENTRO } from '../config';

/**
 * Modo demo: todo queda en este navegador (localStorage + IndexedDB para fotos).
 * Sirve para mostrar la app sin configurar Supabase. No es compartido.
 */
const K = { arboles: 'demo_arboles_v1', hist: 'demo_hist_v1', fotos: 'demo_fotos_v1' };
const YO: Perfil = { id: 'demo', email: 'demo@demo', nombre: 'Usuario demo', rol: 'admin' };

const leer = <T>(k: string, d: T): T => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
};
const guardar = (k: string, v: unknown) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ }
};

function semilla(): Arbol[] {
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const especies = ['Morera', 'Plátano', 'Fresno americano', 'Olmo', 'Acacia visco', 'Paraíso', 'Aguaribay', 'Jacarandá', 'Tipa', 'Álamo'];
  const calles = ['Bandera de los Andes', 'Libertad', 'Elpidio González', 'Carril Godoy Cruz', 'Sarmiento'];
  const estados: Estado[] = ['Bueno', 'Bueno', 'Bueno', 'Regular', 'Regular', 'Malo', 'Seco'];
  const ahora = new Date().toISOString();
  return Array.from({ length: 40 }, (_, i) => ({
    id: 'A-' + String(i + 1).padStart(4, '0'),
    especie: pick(especies),
    estado: pick(estados),
    distrito: 'Villa Nueva',
    altura_m: Math.round((4 + rnd() * 18) * 10) / 10,
    dap_cm: Math.round(15 + rnd() * 80),
    fecha_plantacion: `${1960 + Math.floor(rnd() * 60)}-0${1 + Math.floor(rnd() * 9)}-15`,
    direccion: `${pick(calles)} ${100 + Math.floor(rnd() * 900)}`,
    observaciones: null,
    lat: +(CENTRO[0] + (rnd() - 0.5) * 0.012).toFixed(6),
    lng: +(CENTRO[1] + (rnd() - 0.5) * 0.014).toFixed(6),
    activo: true,
    motivo_baja: null,
    codigo_municipal: null, riego: 'Acequia', implantacion: 'Vereda', dist_acequia_m: null,
    dist_linea_municipal_m: null, fecha_relevamiento: null, datos_extra: null,
    modificado_en: ahora,
    modificado_por: null
  }));
}

const CAMPOS_DIFF = ['codigo_municipal', 'especie', 'estado', 'distrito', 'altura_m', 'dap_cm', 'fecha_plantacion', 'direccion', 'observaciones',
  'riego', 'implantacion', 'dist_acequia_m', 'dist_linea_municipal_m', 'fecha_relevamiento', 'lat', 'lng', 'activo', 'motivo_baja'] as const;

function diff(antes: Partial<Arbol>, despues: Partial<Arbol>) {
  const c: Record<string, Cambio> = {};
  for (const k of CAMPOS_DIFF) {
    if (!(k in despues)) continue;
    const a = antes[k] ?? null, d = despues[k] ?? null;
    if (String(a) !== String(d)) c[k] = { antes: a, despues: d };
  }
  return c;
}

const ligero = (a: Arbol): ArbolLigero =>
  ({ id: a.id, especie: a.especie, estado: a.estado, lat: a.lat, lng: a.lng, altura_m: a.altura_m, codigo_municipal: a.codigo_municipal });

export function crearDemoRepo(): Repo {
  const arboles = (): Arbol[] => {
    let a = leer<Arbol[] | null>(K.arboles, null);
    if (!a) { a = semilla(); guardar(K.arboles, a); }
    return a;
  };
  const hist = () => leer<Historial[]>(K.hist, []);
  const log = (arbol_id: string, accion: string, cambios: Record<string, Cambio> | null) => {
    const h = hist();
    h.push({ id: Date.now() + Math.random(), arbol_id, accion, cambios, usuario: YO.id, fecha: new Date().toISOString() });
    guardar(K.hist, h);
  };
  const sigId = (lista: Arbol[]) =>
    'A-' + String(lista.reduce((m, x) => Math.max(m, parseInt(x.id.slice(2)) || 0), 0) + 1).padStart(4, '0');

  const repo: Repo = {
    modo: 'demo',
    onAuth(cb) { setTimeout(() => cb(YO), 0); return () => {}; },
    async login() {}, async registrar() {}, async recuperar() {}, async logout() {}, async cambiarPassword() {},

    async area(c, zoom) {
      const dentro = arboles().filter(a => a.activo && a.lat >= c.minLat && a.lat <= c.maxLat && a.lng >= c.minLng && a.lng <= c.maxLng);
      if (zoom >= 17 || dentro.length <= 2000) return { modo: 'arboles', total: dentro.length, items: dentro.slice(0, 6000).map(ligero) };
      // misma grilla que el servidor (~60 px de pantalla por celda)
      const celda = (60 * 360) / (256 * 2 ** Math.round(zoom));
      const celdas = new Map<string, Grupo & { sLat: number; sLng: number }>();
      for (const a of dentro) {
        const k = Math.floor(a.lat / celda) + ':' + Math.floor(a.lng / celda);
        let g = celdas.get(k);
        if (!g) { g = { lat: 0, lng: 0, total: 0, Bueno: 0, Regular: 0, Malo: 0, Seco: 0, sLat: 0, sLng: 0 }; celdas.set(k, g); }
        g.total++; g[a.estado]++; g.sLat += a.lat; g.sLng += a.lng;
      }
      const items = [...celdas.values()].map(({ sLat, sLng, ...g }) => ({ ...g, lat: sLat / g.total, lng: sLng / g.total }));
      return { modo: 'grupos', total: dentro.length, items };
    },
    async cercanos(lat, lng, limite = 8) {
      const k = Math.cos((lat * Math.PI) / 180);
      return arboles()
        .filter(a => a.activo && Math.abs(a.lat - lat) < 0.02 && Math.abs(a.lng - lng) < 0.024)
        .map(a => ({ a, d: (a.lat - lat) ** 2 + ((a.lng - lng) * k) ** 2 }))
        .sort((x, y) => x.d - y.d).slice(0, limite).map(x => ligero(x.a));
    },
    async buscar(q) {
      const t = q.trim().toUpperCase();
      const idApp = /^\d{1,6}$/.test(t) ? 'A-' + t.padStart(4, '0') : t;
      const lista = arboles();
      return lista.find(a => a.id.toUpperCase() === idApp) || lista.find(a => a.codigo_municipal?.toUpperCase() === t) || null;
    },
    async totalActivos() { return arboles().filter(a => a.activo).length; },
    async obtener(id) { return arboles().find(a => a.id === id) || null; },
    async crear(input, accion = 'alta') {
      const lista = arboles();
      const { id: idPedido, ...datos } = input;
      const id = idPedido && !lista.some(a => a.id === idPedido) ? idPedido : sigId(lista);
      const a: Arbol = {
        codigo_municipal: null, riego: null, implantacion: null, dist_acequia_m: null, dist_linea_municipal_m: null,
        fecha_relevamiento: null, datos_extra: null,
        ...datos, id, activo: true, motivo_baja: null, modificado_en: new Date().toISOString(), modificado_por: YO.id
      } as Arbol;
      lista.push(a);
      guardar(K.arboles, lista);
      log(id, accion, null);
      return a;
    },
    async actualizar(id, input, accion = 'modificación') {
      const lista = arboles();
      const i = lista.findIndex(a => a.id === id);
      if (i < 0) throw new Error('No existe el árbol ' + id);
      const { id: _x, ...datos } = input;
      const c = diff(lista[i], datos);
      if (!Object.keys(c).length) return lista[i];
      lista[i] = { ...lista[i], ...datos, modificado_en: new Date().toISOString(), modificado_por: YO.id };
      guardar(K.arboles, lista);
      log(id, accion, c);
      return lista[i];
    },
    async setActivo(id, activo, motivo) {
      const lista = arboles();
      const i = lista.findIndex(a => a.id === id);
      const nuevo = { activo, motivo_baja: activo ? null : motivo || null };
      const c = diff(lista[i], nuevo);
      lista[i] = { ...lista[i], ...nuevo, modificado_en: new Date().toISOString(), modificado_por: YO.id };
      guardar(K.arboles, lista);
      log(id, activo ? 'reactivación' : 'baja', c);
    },
    async historial(id) {
      return hist().filter(h => h.arbol_id === id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    },
    async importar(filas, onProgreso) {
      // en lote: se lee y se guarda una sola vez (con miles de filas, de a una sería muy lento)
      const lista = arboles();
      const h = hist();
      const ahora = new Date().toISOString();
      let nuevos = 0, actualizados = 0;
      for (const f of filas) {
        const i = lista.findIndex(a => (f.id && a.id === f.id) || (f.codigo_municipal && a.codigo_municipal === f.codigo_municipal));
        const { id: _x, ...datos } = f;
        if (i >= 0) {
          const c = diff(lista[i], datos);
          lista[i] = { ...lista[i], ...datos, datos_extra: { ...(lista[i].datos_extra || {}), ...(datos.datos_extra || {}) }, modificado_en: ahora, modificado_por: YO.id } as Arbol;
          if (Object.keys(c).length) h.push({ id: Math.random(), arbol_id: lista[i].id, accion: 'importación', cambios: c, usuario: YO.id, fecha: ahora });
          actualizados++;
        } else {
          const id = f.id && !lista.some(a => a.id === f.id) ? f.id : sigId(lista);
          lista.push({
            codigo_municipal: null, riego: null, implantacion: null, dist_acequia_m: null, dist_linea_municipal_m: null,
            fecha_relevamiento: null, datos_extra: null,
            ...datos, id, activo: true, motivo_baja: null, modificado_en: ahora, modificado_por: YO.id
          } as Arbol);
          h.push({ id: Math.random(), arbol_id: id, accion: 'importación', cambios: null, usuario: YO.id, fecha: ahora });
          nuevos++;
        }
      }
      guardar(K.arboles, lista);
      guardar(K.hist, h);
      onProgreso?.(filas.length, filas.length);
      return { nuevos, actualizados };
    },

    async fotos(arbolId) {
      const meta = leer<Omit<Foto, 'url'>[]>(K.fotos, []).filter(f => f.arbol_id === arbolId);
      const out: Foto[] = [];
      for (const f of meta.sort((a, b) => b.creado_en.localeCompare(a.creado_en))) {
        const blob = await idbGet<Blob>('foto:' + f.path);
        if (blob) out.push({ ...f, url: URL.createObjectURL(blob) });
      }
      return out;
    },
    async subirFoto(arbolId, jpeg, tomadaEn) {
      const path = `${arbolId}/${Date.now()}.jpg`;
      await idbSet('foto:' + path, jpeg);
      const meta = leer<Omit<Foto, 'url'>[]>(K.fotos, []);
      meta.push({ id: path, arbol_id: arbolId, path, tomada_en: tomadaEn, subida_por: YO.id, creado_en: new Date().toISOString() });
      guardar(K.fotos, meta);
    },
    async fotosPrincipales(ids) {
      const out: Record<string, string> = {};
      const meta = leer<Omit<Foto, 'url'>[]>(K.fotos, []).sort((a, b) => b.creado_en.localeCompare(a.creado_en));
      for (const id of ids) {
        const f = meta.find(m => m.arbol_id === id);
        const blob = f && await idbGet<Blob>('foto:' + f.path);
        if (blob) out[id] = URL.createObjectURL(blob);
      }
      return out;
    },
    async borrarFoto(f) {
      await idbDel('foto:' + f.path);
      guardar(K.fotos, leer<Omit<Foto, 'url'>[]>(K.fotos, []).filter(x => x.path !== f.path));
    },

    async perfiles() { return [YO]; },
    async setRol() { throw new Error('En modo demo hay un solo usuario'); },
    async reset() {
      for (const f of leer<Omit<Foto, 'url'>[]>(K.fotos, [])) await idbDel('foto:' + f.path);
      Object.values(K).forEach(k => localStorage.removeItem(k));
    }
  };
  return repo;
}
