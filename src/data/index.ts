import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import type { Repo } from '../types';
import { crearDemoRepo } from './demoRepo';
import { crearSupabaseRepo } from './supabaseRepo';

function crear(): Repo {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return crearDemoRepo();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(SUPABASE_URL)) {
    throw new Error(`VITE_SUPABASE_URL no es válida: "${SUPABASE_URL}". Tiene que ser como https://xxxx.supabase.co (Project Settings > API > Project URL).`);
  }
  return crearSupabaseRepo(SUPABASE_URL.replace(/\/$/, ''), SUPABASE_ANON_KEY);
}

/** Con URL y clave de Supabase configuradas usa la base compartida; si no, modo demo */
export const repo: Repo = crear();
