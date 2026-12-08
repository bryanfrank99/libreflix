# Libreflix

Aplicación web de streaming estilo Netflix construida con **React + Vite**.

- Frontend SPA con catálogo, búsqueda, detalle, “Mi lista”, “Continuar viendo” y reproductor HLS/MP4.
- Backend serverless en `api/` para proteger claves y resolver/proxy de streams.
- Sin base de datos ni cuentas: la persistencia del usuario se guarda en `localStorage`.

> Proyecto con identidad propia (“Libreflix”), inspirado en la UX de Netflix.

## Qué hace

- **Catálogo desde TMDB** (tendencias, populares, top, en emisión, estrenos).
- **Reproducción por TMDB ID** usando API-TVSHOW (`/api/tvshow`) y resolución de fuentes.
- **Player compatible con HLS y MP4** (`hls.js` + `<video>` nativo), con fallback entre fuentes.
- **Idiomas** ES/PT/EN en la UI.
- **Datos locales**: continuar viendo, mi lista, reacciones y preferencias.
- **Anuncios Adsterra** integrados en frontend (popunder/social bar/banners/native/smartlink).

## Arquitectura rápida

### Frontend
- `src/App.jsx`: estado principal, catálogo, navegación, selección/reproducción.
- `src/components/Player.jsx`: reproductor, fallback de fuentes, progreso, siguiente episodio.
- `src/api/catalog.js` + `src/api/tmdb.js`: carga de catálogo/metadatos TMDB.
- `src/api/tvshow.js`: consulta a `/api/tvshow` y normaliza fuentes reproducibles.

### Backend (`api/`)
- `api/tmdb.js`: proxy a TMDB (inyecta token en servidor).
- `api/tvshow.js`: proxy a API-TVSHOW (inyecta `x-api-key` en servidor) y sella URLs firmadas.
- `api/resolve.js`: resuelve Vidara a HLS (`/api/stream`).
- `api/playmogo/resolve.js`: extrae MP4 real de embeds DoodStream/Playmogo (`/e/` o `/d/`) desde links entregados por API-TVSHOW.
- `api/stream.js`: proxy de HLS/MP4 con soporte `Range`, reescritura de playlists `.m3u8` y reintento de links MP4 expirados (403/410).
- `api/_lib/streamToken.js`: tokens stateless (AES-256-GCM) para no exponer URLs firmadas al navegador.

### Despliegue
- `vercel.json`: rewrites para `/api/tmdb/*`, `/api/tvshow/*` e `/api/intro/*`.
- `vite.config.js`: en desarrollo monta los handlers de `api/` como middleware local.

## Requisitos

- Node.js 20+
- Token de TMDB
- API key de [API-TVSHOW](https://api.tvshowapp.net/docs)

## Configuración local

1. Instalar dependencias:

```bash
npm install
```

2. Crear `.env` (puedes copiar `.env.example`):

```env
# Servidor (no se exponen al navegador)
TMDB_TOKEN=
TVSHOW_API_KEY=
STREAM_TOKEN_SECRET=
```

3. Iniciar en desarrollo:

```bash
npm run dev
```

## Variables de entorno

### Servidor (privadas)
- `TMDB_TOKEN`: token TMDB (v4 bearer o v3 `api_key`). Usado por `/api/tmdb`.
- `TVSHOW_API_KEY`: clave de API-TVSHOW. Usada por `/api/tvshow` para el header `x-api-key`.
- `STREAM_TOKEN_SECRET`: secreto largo/aleatorio para firmar tokens de `/api/stream` (recomendado en producción).

> Las claves se leen solo en servidor. No uses `VITE_` para secretos.

## Cómo funciona la reproducción

1. El frontend carga metadatos/imágenes desde TMDB vía `/api/tmdb`.
2. Al abrir el reproductor, consulta `/api/tvshow`:
   - Película: `/api/tvshow/api/v1/movie/{tmdb_id}?lang=es|pt|en`
   - Serie: `/api/tvshow/api/v1/tv/{tmdb_id}/s{season}/e{episode}?lang=es|pt|en`
3. El backend agrega la API key de TVSHOW y devuelve la respuesta; las URLs firmadas (`.m3u8`) se convierten en tokens internos (`/api/stream?source=tvshow&token=...`).
4. **HLS (Seekee/Vidara/API-TVSHOW):** `hls.js` reproduce el manifiesto. `/api/stream` hace proxy, soporta `Range` y reescribe playlists/segmentos para mantener la reproducción dentro del mismo origen.
5. **MP4 (DoodStream/Playmogo):** si la API entrega embeds/links `/e/` o `/d/`, el cliente llama `/api/playmogo/resolve`, que extrae el MP4 real (`/pass_md5/...` + token) y devuelve un stream interno. Si el CDN responde `403/410` por expiración, `/api/stream` re-resuelve y reintenta una vez.
6. Si una fuente falla, el player prueba la siguiente y conserva la posición aproximada.

## Persistencia local (localStorage)

- `libreflix.continue`: continuar viendo / progreso.
- `libreflix.mylist`: mi lista.
- `libreflix.feedback`: me gusta / no me gusta.
- `libreflix.settings.v1`: idioma y autoplay.

## Anuncios (Adsterra)

La integración está en el frontend:

- `src/ads/adsterra.js`: configuración central (Popunder, Social Bar, Native Banner, Smartlink, banners).
- `src/main.jsx`: carga global de Popunder y Social Bar.
- `src/App.jsx`: banners en catálogo/footer + barra sticky inferior + native banner.
- `src/components/DetailModal.jsx`: banners/native dentro del detalle.
- `src/ads/AdsterraSlots.jsx`: componente reutilizable para banners (`<AdsterraBanner size="300x250" />`).

Para cambiar creatividades/IDs/URLs, edita `src/ads/adsterra.js`.

## Desarrollo

- `npm run dev`: Vite + middleware local de `api/` (comportamiento similar a producción).
- `npm run build`: build de producción.
- `npm run preview`: previsualización del build.

## Despliegue en Vercel

1. Importa el repositorio en Vercel (Framework: **Vite**).
2. Configura variables de entorno (Project Settings):
   - `TMDB_TOKEN`
   - `TVSHOW_API_KEY`
   - `STREAM_TOKEN_SECRET`
3. Deploy / Redeploy.

Rutas relevantes:
- `/api/tmdb/*` → proxy TMDB
- `/api/tvshow/*` → proxy API-TVSHOW
- `/api/resolve` → resolución Vidara
- `/api/playmogo/resolve` → extracción MP4 Dood/Playmogo
- `/api/stream` → proxy/reescritura de streams
- `/api/intro/*` → redirect a IntroDB (ver `vercel.json`)

## Notas operativas

- `/api/stream` proxya contenido multimedia; en alto volumen puede consumir ancho de banda/tiempo de funciones serverless.
- Los manifests/URLs de proveedores pueden expirar (firmas temporales). El proxy sella tokens y el reproductor hace fallback entre fuentes.
- El proyecto no incluye autenticación ni panel admin; todo el estado de usuario es local al navegador.
