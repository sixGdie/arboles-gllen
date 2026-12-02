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

## 2. Conectar Supabase (datos compartidos)

1. Creá una cuenta y un proyecto en [supabase.com](https://supabase.com) (plan gratis). Conviene usar un email institucional.
2. **SQL Editor → New query**: pegá todo `supabase/schema.sql` y tocá **Run**.
3. **Authentication → URL Configuration**: en *Site URL* poné el link de GitHub Pages (`https://USUARIO.github.io/arboles/`). Así los emails de confirmación y de recuperar contraseña vuelven a la app.
4. **Project Settings → API**: copiá la *Project URL* y la clave *anon public*.
5. En GitHub: **Settings → Secrets and variables → Actions → pestaña Variables → New repository variable**:
   - `VITE_SUPABASE_URL` = la Project URL
   - `VITE_SUPABASE_ANON_KEY` = la clave anon
   
   (La clave *anon* está pensada para ir en la web; la seguridad la dan los permisos de la base. La *service_role* no la pongas nunca.)
6. **Actions → Publicar → Run workflow** para que se vuelva a publicar con esos datos.
7. Entrá a la app, tocá **Crear cuenta** y confirmá el email.
8. Hacete administrador: en **SQL Editor** ejecutá
   ```sql
   update perfiles set rol = 'admin' where email = 'tu-email@...';
   ```
9. Listo. El resto del equipo crea su cuenta desde la app y vos los aprobás en **Menú → Usuarios**.

### Roles

| Rol | Puede |
|---|---|
| Pendiente | Nada: espera aprobación |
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

Menú → **Importar árboles**. Acepta CSV, Excel (.xlsx), KML (Google Earth / My Maps) y GeoJSON.

- Las columnas se detectan por nombre (`latitud`, `lat`, `y`, `especie`, `codigo`…). Si algo no se detecta, se corrige a mano.
- **Coordenadas:** decimales (`-32,8995`), grados/minutos/segundos (`32°53'58"S`) o planas **POSGAR / Gauss-Krüger** (faja 2 para Guaymallén). Se detectan solas, y si latitud y longitud vienen invertidas se corrigen.
- **IDs:** si el archivo trae `A-0012` o `12`, se usa ese ID y, si ya existe, se actualiza. Los códigos de otro formato van a observaciones y se asigna un ID nuevo.
- Antes de importar se ve una revisión fila por fila. Las filas con error se omiten y las que tienen avisos se importan.

## 4. Desarrollo

```bash
npm install
cp .env.example .env.local   # opcional: datos de Supabase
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
