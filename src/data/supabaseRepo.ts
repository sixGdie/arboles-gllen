import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Arbol, ArbolInput, ArbolLigero, Area, Foto, Historial, Perfil, Repo, ResultadoImport, Rol } from '../types';

/** Traduce los errores más comunes de Supabase a algo entendible */
export function traducir(e: unknown): Error {
  const m = (e as { message?: string })?.message || String(e);
  const tabla: [RegExp, string][] = [
    [/row-level security|permission denied/i, 'No tenés permiso para esta acción'],
    [/Invalid login credentials/i, 'Email o contraseña incorrectos'],
    [/Email not confirmed/i, 'Tenés que confirmar tu email: revisá tu correo'],
    [/User already registered/i, 'Ya existe una cuenta con ese email'],
    [/Password should be at least/i, 'La contraseña debe tener al menos 6 caracteres'],
    [/rate limit/i, 'Demasiados intentos, esperá unos minutos'],
    [/Failed to fetch|NetworkError/i, 'Sin conexión con el servidor'],
    [/duplicate key/i, 'Ya existe un registro con ese ID']
  ];
  for (const [re, txt] of tabla) if (re.test(m)) return new Error(txt);
  return new Error(m);
}

const ok = <T>(r: { data: T; error: unknown }): T => {
  if (r.error) throw traducir(r.error);
  return r.data;
};

export function crearSupabaseRepo(url: string, key: string): Repo {
  const sb: SupabaseClient = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });

  async function perfilDe(uid: string): Promise<Perfil | null> {
    const r = await sb.from('perfiles').select('id,email,nombre,rol').eq('id', uid).maybeSingle();
    return (r.data as Perfil) || null;
  }

  const limpiar = (a: ArbolInput) => {
    const { id: _id, ...resto } = a;
    return resto;
  };

  return {
    modo: 'supabase',

    onAuth(cb) {
      const emitir = (uid: string | undefined) => {
        if (!uid) return cb(null);
        // fuera del callback de Supabase, para no bloquear su lock interno
        setTimeout(async () => cb(await perfilDe(uid)), 0);
      };
      sb.auth.getSession().then(({ data }) => emitir(data.session?.user.id));
      const { data } = sb.auth.onAuthStateChange((ev, s) => {
        if (ev === 'INITIAL_SESSION') return;
        // link de "olvidé mi contraseña": llevar a Mi cuenta para elegir una nueva
        if (ev === 'PASSWORD_RECOVERY') setTimeout(() => { location.hash = '#/cuenta'; }, 0);
        emitir(s?.user.id);
      });
      return () => data.subscription.unsubscribe();
    },
    async login(email, password) {
      const r = await sb.auth.signInWithPassword({ email, password });
      if (r.error) throw traducir(r.error);
    },
    async registrar(email, password, nombre) {
      const r = await sb.auth.signUp({
        email, password,
        options: { data: { nombre }, emailRedirectTo: location.href.split('#')[0] }
      });
      if (r.error) throw traducir(r.error);
    },
    async recuperar(email) {
      const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
      if (r.error) throw traducir(r.error);
    },
    async logout() { await sb.auth.signOut(); },
    async cambiarPassword(password) {
      const r = await sb.auth.updateUser({ password });
      if (r.error) throw traducir(r.error);
    },

    async area(c, zoom) {
      return ok(await sb.rpc('arboles_area', {
        min_lat: c.minLat, min_lng: c.minLng, max_lat: c.maxLat, max_lng: c.maxLng, zoom: Math.round(zoom)
      })) as Area;
    },
    async cercanos(lat, lng, limite = 8) {
      return ok(await sb.rpc('arboles_cercanos', { p_lat: lat, p_lng: lng, limite })) as ArbolLigero[];
    },
    async buscar(q) {
      const t = q.trim().toUpperCase();
      if (!/^[A-Z0-9._-]+$/.test(t)) return null;
      const idApp = /^\d{1,6}$/.test(t) ? 'A-' + t.padStart(4, '0') : t;
      const porId = ok(await sb.from('arboles').select('*').eq('id', idApp).maybeSingle()) as Arbol | null;
      if (porId) return porId;
      return ok(await sb.from('arboles').select('*').eq('codigo_municipal', q.trim()).maybeSingle()) as Arbol | null;
    },
    async totalActivos() {
      const r = await sb.from('arboles').select('id', { count: 'exact', head: true }).eq('activo', true);
      if (r.error) throw traducir(r.error);
      return r.count ?? 0;
    },
    async obtener(id) {
      return ok(await sb.from('arboles').select('*').eq('id', id).maybeSingle()) as Arbol | null;
    },
    async crear(a) {
      return ok(await sb.from('arboles').insert(limpiar(a)).select().single()) as Arbol;
    },
    async actualizar(id, a) {
      return ok(await sb.from('arboles').update(limpiar(a)).eq('id', id).select().single()) as Arbol;
    },
    async setActivo(id, activo, motivo) {
      ok(await sb.from('arboles').update({ activo, motivo_baja: activo ? null : motivo || null }).eq('id', id).select('id').single());
    },
    async historial(id) {
      return ok(await sb.from('arboles_historial').select('*').eq('arbol_id', id).order('fecha', { ascending: false })) as Historial[];
    },
    async importar(filas, onProgreso) {
      const total: ResultadoImport = { nuevos: 0, actualizados: 0 };
      // de a 500 filas por llamada: cada lote es una transacción; si uno falla, los anteriores ya quedaron guardados
      for (let i = 0; i < filas.length; i += 500) {
        let r: ResultadoImport;
        try {
          r = ok(await sb.rpc('importar_arboles', { filas: filas.slice(i, i + 500) })) as ResultadoImport;
        } catch (e) {
          throw new Error(`${(e as Error).message}. Se importaron ${total.nuevos + total.actualizados} de ${filas.length} antes del error; podés volver a importar el archivo sin que se dupliquen.`);
        }
        total.nuevos += r.nuevos;
        total.actualizados += r.actualizados;
        onProgreso?.(Math.min(i + 500, filas.length), filas.length);
      }
      return total;
    },

    async fotos(arbolId) {
      const filas = ok(await sb.from('arboles_fotos').select('*').eq('arbol_id', arbolId).order('creado_en', { ascending: false })) as Omit<Foto, 'url'>[];
      if (!filas.length) return [];
      const firmadas = ok(await sb.storage.from('fotos').createSignedUrls(filas.map(f => f.path), 3600));
      return filas.map((f, i) => ({ ...f, url: firmadas?.[i]?.signedUrl || '' }));
    },
    async subirFoto(arbolId, jpeg, tomadaEn) {
      const path = `${arbolId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const up = await sb.storage.from('fotos').upload(path, jpeg, { contentType: 'image/jpeg' });
      if (up.error) throw traducir(up.error);
      const r = await sb.from('arboles_fotos').insert({ arbol_id: arbolId, path, tomada_en: tomadaEn });
      if (r.error) {
        await sb.storage.from('fotos').remove([path]);
        throw traducir(r.error);
      }
    },
    async fotosPrincipales(ids) {
      if (!ids.length) return {};
      const filas = ok(await sb.from('arboles_fotos').select('arbol_id,path,creado_en').in('arbol_id', ids).order('creado_en', { ascending: false })) as { arbol_id: string; path: string }[];
      const primera = new Map<string, string>();
      for (const f of filas) if (!primera.has(f.arbol_id)) primera.set(f.arbol_id, f.path);
      if (!primera.size) return {};
      const paths = [...primera.values()];
      const firmadas = ok(await sb.storage.from('fotos').createSignedUrls(paths, 3600));
      const out: Record<string, string> = {};
      [...primera.keys()].forEach((id, i) => { const u = firmadas?.[i]?.signedUrl; if (u) out[id] = u; });
      return out;
    },
    async borrarFoto(f) {
      ok(await sb.from('arboles_fotos').delete().eq('id', f.id).select('id').single());
      await sb.storage.from('fotos').remove([f.path]);
    },

    async perfiles() {
      return ok(await sb.from('perfiles').select('id,email,nombre,rol').order('email')) as Perfil[];
    },
    async setRol(id: string, rol: Rol) {
      ok(await sb.from('perfiles').update({ rol }).eq('id', id).select('id').single());
    }
  };
}
