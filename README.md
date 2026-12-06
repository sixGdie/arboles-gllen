# Arbolado Guaymallén

Web app para relevar el arbolado: mapa con todos los árboles, ubicación en vivo, ficha por árbol con historial y fotos, alta/baja/modificación, importación desde archivo y usuarios con roles.

**Stack:** React + Vite + TypeScript, Leaflet/OpenStreetMap, Supabase (Postgres, Auth, Storage). Se publica como sitio estático (GitHub Pages) y se instala en el celular como app (PWA).

---

## 1. Ponerlo online (modo demo, 10 minutos)

En modo demo los datos quedan solo en el navegador de cada uno. Sirve para mostrarlo al equipo.

1. Creá un repositorio en GitHub (por ejemplo `arboles`) y subí todo el contenido de esta carpeta.
   - Desde la web: **Add file → Upload files**, arrastrá todos los archivos y carpetas (incluida `.github`) → **Commit changes**.
   - Desde la terminal: `git init && git add . && git commit -m "inicio" && git branch -M main && git remote add origin https://github.com/USUARIO/arboles.git && git push -u origin main`
2. En el repo: **Settings → Pages → Source: GitHub Actions**.
3. Andá a la pestaña **Actions**: la publicación tarda unos 2 minutos. El link queda en `https://USUARIO.github.io/arboles/`.

Desde ahí, cada cambio que subas a `main` se publica solo.

> Si al subir por la web no aparece la carpeta `.github`, creala a mano: **Add file → Create new file**, nombre `.github/workflows/deploy.yml` y pegá el contenido del archivo.

## 2. Supabase (datos compartidos)

La app ya está conectada al proyecto **arbolado-guaymallen** (región São Paulo). Los datos de conexión están en `.env.production`: la clave es la *publishable*, pública por diseño, porque la seguridad la dan los permisos de la base. La `service_role` no va nunca en el código.

El esquema está en `supabase/schema.sql`. Para recrearlo en otro proyecto: **SQL Editor → New query**, pegarlo y **Run**, y después cambiar los datos de `.env.production`.

Configuración de Auth (en el panel de Supabase, una sola vez):
1. **Authentication → URL Configuration → Site URL:** `https://sixgdie.github.io/arboles-gllen/`
2. **Authentication → Sign In / Providers → Email:** desactivar **Confirm email**. El servidor de correo gratuito de Supabase solo envía emails a los miembros del equipo de Supabase, así que nadie más podría confirmar su cuenta. Sin confirmación no se pierde seguridad: toda cuenta nueva queda *pendiente* hasta que un admin la aprueba.

Para hacer admin a alguien desde el SQL Editor:
```sql
update perfiles set rol = 'admin' where email = 'email@ejemplo.com';
```
El resto de los usuarios se aprueba desde la app, en **Menú → Usuarios**.

### Roles

| Rol | Puede |
|---|---|
| Sin cuenta (público) | Ver el mapa, las fichas y las fotos de los árboles activos |
| Pendiente | Lo mismo que el público, mientras espera aprobación |
| Lector | Ver mapa, fichas, fotos e historial |
| Editor | Además: alta, modificación, subir fotos, importar |
| Administrador | Además: dar de baja / reactivar, borrar fotos, gestionar usuarios |

Los permisos los controla la base de datos (Row Level Security), no la app: aunque alguien modifique el código, no puede saltearlos. El historial también lo escribe la base con triggers, así que siempre queda registrado quién cambió qué.

## 3. Uso

- **Mapa:** los colores indican el estado. Botón de capas arriba a la derecha para ver satélite.
- **Ubicación:** el punto azul es tu posición y el círculo, el margen de error. El "árbol más cercano" solo aparece con precisión de ±30 m o mejor. Si el punto sale naranja, la precisión es mala (en una PC es normal).
- **Alta:** *Nuevo árbol* → la ubicación se toma de tu GPS, del mapa o del GPS de una foto.
- **Fotos:** se comprimen en el celular (~300 KB) antes de subirse.
- **Baja:** es lógica. El árbol desaparece del mapa pero queda guardado con su historial y se puede reactivar.
- **Buscar:** por ID (`A-0012` o solo `12`).

### Importar

Menú → **Importar árboles**. Acepta CSV, Excel (.xlsx), KML o KMZ (Google My Maps / Google Earth) y GeoJSON.

**Desde Google My Maps:** en el mapa, menú ⋮ → *Exportar a KML/KMZ* → elegir la capa o todo el mapa → *Descargar*. El nombre de cada punto se toma como especie y las columnas de la tabla de la capa (Estado, Altura, Notas…) se detectan por nombre. Las líneas y áreas se ignoran.

- Las columnas se detectan por nombre (`latitud`, `lat`, `y`, `especie`, `codigo`…). Si algo no se detecta, se corrige a mano.
- **Coordenadas:** decimales (`-32,8995`), grados/minutos/segundos (`32°53'58"S`) o planas **POSGAR / Gauss-Krüger** (faja 2 para Guaymallén). Se detectan solas, y si latitud y longitud vienen invertidas se corrigen.
- **IDs:** si el archivo trae `A-0012` o `12`, se usa ese ID y, si ya existe, se actualiza. Los códigos de otro formato van a observaciones y se asigna un ID nuevo.
- Antes de importar se ve una revisión fila por fila. Las filas con error se omiten y las que tienen avisos se importan.

## Escala

La app está pensada para todo el arbolado de Guaymallén (~130.000 árboles). El celular nunca baja todo:
- El mapa pide solo la zona visible (`arboles_area`). Con zoom alejado, el servidor devuelve grupos ya calculados
  (cantidad por estado); de cerca, árboles sueltos con los campos mínimos.
- Los árboles cercanos (`arboles_cercanos`), la búsqueda y el total también se resuelven en la base.
- Medido con 130.000 árboles en Supabase: cada consulta tarda menos de 0,1 s y devuelve como máximo ~45 KB.

## 4. Desarrollo

```bash
npm install
cp .env.example .env.local   # opcional: vacío = modo demo en local
npm run dev                  # http://localhost:5173
npm test                     # tests de coordenadas e importador
npm run build
```

Estructura:

```
src/
  App.tsx              pantalla principal, rutas (#/arbol/ID, #/nuevo, #/importar…)
  config.ts            centro del mapa, distritos, estados, precisión mínima
  components/          Mapa, Ficha, Importador, Login/Usuarios/Cuenta, Ui
  data/                supabaseRepo (real) y demoRepo (navegador), misma interfaz
  lib/                 coords (DMS, POSGAR), importar, imagen (compresión, EXIF), geo
supabase/schema.sql    tablas, roles, RLS, triggers de historial, storage
```

**Agregar un campo** (por ejemplo "acequia"): columna en `schema.sql` (`alter table arboles add column …`), tipo en `src/types.ts`, input en `Ficha.tsx` y, si se quiere importar, en `lib/importar.ts`.

## Costos

Todo entra en los planes gratis: GitHub Pages; Supabase con 500 MB de base, 1 GB de fotos (unas 3.000) y 50.000 usuarios activos por mes. En el plan gratis, Supabase pausa el proyecto después de 7 días sin uso. Se reactiva desde el panel, y con uso diario no pasa.
