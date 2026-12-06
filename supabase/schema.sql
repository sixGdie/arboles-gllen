-- =====================================================================
-- Arbolado Guaymallén: esquema completo para Supabase
-- Ejecutar una vez en SQL Editor > New query.
-- Se puede volver a ejecutar sin romper nada (es idempotente).
-- =====================================================================

-- Funciones internas (permisos y triggers) en un esquema que la API REST no expone
create schema if not exists privado;
grant usage on schema privado to authenticated;

-- ---------- Roles y perfiles ----------
-- pendiente: se registró pero un admin todavía no lo aprobó (no ve nada)
-- lector:    ve el mapa y las fichas
-- editor:    además da de alta, modifica, sube fotos e importa
-- admin:     además da de baja/reactiva, borra fotos y gestiona usuarios
do $$ begin
  create type rol_usuario as enum ('pendiente','lector','editor','admin');
exception when duplicate_object then null; end $$;

create table if not exists perfiles (
  id        uuid primary key references auth.users(id) on delete cascade,
  email     text,
  nombre    text,
  rol       rol_usuario not null default 'pendiente',
  creado_en timestamptz not null default now()
);

create or replace function privado.mi_rol() returns rol_usuario
language sql stable security definer set search_path = public, privado as $$
  select rol from perfiles where id = auth.uid()
$$;

create or replace function privado.puede_editar() returns boolean
language sql stable security definer set search_path = public, privado as $$
  select coalesce(mi_rol() in ('editor','admin'), false)
$$;

create or replace function privado.es_admin() returns boolean
language sql stable security definer set search_path = public, privado as $$
  select coalesce(mi_rol() = 'admin', false)
$$;

create or replace function privado.puede_ver() returns boolean
language sql stable security definer set search_path = public, privado as $$
  select coalesce(mi_rol() in ('lector','editor','admin'), false)
$$;

-- Cada usuario nuevo de Auth obtiene un perfil "pendiente"
create or replace function privado.crear_perfil() returns trigger
language plpgsql security definer set search_path = public, privado as $$
begin
  insert into perfiles (id, email, nombre)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function privado.crear_perfil();

-- Solo un admin cambia roles. Nadie se cambia el rol a sí mismo.
create or replace function privado.proteger_rol() returns trigger
language plpgsql security definer set search_path = public, privado as $$
begin
  -- auth.uid() nulo = consola SQL de Supabase (se permite, para crear el primer admin)
  if new.rol is distinct from old.rol and auth.uid() is not null then
    if not privado.es_admin() then raise exception 'Solo un administrador puede cambiar roles'; end if;
    if new.id = auth.uid() then raise exception 'No podés cambiar tu propio rol'; end if;
  end if;
  return new;
end $$;

drop trigger if exists proteger_rol on perfiles;
create trigger proteger_rol before update on perfiles
  for each row execute function privado.proteger_rol();

alter table perfiles enable row level security;
drop policy if exists perfiles_ver on perfiles;
create policy perfiles_ver on perfiles for select to authenticated
  using (id = auth.uid() or privado.puede_ver());
drop policy if exists perfiles_editar on perfiles;
create policy perfiles_editar on perfiles for update to authenticated
  using (id = auth.uid() or privado.es_admin()) with check (id = auth.uid() or privado.es_admin());

-- ---------- Árboles ----------
create sequence if not exists arboles_seq;

create table if not exists arboles (
  id               text primary key default ('A-' || lpad(nextval('arboles_seq')::text, 4, '0')),
  especie          text not null,
  estado           text not null default 'Bueno' check (estado in ('Bueno','Regular','Malo','Seco')),
  distrito         text,
  altura_m         numeric(5,1),
  dap_cm           numeric(6,1),
  fecha_plantacion date,
  direccion        text,
  observaciones    text,
  lat              double precision not null check (lat between -90 and 90),
  lng              double precision not null check (lng between -180 and 180),
  activo           boolean not null default true,       -- baja lógica: nunca se borra
  motivo_baja      text,
  codigo_municipal text,                               -- código del inventario municipal (ej. "Id Sitio")
  riego            text,                               -- Acequia / Sin acequia
  implantacion     text,                               -- Vereda / Fondo de acequia / No se observa
  dist_acequia_m   numeric(8,2),
  dist_linea_municipal_m numeric(8,2),
  fecha_relevamiento date,
  datos_extra      jsonb,                              -- otras columnas del archivo importado
  creado_en        timestamptz not null default now(),
  creado_por       uuid references perfiles(id) default auth.uid(),
  modificado_en    timestamptz not null default now(),
  modificado_por   uuid references perfiles(id) default auth.uid()
);
create index if not exists arboles_activo_idx on arboles (activo);
create unique index if not exists arboles_codigo_municipal_uk on arboles (codigo_municipal) where codigo_municipal is not null;
-- (para bases creadas con una versión anterior de este archivo)
alter table arboles add column if not exists codigo_municipal text;
alter table arboles add column if not exists riego text;
alter table arboles add column if not exists implantacion text;
alter table arboles add column if not exists dist_acequia_m numeric(8,2);
alter table arboles add column if not exists dist_linea_municipal_m numeric(8,2);
alter table arboles add column if not exists fecha_relevamiento date;
alter table arboles add column if not exists datos_extra jsonb;

create table if not exists arboles_historial (
  id       bigint generated always as identity primary key,
  arbol_id text not null references arboles(id) on delete cascade,
  accion   text not null,          -- alta | modificación | baja | reactivación | importación
  cambios  jsonb,                  -- {campo: {antes, despues}}
  usuario  uuid references perfiles(id),
  fecha    timestamptz not null default now()
);
create index if not exists historial_arbol_idx on arboles_historial (arbol_id, fecha desc);

-- Antes de modificar: sello de quién/cuándo, y la baja solo la hace un admin
create or replace function privado.arboles_antes_update() returns trigger
language plpgsql security definer set search_path = public, privado as $$
begin
  if new.activo is distinct from old.activo and auth.uid() is not null and not privado.es_admin() then
    raise exception 'Solo un administrador puede dar de baja o reactivar árboles';
  end if;
  if new.activo then new.motivo_baja := null; end if;
  new.id := old.id;
  new.creado_en := old.creado_en;
  new.creado_por := old.creado_por;
  new.modificado_en := now();
  new.modificado_por := auth.uid();
  return new;
end $$;

drop trigger if exists arboles_antes_update on arboles;
create trigger arboles_antes_update before update on arboles
  for each row execute function privado.arboles_antes_update();

-- Historial automático: lo escribe la base, no la app, así no se puede saltear
create or replace function privado.arboles_historial_trg() returns trigger
language plpgsql security definer set search_path = public, privado as $$
declare
  c jsonb;
  acc text;
begin
  if tg_op = 'INSERT' then
    insert into arboles_historial (arbol_id, accion, usuario)
    values (new.id, coalesce(nullif(current_setting('arboles.accion', true), ''), 'alta'), auth.uid());
    return new;
  end if;

  select jsonb_object_agg(n.key, jsonb_build_object('antes', o.value, 'despues', n.value))
    into c
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) o using (key)
   where n.value is distinct from o.value
     and n.key not in ('modificado_en', 'modificado_por');

  if c is null then return new; end if;

  acc := case
    when old.activo and not new.activo then 'baja'
    when not old.activo and new.activo then 'reactivación'
    else coalesce(nullif(current_setting('arboles.accion', true), ''), 'modificación')
  end;
  insert into arboles_historial (arbol_id, accion, cambios, usuario) values (new.id, acc, c, auth.uid());
  return new;
end $$;

drop trigger if exists arboles_historial_trg on arboles;
create trigger arboles_historial_trg after insert or update on arboles
  for each row execute function privado.arboles_historial_trg();

alter table arboles enable row level security;
alter table arboles_historial enable row level security;

drop policy if exists arboles_ver on arboles;
create policy arboles_ver on arboles for select to authenticated using (privado.puede_ver());
drop policy if exists arboles_alta on arboles;
create policy arboles_alta on arboles for insert to authenticated with check (privado.puede_editar());
drop policy if exists arboles_modificar on arboles;
create policy arboles_modificar on arboles for update to authenticated
  using (privado.puede_editar()) with check (privado.puede_editar());
-- Sin política DELETE: nadie borra físicamente desde la app.

drop policy if exists historial_ver on arboles_historial;
create policy historial_ver on arboles_historial for select to authenticated using (privado.puede_ver());
-- Sin políticas de escritura: solo el trigger escribe el historial.

-- Importación masiva: si el árbol ya existe (por ID o por código municipal) se actualiza; si no, se crea.
-- Marca el historial como "importación" y deja la secuencia de IDs al día.
create or replace function public.importar_arboles(filas jsonb) returns jsonb
language plpgsql security invoker set search_path = public, privado as $$
declare
  f jsonb;
  nuevos int := 0;
  actualizados int := 0;
  destino text;
begin
  if not puede_editar() then raise exception 'Sin permiso para importar'; end if;
  perform set_config('arboles.accion', 'importación', true);

  for f in select * from jsonb_array_elements(filas) loop
    destino := null;
    if (f->>'id') is not null then
      select id into destino from arboles where id = f->>'id';
    end if;
    if destino is null and nullif(f->>'codigo_municipal', '') is not null then
      select id into destino from arboles where codigo_municipal = f->>'codigo_municipal';
    end if;

    if destino is not null then
      update arboles set
        codigo_municipal = coalesce(nullif(f->>'codigo_municipal', ''), codigo_municipal),
        especie = coalesce(f->>'especie', especie),
        estado = coalesce(f->>'estado', estado),
        distrito = coalesce(f->>'distrito', distrito),
        altura_m = coalesce((f->>'altura_m')::numeric, altura_m),
        dap_cm = coalesce((f->>'dap_cm')::numeric, dap_cm),
        fecha_plantacion = coalesce((f->>'fecha_plantacion')::date, fecha_plantacion),
        direccion = coalesce(f->>'direccion', direccion),
        observaciones = coalesce(f->>'observaciones', observaciones),
        riego = coalesce(f->>'riego', riego),
        implantacion = coalesce(f->>'implantacion', implantacion),
        dist_acequia_m = coalesce((f->>'dist_acequia_m')::numeric, dist_acequia_m),
        dist_linea_municipal_m = coalesce((f->>'dist_linea_municipal_m')::numeric, dist_linea_municipal_m),
        fecha_relevamiento = coalesce((f->>'fecha_relevamiento')::date, fecha_relevamiento),
        datos_extra = case when f->'datos_extra' is null or jsonb_typeof(f->'datos_extra') = 'null' then datos_extra
                           else coalesce(datos_extra, '{}'::jsonb) || (f->'datos_extra') end,
        lat = (f->>'lat')::float8,
        lng = (f->>'lng')::float8
      where id = destino;
      actualizados := actualizados + 1;
    else
      insert into arboles (id, codigo_municipal, especie, estado, distrito, altura_m, dap_cm, fecha_plantacion, direccion, observaciones,
                           riego, implantacion, dist_acequia_m, dist_linea_municipal_m, fecha_relevamiento, datos_extra, lat, lng)
      values (
        coalesce(f->>'id', nuevo_id_arbol()),
        nullif(f->>'codigo_municipal', ''),
        f->>'especie', coalesce(f->>'estado', 'Bueno'), f->>'distrito',
        (f->>'altura_m')::numeric, (f->>'dap_cm')::numeric, (f->>'fecha_plantacion')::date,
        f->>'direccion', f->>'observaciones',
        f->>'riego', f->>'implantacion', (f->>'dist_acequia_m')::numeric, (f->>'dist_linea_municipal_m')::numeric,
        (f->>'fecha_relevamiento')::date,
        case when jsonb_typeof(f->'datos_extra') = 'object' then f->'datos_extra' end,
        (f->>'lat')::float8, (f->>'lng')::float8);
      nuevos := nuevos + 1;
    end if;
  end loop;

  perform set_config('arboles.accion', '', true);
  perform setval('arboles_seq', greatest(
    (select coalesce(max(substring(id from '^A-(\d+)$')::int), 0) from arboles), 1),
    exists (select 1 from arboles where id ~ '^A-\d+$'));

  return jsonb_build_object('nuevos', nuevos, 'actualizados', actualizados);
end $$;

revoke execute on function public.importar_arboles(jsonb) from public, anon;
grant execute on function public.importar_arboles(jsonb) to authenticated;

-- ---------- Fotos ----------
create table if not exists arboles_fotos (
  id         bigint generated always as identity primary key,
  arbol_id   text not null references arboles(id) on delete cascade,
  path       text not null unique,       -- ruta dentro del bucket "fotos"
  tomada_en  timestamptz,                -- fecha EXIF si la tiene
  subida_por uuid references perfiles(id) default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index if not exists fotos_arbol_idx on arboles_fotos (arbol_id, creado_en desc);

alter table arboles_fotos enable row level security;
drop policy if exists fotos_ver on arboles_fotos;
create policy fotos_ver on arboles_fotos for select to authenticated using (privado.puede_ver());
drop policy if exists fotos_alta on arboles_fotos;
create policy fotos_alta on arboles_fotos for insert to authenticated with check (privado.puede_editar());
drop policy if exists fotos_borrar on arboles_fotos;
create policy fotos_borrar on arboles_fotos for delete to authenticated using (privado.es_admin());

-- Bucket privado: las fotos solo se ven con sesión iniciada
insert into storage.buckets (id, name, public) values ('fotos', 'fotos', false)
  on conflict (id) do nothing;

drop policy if exists fotos_obj_ver on storage.objects;
create policy fotos_obj_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and privado.puede_ver());
drop policy if exists fotos_obj_alta on storage.objects;
create policy fotos_obj_alta on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and privado.puede_editar());
drop policy if exists fotos_obj_borrar on storage.objects;
create policy fotos_obj_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and privado.es_admin());

-- Permisos de las funciones internas: las políticas RLS necesitan EXECUTE en las de permisos
revoke all on all functions in schema privado from public, anon, authenticated;
grant execute on function privado.mi_rol(), privado.puede_editar(), privado.es_admin(), privado.puede_ver() to authenticated;

-- ---------- Lectura pública ----------
-- Cualquiera (con o sin sesión) ve los árboles activos y sus fotos.
-- Historial, perfiles y árboles dados de baja siguen siendo solo para usuarios aprobados.
drop policy if exists arboles_ver_publico on arboles;
create policy arboles_ver_publico on arboles for select to anon, authenticated using (activo);

drop policy if exists fotos_ver_publico on arboles_fotos;
create policy fotos_ver_publico on arboles_fotos for select to anon, authenticated
  using (exists (select 1 from arboles a where a.id = arbol_id and a.activo));

drop policy if exists fotos_obj_ver_publico on storage.objects;
create policy fotos_obj_ver_publico on storage.objects for select to anon, authenticated
  using (bucket_id = 'fotos' and exists (
    select 1 from public.arboles_fotos f join public.arboles a on a.id = f.arbol_id
    where f.path = storage.objects.name and a.activo));

-- ---------- Primer administrador ----------
-- Después de crear tu usuario desde la app (o en Authentication > Users),
-- ejecutá esta línea con tu email para hacerte admin:
-- update perfiles set rol = 'admin' where email = 'tu-email@guaymallen.gob.ar';
-- ---------- Consultas por zona (para miles de árboles) ----------
-- La app nunca baja todo: pide solo la zona visible. Con zoom alejado el servidor devuelve
-- grupos ya calculados (cantidad por estado), así el celular recibe pocos cientos de elementos.
create index if not exists arboles_activos_lat_lng_idx on arboles (lat, lng) where activo;

create or replace function public.arboles_area(min_lat float8, min_lng float8, max_lat float8, max_lng float8, zoom int)
returns jsonb language plpgsql stable security invoker set search_path = public, privado as $$
declare
  n int;
  celda float8;
begin
  select count(*) into n from arboles
   where activo and lat between min_lat and max_lat and lng between min_lng and max_lng;

  -- de cerca o con pocos árboles: árboles sueltos (solo los campos que usa el mapa)
  if zoom >= 17 or n <= 2000 then
    return jsonb_build_object('modo', 'arboles', 'total', n, 'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'especie', especie, 'estado', estado, 'lat', lat, 'lng', lng,
                                          'altura_m', altura_m, 'codigo_municipal', codigo_municipal))
        from (select id, especie, estado, lat, lng, altura_m, codigo_municipal from arboles
               where activo and lat between min_lat and max_lat and lng between min_lng and max_lng
               limit 6000) t), '[]'::jsonb));
  end if;

  -- de lejos: grilla de ~60 px de pantalla; cada celda es un grupo con su cantidad por estado
  celda := 60 * 360.0 / (256 * power(2, zoom));
  return jsonb_build_object('modo', 'grupos', 'total', n, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('lat', g.lat, 'lng', g.lng, 'total', g.total,
             'Bueno', g.bueno, 'Regular', g.regular, 'Malo', g.malo, 'Seco', g.seco))
      from (select avg(lat) lat, avg(lng) lng, count(*) total,
                   count(*) filter (where estado = 'Bueno') bueno, count(*) filter (where estado = 'Regular') regular,
                   count(*) filter (where estado = 'Malo') malo, count(*) filter (where estado = 'Seco') seco
              from arboles
             where activo and lat between min_lat and max_lat and lng between min_lng and max_lng
             group by floor(lat / celda), floor(lng / celda)) g), '[]'::jsonb));
end $$;

-- Árboles más cercanos a un punto (dentro de ~2 km), del más cercano al más lejano
create or replace function public.arboles_cercanos(p_lat float8, p_lng float8, limite int default 8)
returns jsonb language sql stable security invoker set search_path = public, privado as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'especie', especie, 'estado', estado, 'lat', lat, 'lng', lng,
                                               'altura_m', altura_m, 'codigo_municipal', codigo_municipal)), '[]'::jsonb)
    from (select id, especie, estado, lat, lng, altura_m, codigo_municipal from arboles
           where activo and lat between p_lat - 0.02 and p_lat + 0.02 and lng between p_lng - 0.024 and p_lng + 0.024
           order by power(lat - p_lat, 2) + power((lng - p_lng) * cos(radians(p_lat)), 2)
           limit least(greatest(limite, 1), 50)) t
$$;

grant execute on function public.arboles_area(float8, float8, float8, float8, int) to anon, authenticated;
grant execute on function public.arboles_cercanos(float8, float8, int) to anon, authenticated;

-- Políticas: (select función()) se evalúa una vez por consulta y no una vez por fila (clave con 100.000+ filas)
drop policy if exists arboles_ver on arboles;
create policy arboles_ver on arboles for select to authenticated using ((select privado.puede_ver()));
drop policy if exists arboles_alta on arboles;
create policy arboles_alta on arboles for insert to authenticated with check ((select privado.puede_editar()));
drop policy if exists arboles_modificar on arboles;
create policy arboles_modificar on arboles for update to authenticated
  using ((select privado.puede_editar())) with check ((select privado.puede_editar()));
drop policy if exists historial_ver on arboles_historial;
create policy historial_ver on arboles_historial for select to authenticated using ((select privado.puede_ver()));
drop policy if exists fotos_ver on arboles_fotos;
create policy fotos_ver on arboles_fotos for select to authenticated using ((select privado.puede_ver()));
drop policy if exists fotos_alta on arboles_fotos;
create policy fotos_alta on arboles_fotos for insert to authenticated with check ((select privado.puede_editar()));
drop policy if exists fotos_borrar on arboles_fotos;
create policy fotos_borrar on arboles_fotos for delete to authenticated using ((select privado.es_admin()));

-- ---------- IDs sin recortar desde A-10000 ----------
-- lpad recorta los textos más largos que el ancho pedido: lpad('10000', 4, '0') = '1000'.
create or replace function public.nuevo_id_arbol() returns text
language sql volatile security invoker set search_path = public as $$
  select 'A-' || lpad(n::text, greatest(4, length(n::text)), '0') from (select nextval('arboles_seq') n) s
$$;
grant execute on function public.nuevo_id_arbol() to authenticated;
revoke execute on function public.nuevo_id_arbol() from anon;
alter table arboles alter column id set default public.nuevo_id_arbol();

-- ---------- Políticas unificadas (una por rol) e índices de claves foráneas ----------
drop policy if exists arboles_ver_publico on arboles;
drop policy if exists arboles_ver on arboles;
create policy arboles_ver_publico on arboles for select to anon using (activo);
create policy arboles_ver on arboles for select to authenticated using (activo or (select privado.puede_ver()));

drop policy if exists fotos_ver_publico on arboles_fotos;
drop policy if exists fotos_ver on arboles_fotos;
create policy fotos_ver_publico on arboles_fotos for select to anon
  using (exists (select 1 from arboles a where a.id = arbol_id and a.activo));
create policy fotos_ver on arboles_fotos for select to authenticated
  using ((select privado.puede_ver()) or exists (select 1 from arboles a where a.id = arbol_id and a.activo));

drop policy if exists perfiles_ver on perfiles;
create policy perfiles_ver on perfiles for select to authenticated
  using (id = (select auth.uid()) or (select privado.puede_ver()));
drop policy if exists perfiles_editar on perfiles;
create policy perfiles_editar on perfiles for update to authenticated
  using (id = (select auth.uid()) or (select privado.es_admin()))
  with check (id = (select auth.uid()) or (select privado.es_admin()));

create index if not exists arboles_creado_por_idx on arboles (creado_por);
create index if not exists arboles_modificado_por_idx on arboles (modificado_por);
create index if not exists fotos_subida_por_idx on arboles_fotos (subida_por);
create index if not exists historial_usuario_idx on arboles_historial (usuario);
