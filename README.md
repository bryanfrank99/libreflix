# Libreflix

Aplicación web de streaming estilo Netflix construida con **React + Vite**.

- Frontend SPA con catálogo, búsqueda, detalle, "Mi lista", "Continuar viendo" y reproductor HLS/MP4.
- Backend serverless en `api/` para proteger claves y resolver/proxy de streams.
- Sin base de datos ni cuentas: la persistencia del usuario se guarda en `localStorage`.

> Proyecto con identidad propia ("Libreflix"), inspirado en la UX de Netflix.

## Qué hace

- **Catálogo desde TMDB** (tendencias, populares, top, en emisión, estrenos).
- **Reproducción por TMDB ID** usando API-TVSHOW (`/api/tvshow`) y resolución de fuentes.
- **Player compatible con HLS y MP4** (`hls.js` + `<video>` nativo), con fallback entre fuentes.
- **Idiomas** ES/PT/EN en la UI.
- **Datos locales**: continuar viendo, mi lista, reacciones y preferencias.
- **Anuncios Adsterra** (Popunder, Social Bar, Native Banner, banners y Smartlink).

## Arquitectura rápida

### Frontend
- `src/App.jsx`: estado principal, catálogo, navegación, selección/reproducción y slots de anuncios.
- `src/components/Player.jsx`: reproductor, fallback de fuentes, progreso, siguiente episodio.
- `src/api/catalog.js` + `src/api/tmdb.js`: carga de catálogo/metadatos TMDB.
- `src/api/tvshow.js`: consulta a `/api/tvshow` y normaliza fuentes reproducibles.
- `src/ads/adsterra.js`: configuración central de Adsterra (IDs/URLs/códigos).
- `src/ads/AdsterraSlots.jsx`: componentes reutilizables `<AdsterraBanner />` y `<AdsterraNative />`.

### Backend (`api/`)
- `api/tmdb.js`: proxy a TMDB (inyecta token en servidor).
- `api/tvshow.js`: proxy a API-TVSHOW (inyecta `x-api-key` en servidor) y sella URLs firmadas con contexto.
- `api/resolve.js`: resuelve Vidara a HLS.
- `api/playmogo/resolve.js`: extrae MP4 real de embeds DoodStream/Playmogo (`/e/` o `/d/`) desde links entregados por API-TVSHOW.
- `api/stream.js`: proxy de HLS/MP4 con soporte `Range`, reescritura de playlists `.m3u8`, reintento de MP4 expirado (403/410) y refresco de manifiestos HLS de TVSHOW cuando el CDN rechaza la URL firmada.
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
- `TVSHOW_API_KEY`: clave de API-TVSHOW. Usada por `/api/tvshow` y para refrescar streams TVSHOW expirados.
- `STREAM_TOKEN_SECRET`: secreto largo/aleatorio para firmar tokens de `/api/stream` (recomendado en producción).

> Las claves se leen solo en servidor. No uses `VITE_` para secretos.

### ¿Puedo eliminar variables de Profiton?
Sí. Profiton ya no se usa. Puedes eliminar de Vercel/local cualquier variable `VITE_PROFITON_ZONE_468X60` o `VITE_PROFITON_ADS_URL`.  
Los anuncios de Adsterra están configurados directamente en `src/ads/adsterra.js` (no requieren variables de entorno).

## Cómo funciona la reproducción

1. El frontend carga metadatos/imágenes desde TMDB vía `/api/tmdb`.
2. Al abrir el reproductor, consulta `/api/tvshow`:
   - Película: `/api/tvshow/api/v1/movie/{tmdb_id}?lang=es|pt|en`
   - Serie: `/api/tvshow/api/v1/tv/{tmdb_id}/s{season}/e{episode}?lang=es|pt|en`
3. El backend agrega la API key de TVSHOW y devuelve la respuesta; las URLs firmadas (`.m3u8`) se convierten en tokens internos (`/api/stream?source=tvshow&token=...`).
4. **HLS (TVSHOW/Vidara):** `hls.js` reproduce el manifiesto. `/api/stream` hace proxy, soporta `Range` y reescribe playlists/segmentos para mantener la reproducción dentro del mismo origen.
5. **MP4 (DoodStream/Playmogo):** si la API entrega embeds/links `/e/` o `/d/`, el cliente llama `/api/playmogo/resolve`, que extrae el MP4 real (`/pass_md5/...` + token) y devuelve un stream interno. Si el CDN responde `403/410` por expiración, `/api/stream` re-resuelve y reintenta una vez.
6. Si una fuente falla, el player prueba la siguiente y conserva la posición aproximada.

## Persistencia local (localStorage)

- `libreflix.continue`: continuar viendo / progreso.
- `libreflix.mylist`: mi lista.
- `libreflix.feedback`: me gusta / no me gusta.
- `libreflix.settings.v1`: idioma y autoplay.

## Anuncios (Adsterra)

La integración está en el frontend:

- `src/ads/adsterra.js`: configuración central.
- `src/main.jsx`: carga global de **Popunder** y **Social Bar** (una sola vez, diferida al `load` para no bloquear el render).
- `src/App.jsx`: banners en catálogo/footer + barra sticky inferior + Native Banner + Smartlink.
- `src/components/DetailModal.jsx`: banners/native dentro del detalle.
- `src/ads/AdsterraSlots.jsx`: render de banners/native.

### Dónde va cada código Adsterra

- **Popunder** (`.../1e61db803a0afdda25c86454b608a70d8.js`): script global, sin contenedor. Se inyecta una vez en `src/main.jsx`.
- **Social Bar** (`.../8b8a1832c45f07be9e206685cf601238.js`): script global, sin contenedor. Se inyecta una vez en `src/main.jsx`.
- **Native Banner** (`.../79f8e161620fb520cbf06450618dfd7b/invoke.js`): necesita el contenedor exacto `<div id="container-79f8e161620fb520cbf06450618dfd7b"></div>`. El componente `<AdsterraNative />` lo crea y carga el script.
- **Smartlink** (`https://directyp.org/4/ae8a4017c95855ef071746c6b3c3f0cc`): es un enlace directo; se usa como `href` en botones/enlaces.
- **Banners (iframe)** 468x60 / 300x250 / 160x300 / 160x600 / 320x50 / 728x90: cada uno usa su `atOptions` + `invoke.js`. En la app se renderizan con `<AdsterraBanner size="300x250" />` (dentro de un iframe aislado para no romper la SPA).

Para cambiar creatividades/IDs/URLs, edita `src/ads/adsterra.js`.

## Desarrollo

- `npm run dev`: Vite + middleware local de `api/`.
- `npm run build`: build de producción.
- `npm run preview`: previsualización del build.

## Despliegue en Vercel

1. Importa el repositorio en Vercel (Framework: **Vite**).
2. Configura variables de entorno (Project Settings):
   - `TMDB_TOKEN`
   - `TVSHOW_API_KEY`
   - `STREAM_TOKEN_SECRET`
3. Haz Redeploy después de cambiar variables o código.

Rutas relevantes:
- `/api/tmdb/*` → proxy TMDB
- `/api/tvshow/*` → proxy API-TVSHOW
- `/api/resolve` → resolución Vidara
- `/api/playmogo/resolve` → extracción MP4 Dood/Playmogo
- `/api/stream` → proxy/reescritura de streams
- `/api/intro/*` → redirect a IntroDB (ver `vercel.json`)

## Notas operativas

- `/api/stream` proxya contenido multimedia; en alto volumen puede consumir ancho de banda/tiempo de funciones serverless.
- Los manifests/URLs de proveedores pueden expirar. El proxy sella tokens y refresca manifiestos TVSHOW cuando detecta rechazo del CDN.
- El proyecto no incluye autenticación ni panel admin; todo el estado de usuario es local al navegador.
- Los scripts de anuncios de terceros pueden afectar rendimiento/UX; los globales se cargan diferidos para reducir riesgo de pantalla negra en el arranque.
