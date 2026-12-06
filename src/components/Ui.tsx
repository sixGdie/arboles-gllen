import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

interface Dialogo {
  titulo: string;
  texto?: string;
  input?: { placeholder?: string; valor?: string };
  ok?: string;
  peligro?: boolean;
}

interface UiCtx {
  toast: (msg: string) => void;
  /** Devuelve true / el texto ingresado, o null si cancela */
  dialogo: (d: Dialogo) => Promise<string | true | null>;
}

const Ctx = createContext<UiCtx>(null!);
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<number>(0);
  const [dlg, setDlg] = useState<(Dialogo & { res: (v: string | true | null) => void }) | null>(null);
  const [valor, setValor] = useState('');

  const toast = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 3000);
  }, []);

  const dialogo = useCallback((d: Dialogo) => new Promise<string | true | null>(res => {
    setValor(d.input?.valor ?? '');
    setDlg({ ...d, res });
  }), []);

  const cerrar = (v: string | true | null) => { dlg?.res(v); setDlg(null); };

  return (
    <Ctx.Provider value={{ toast, dialogo }}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
      {dlg && (
        <div className="modal" onClick={e => e.target === e.currentTarget && cerrar(null)}>
          <form className="modal-box" onSubmit={e => { e.preventDefault(); cerrar(dlg.input ? valor.trim() : true); }}>
            <h3>{dlg.titulo}</h3>
            {dlg.texto && <p className="muted">{dlg.texto}</p>}
            {dlg.input && (
              <input className="f" autoFocus value={valor} placeholder={dlg.input.placeholder}
                onChange={e => setValor(e.target.value)} style={{ marginBottom: 12 }} />
            )}
            <div className="row end">
              <button type="button" className="btn" onClick={() => cerrar(null)}>Cancelar</button>
              <button type="submit" className={'btn ' + (dlg.peligro ? 'danger' : 'pri')}>{dlg.ok || 'Aceptar'}</button>
            </div>
          </form>
        </div>
      )}
    </Ctx.Provider>
  );
}

export const Icono = {
  mira: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>,
  mas: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M12 5v14M5 12h14" /></svg>,
  atras: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M15 5l-7 7 7 7" /></svg>,
  menu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
  lapiz: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>,
  camara: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
};
