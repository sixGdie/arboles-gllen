import type { Estado, Rol } from './types';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

/** Villa Nueva, cabecera de Guaymallén */
export const CENTRO: [number, number] = [-32.9, -68.778];
export const ZOOM_INICIAL = 15;

/** Rectángulo amplio alrededor de Guaymallén: fuera de esto se avisa */
export const ZONA = { minLat: -33.05, maxLat: -32.78, minLng: -68.92, maxLng: -68.5 };

/** Precisión GPS (m) mínima para "árbol más cercano" y para ubicar un alta */
export const PRECISION_OK = 30;

export const ESTADOS: Record<Estado, string> = {
  Bueno: '#2e9d4f',
  Regular: '#d9a100',
  Malo: '#e05a1a',
  Seco: '#7a6a5a'
};

/** Distritos de Guaymallén en orden alfabético ("Otro" siempre al final) */
export const DISTRITOS = [
  ...[
    'Villa Nueva',
    'San José',
    'Dorrego',
    'Belgrano',
    'Pedro Molina',
    'Bermejo',
    'Buena Nueva',
    'Capilla del Rosario',
    'Colonia Molina',
    'Colonia Segovia',
    'El Sauce',
    'Jesús Nazareno',
    'Kilómetro 8',
    'Kilómetro 11',
    'La Primavera',
    'Las Cañas',
    'Los Corralitos',
    'Nueva Ciudad',
    'Puente de Hierro',
    'Rodeo de la Cruz',
    'San Francisco del Monte'
  ].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
  'Otro'
];

export const ROLES: Record<Rol, string> = {
  pendiente: 'Pendiente de aprobación',
  lector: 'Lector (solo ver)',
  editor: 'Editor (alta y modificación)',
  admin: 'Administrador'
};

export const ETIQUETAS: Record<string, string> = {
  id: 'ID', especie: 'Especie', estado: 'Estado', distrito: 'Distrito',
  altura_m: 'Altura (m)', dap_cm: 'DAP (cm)', fecha_plantacion: 'Fecha de plantación',
  direccion: 'Dirección', observaciones: 'Observaciones', lat: 'Latitud', lng: 'Longitud',
  activo: 'Activo', motivo_baja: 'Motivo de baja', codigo_municipal: 'Código municipal', riego: 'Riego',
  implantacion: 'Implantado en', dist_acequia_m: 'Distancia a la acequia (m)', dist_linea_municipal_m: 'Distancia a la línea municipal (m)',
  fecha_relevamiento: 'Fecha de relevamiento'
};
