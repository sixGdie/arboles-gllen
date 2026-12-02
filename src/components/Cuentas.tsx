import { useEffect, useState } from 'react';
import type { Perfil, Rol } from '../types';
import { ROLES } from '../config';
import { repo } from '../data';
import { Icono, useUi } from './Ui';

/** Pantalla de ingreso / registro / recuperar contraseña */
export function Login({ onCerrar }: { onCerrar?: () => void }) {
  const { toast } = useUi();
  const [modo, setModo] = useState<'entrar' | 'registro' | 'recuperar'>('entrar');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [nombre, setNombre] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true);
    try {
      if (modo === 'entrar') await repo.login(email.trim(), pass);
      else if (modo === 'registro') {
        await repo.registrar(email.trim(), pass, nombre.trim());
        setMensaje('Cuenta creada. Si te llega un email de confirmación, confirmalo. Un administrador tiene que aprobarte para que puedas editar; mientras tanto podés ver el mapa.');
      } else {
        await repo.recuperar(email.trim());
        setMensaje('Si el email existe, te llega un link para elegir una contraseña nueva.');
      }
    } catch (err) { toast((err as Error).message); }
    finally { setOcupado(false); }
  }

  const form = (
      <form className="login card" onSubmit={enviar}>
        <div className="logo" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="26" r="18" fill="#2e9d4f" /><rect x="29" y="38" width="6" height="18" rx="2" fill="#6b4f33" /></svg></div>
        <h1>Arbolado Guaymallén</h1>
        {mensaje ? <p className="aviso-ok">{mensaje}</p> : (
          <>
            {modo === 'registro' && (
              <div><label htmlFor="l_nombre">Nombre y apellido</label><input id="l_nombre" className="f" required value={nombre} onChange={e => setNombre(e.target.value)} /></div>
            )}
            <div><label htmlFor="l_email">Email</label><input id="l_email" className="f" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
            {modo !== 'recuperar' && (
              <div><label htmlFor="l_pass">Contraseña</label><input id="l_pass" className="f" type="password" required minLength={6} autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} value={pass} onChange={e => setPass(e.target.value)} /></div>
            )}
            <button className="btn pri full" disabled={ocupado}>
              {ocupado ? 'Un momento…' : modo === 'entrar' ? 'Entrar' : modo === 'registro' ? 'Crear cuenta' : 'Enviar link'}
            </button>
          </>
        )}
        <div className="row center small">
          {modo !== 'entrar' && <button type="button" className="link" onClick={() => { setModo('entrar'); setMensaje(null); }}>Ya tengo cuenta</button>}
          {modo !== 'registro' && <button type="button" className="link" onClick={() => { setModo('registro'); setMensaje(null); }}>Crear cuenta</button>}
          {modo === 'entrar' && <button type="button" className="link" onClick={() => setModo('recuperar')}>Olvidé mi contraseña</button>}
        </div>
      </form>
  );
  if (!onCerrar) return <div className="centro">{form}</div>;
  return (
    <section className="panel" aria-label="Ingresar">
      <div className="phead"><button className="iconbtn" onClick={onCerrar}>{Icono.atras}<span>Mapa</span></button><h2>Ingresar</h2></div>
      <div className="centro">{form}</div>
    </section>
  );
}

export function Pendiente({ perfil }: { perfil: Perfil }) {
  return (
    <div className="centro">
      <div className="login card">
        <h1>Cuenta pendiente</h1>
        <p>Hola {perfil.nombre || perfil.email}. Tu cuenta ya está creada, pero un administrador tiene que aprobarla antes de que puedas ver el mapa.</p>
        <div className="row">
          <button className="btn" onClick={() => location.reload()}>Volver a comprobar</button>
          <button className="btn" onClick={() => repo.logout()}>Salir</button>
        </div>
      </div>
    </div>
  );
}

export function MiCuenta({ perfil, onCerrar }: { perfil: Perfil; onCerrar: () => void }) {
  const { toast } = useUi();
  const [pass, setPass] = useState('');
  return (
    <section className="panel">
      <div className="phead"><button className="iconbtn" onClick={onCerrar}>{Icono.atras}<span>Mapa</span></button><h2>Mi cuenta</h2></div>
      <div className="pbody">
        <div className="card">
          <p><b>{perfil.nombre}</b><br /><span className="muted">{perfil.email}</span></p>
          <p>Rol: {ROLES[perfil.rol]}</p>
          {repo.modo === 'demo' && <p className="muted small">Modo demo: no hay usuarios reales, tenés permisos de administrador.</p>}
        </div>
        {repo.modo === 'supabase' && (
          <>
            <form className="card" onSubmit={async e => {
              e.preventDefault();
              try { await repo.cambiarPassword(pass); setPass(''); toast('Contraseña actualizada'); }
              catch (err) { toast((err as Error).message); }
            }}>
              <h3>Cambiar contraseña</h3>
              <input className="f" type="password" minLength={6} required autoComplete="new-password" placeholder="Nueva contraseña" value={pass} onChange={e => setPass(e.target.value)} />
              <button className="btn pri" style={{ marginTop: 10 }}>Guardar</button>
            </form>
            <button className="btn full" onClick={() => repo.logout()}>Cerrar sesión</button>
          </>
        )}
      </div>
    </section>
  );
}

export function Usuarios({ perfil, onCerrar }: { perfil: Perfil; onCerrar: () => void }) {
  const { toast } = useUi();
  const [lista, setLista] = useState<Perfil[] | null>(null);
  useEffect(() => { repo.perfiles().then(setLista).catch(e => toast((e as Error).message)); }, []); // eslint-disable-line

  async function cambiar(p: Perfil, rol: Rol) {
    try {
      await repo.setRol(p.id, rol);
      setLista(l => l!.map(x => (x.id === p.id ? { ...x, rol } : x)));
      toast(`${p.nombre || p.email}: ${ROLES[rol]}`);
    } catch (e) { toast((e as Error).message); }
  }

  const pendientes = lista?.filter(p => p.rol === 'pendiente').length || 0;
  return (
    <section className="panel">
      <div className="phead"><button className="iconbtn" onClick={onCerrar}>{Icono.atras}<span>Mapa</span></button><h2>Usuarios</h2></div>
      <div className="pbody">
        {pendientes > 0 && <p className="aviso-baja">{pendientes} {pendientes === 1 ? 'cuenta espera' : 'cuentas esperan'} aprobación.</p>}
        <p className="muted small">Lector: solo ve. Editor: da de alta, modifica, sube fotos e importa. Administrador: además da de baja, borra fotos y gestiona usuarios.</p>
        {!lista ? <p className="muted">Cargando…</p> : lista.map(p => (
          <div key={p.id} className="card usuario">
            <div className="grow"><b>{p.nombre || '—'}</b><br /><span className="muted small">{p.email}</span></div>
            <select className="f rol" value={p.rol} disabled={p.id === perfil.id} onChange={e => cambiar(p, e.target.value as Rol)}>
              {(Object.keys(ROLES) as Rol[]).map(r => <option key={r} value={r}>{ROLES[r]}</option>)}
            </select>
          </div>
        ))}
      </div>
    </section>
  );
}
