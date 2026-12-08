# Libreflix

Web tipo Netflix construida con **React + Vite**.

> Proyecto con identidad propia ("Libreflix"), inspirado en la UX de Netflix.

## Fuente de datos

El catálogo se obtiene **directamente de TMDB** a través de las rutas de API `/api/tmdb`:

- Películas: `trending/all/week`, `movie/popular`, `movie/top_rated`, `movie/now_playing`.
- Series: `tv/popular`, `tv/top_rated`, `tv/airing_today`.

TMDB aporta metadatos, imágenes y episodios. La reproducción se resuelve con [API-TVSHOW](https://api.tvshowapp.net/docs) mediante `/api/tvshow`, usando el `tmdb_id` (y temporada/episodio en series).

Solo se muestran títulos ya estrenados y episodios cuya fecha de emisión ya pasó. Las claves de TMDB/API-TVSHOW se manejan solo en el servidor (nunca se exponen al navegador).

## Datos locales (sin base de datos)

La app no usa base de datos ni sistema de cuentas. Estos datos se guardan en el navegador del usuario (`localStorage`):

- **Continuar viendo** (`libreflix.continue`)
- **Mi lista** (`libreflix.mylist`)
- **Reacciones** me gusta / no me gusta (`libreflix.feedback`)
- **Preferencias** de idioma y autoplay (`libreflix.settings.v1`)

## Requisitos

- Node.js 20+
- Token de TMDB
- Clave de API-TVSHOW

## Configuración

1. Instala dependencias:

```bash
npm install
```

2. Crea un `.env` en esta carpeta (puedes copiar `.env.example`):

```env
# Servidor (no se exponen al navegador)
TMDB_TOKEN=
TVSHOW_API_KEY=
STREAM_TOKEN_SECRET=

# Frontend (públicas, se incrustan en el build)
VITE_PROFITON_SHUFFLE_SRC=
VITE_PROFITON_POP_SRC=
```

3. Inicia Libreflix:

```bash
npm run dev
```

### Variables de entorno

**Servidor (privadas):**
- `TMDB_TOKEN`: token de TMDB (v4 bearer o v3 `api_key`). Lo usa `/api/tmdb`.
- `TVSHOW_API_KEY`: clave de [API-TVSHOW](https://api.tvshowapp.net/docs). La usa `/api/tvshow`.
- `STREAM_TOKEN_SECRET`: secreto aleatorio largo para firmar/cifrar los tokens stateless de `/api/stream` (recomendado, especialmente en Vercel).

**Frontend (públicas, Vite):**
- `VITE_PROFITON_SHUFFLE_SRC`: URL del script de Profiton (Shuffle box).
- `VITE_PROFITON_POP_SRC`: URL del script de Profiton (Pops).

Las variables `VITE_*` se incrustan en el build; si cambian, hay que volver a compilar/redeployar.

## Cómo funciona el streaming

1. La UI carga los listados de TMDB en paralelo y deduplica los resultados por `media_type + id`.
2. En segundo plano se pide el detalle ligero de cada título (imágenes, logo, episodios ya emitidos, etc.).
3. Al reproducir, el cliente consulta `/api/tvshow`:
   - Películas: `/api/tvshow/api/v1/movie/{tmdb_id}?lang=es|pt|en`.
   - Series: `/api/tvshow/api/v1/tv/{tmdb_id}/s{s}/e{e}?lang=es|pt|en`.
4. `/api/tvshow` añade la clave en el servidor y devuelve las fuentes. Las URLs firmadas del CDN se sustituyen por tokens opacos/stateless que solo el servidor puede resolver.
5. **HLS**: `hls.js` reproduce el máster `.m3u8`. `/api/stream` reenvía headers, soporta `Range` y reescribe manifests/segmentos.
6. **DoodStream / Playmogo (MP4, desde los links que entrega la API)**: cuando la API entrega embeds/links de Dood/Playmogo (`/e/` o `/d/`), `/api/playmogo/resolve` normaliza a `/e/`, extrae `/pass_md5/`, construye la URL MP4 final (`...{rand10}?token=...&expiry=...`) y devuelve un token interno. El MP4 se reproduce por `/api/stream?source=playmogo&token=...` (con `Range`). Si el CDN responde 403/410, se re-resuelve y reintenta una vez.
7. Si una fuente falla, el reproductor pasa automáticamente a la siguiente conservando la posición.
8. Las respuestas de API-TVSHOW no se cachean (URLs firmadas caducan). La API se consulta al abrir el reproductor.

## Metadatos de TMDB

Con un token configurado, Libreflix muestra:

- Logotipo oficial, tagline, sinopsis, valoración, géneros, clasificación por edad y productora.
- Backdrops reales en el hero, tarjetas, detalle y reproductor.
- Tráilers de YouTube en el hero y en el modal.
- Reparto y equipo con fotos, personaje y rol.
- Episodios con imagen, fecha de emisión, duración y sinopsis; los futuros se ocultan.
- Títulos similares/recomendados.
- Búsqueda por título, sinopsis, género y reparto.

Los metadatos se cachean 7 días **por idioma** en `localStorage` (`libreflix.tmdb.cache.v1`).

## Anuncios (Profiton)

La integración de Profiton se carga desde `src/main.jsx` y se controla por variables de entorno:

- `VITE_PROFITON_SHUFFLE_SRC` (Shuffle box)
- `VITE_PROFITON_POP_SRC` (Pops)

Si una variable está vacía, ese script no se inyecta.

## Despliegue en Vercel

El proyecto incluye funciones serverless en `api/` y reglas en `vercel.json`.

1. Importa el repositorio en Vercel (Framework Preset: **Vite**).
2. En **Settings → Environment Variables** configura:
   - `TMDB_TOKEN`
   - `TVSHOW_API_KEY`
   - `STREAM_TOKEN_SECRET` (cadena aleatoria larga, por ejemplo `openssl rand -hex 32`)
   - `VITE_PROFITON_SHUFFLE_SRC` (opcional)
   - `VITE_PROFITON_POP_SRC` (opcional)
3. Despliega (y redeploya cuando cambies variables).

Rutas manejadas por backend:
- `/api/tmdb/*` (proxy TMDB)
- `/api/tvshow/*` (proxy API-TVSHOW)
- `/api/resolve` (resolver Vidara/HLS)
- `/api/playmogo/resolve` (resolver MP4 de DoodStream/Playmogo desde links de la API)
- `/api/stream` (proxy/reescritura de streams HLS/MP4)
- `/api/intro/*` se redirige a IntroDB por `vercel.json`

> Nota: `/api/stream` proxya contenido de video a través de funciones serverless; para alto volumen/estabilidad máxima, una VPS con Node puede ser más adecuada.

## Desarrollo local

`npm run dev` levanta Vite y monta los handlers de `api/` como middleware local, por lo que el comportamiento es similar al despliegue.

## Scripts

- `npm run dev` - desarrollo con Vite
- `npm run build` - build de producción
- `npm run preview` - previsualiza el build
