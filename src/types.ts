export type Estado = 'Bueno' | 'Regular' | 'Malo' | 'Seco';
export type Rol = 'pendiente' | 'lector' | 'editor' | 'admin';

export interface Arbol {
  id: string;
  especie: string;
  estado: Estado;
  distrito: string | null;
  altura_m: number | null;
  dap_cm: number | null;
  fecha_plantacion: string | null;
  direccion: string | null;
  observaciones: string | null;
  lat: number;
  lng: number;
  activo: boolean;
  motivo_baja: string | null;
  codigo_municipal: string | null;
  riego: string | null;
  implantacion: string | null;
  dist_acequia_m: number | null;
  dist_linea_municipal_m: number | null;
  fecha_relevamiento: string | null;
  datos_extra: Record<string, string> | null;
  modificado_en: string;
  modificado_por: string | null;
}

/** Lo mínimo que necesita el mapa para dibujar un árbol */
export type ArbolLigero = Pick<Arbol, 'id' | 'especie' | 'estado' | 'lat' | 'lng' | 'altura_m' | 'codigo_municipal'>;

/** Grupo calculado en el servidor (zoom alejado): posición promedio y cantidad por estado */
export interface Grupo { lat: number; lng: number; total: number; Bueno: number; Regular: number; Malo: number; Seco: number }

export type Area =
  | { modo: 'arboles'; total: number; items: ArbolLigero[] }
  | { modo: 'grupos'; total: number; items: Grupo[] };

export interface Caja { minLat: number; minLng: number; maxLat: number; maxLng: number }

/** Campos que se cargan o editan desde la app o el importador */
export type ArbolInput = Pick<Arbol,
  'especie' | 'estado' | 'distrito' | 'altura_m' | 'dap_cm' | 'fecha_plantacion' |
  'direccion' | 'observaciones' | 'lat' | 'lng'> &
  Partial<Pick<Arbol, 'codigo_municipal' | 'riego' | 'implantacion' | 'dist_acequia_m' | 'dist_linea_municipal_m' | 'fecha_relevamiento' | 'datos_extra'>> &
  { id?: string };

export interface Cambio { antes: unknown; despues: unknown }

export interface Historial {
  id: number | string;
  arbol_id: string;
  accion: string;
  cambios: Record<string, Cambio> | null;
  usuario: string | null;
  fecha: string;
}

export interface Foto {
  id: number | string;
  arbol_id: string;
  path: string;
  url: string;
  tomada_en: string | null;
  subida_por: string | null;
  creado_en: string;
}

export interface Perfil {
  id: string;
  email: string | null;
  nombre: string | null;
  rol: Rol;
}

export interface ResultadoImport { nuevos: number; actualizados: number }

/** Interfaz común: la implementan Supabase (real) y el modo demo (navegador) */
export interface Repo {
  modo: 'demo' | 'supabase';
  // Sesión
  onAuth(cb: (p: Perfil | null) => void): () => void;
  login(email: string, password: string): Promise<void>;
  registrar(email: string, password: string, nombre: string): Promise<void>;
  recuperar(email: string): Promise<void>;
  logout(): Promise<void>;
  cambiarPassword(password: string): Promise<void>;
  // Árboles: el mapa pide solo la zona visible (con miles de árboles no se baja todo)
  area(caja: Caja, zoom: number): Promise<Area>;
  cercanos(lat: number, lng: number, limite?: number): Promise<ArbolLigero[]>;
  /** Por ID de la app (A-0012 o 12) o por código municipal */
  buscar(q: string): Promise<Arbol | null>;
  totalActivos(): Promise<number>;
  obtener(id: string): Promise<Arbol | null>;
  crear(a: ArbolInput): Promise<Arbol>;
  actualizar(id: string, a: ArbolInput): Promise<Arbol>;
  setActivo(id: string, activo: boolean, motivo?: string): Promise<void>;
  historial(id: string): Promise<Historial[]>;
  importar(filas: ArbolInput[], onProgreso?: (hechas: number, total: number) => void): Promise<ResultadoImport>;
  // Fotos
  fotos(arbolId: string): Promise<Foto[]>;
  subirFoto(arbolId: string, jpeg: Blob, tomadaEn: string | null): Promise<void>;
  borrarFoto(f: Foto): Promise<void>;
  /** Última foto de cada árbol pedido: { 'A-0001': url } (los que no tienen foto no aparecen) */
  fotosPrincipales(ids: string[]): Promise<Record<string, string>>;
  // Usuarios
  perfiles(): Promise<Perfil[]>;
  setRol(id: string, rol: Rol): Promise<void>;
  /** Solo demo: vuelve a los datos de ejemplo */
  reset?(): Promise<void>;
}
