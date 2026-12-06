# Libreflix

Web tipo Netflix construida con **React + Vite**.

> Proyecto con identidad propia ("Libreflix"), inspirado en la UX de Netflix.

## Fuente de datos

El catálogo se obtiene **directamente de TMDB** a través del proxy local `/api/tmdb`:

- Películas: `trending/all/week`, `movie/popular`, `movie/top_rated`, `movie/now_playing`.
- Series: `tv/popular`, `tv/top_rated`, `tv/airing_today`.

TMDB aporta metadatos, imágenes y episodios. La reproducción se resuelve con [API-TVSHOW](https://api.tvshowapp.net/docs) mediante el proxy local `/api/tvshow`, usando el `tmdb_id` (y temporada/episodio en series).

Solo se muestran títulos ya estrenados y episodios cuya fecha de emisión ya pasó. Las claves nunca se incluyen en URLs del navegador.

## Datos locales (sin base de datos)

La app no usa base de datos ni sistema de cuentas. Estos datos se guardan en el navegador del usuario (`localStorage`):

- **Continuar viendo** (`libreflix.continue`)
- **Mi lista** (`libreflix.mylist`)
- **Reacciones** me gusta / no me gusta (`libreflix.feedback`)
- **Preferencias** de idioma y autoplay (`libreflix.settings.v1`)

## Requisitos

- Node.js 20+
- Token de TMDB y clave de API-TVSHOW (se configuran solo en `.env`)
- `curl.exe` en el PATH (Windows 10+ lo incluye). Se usa para el resolver de DoodStream porque Cloudflare desafía el TLS de `fetch()` de Node.

## Configuración

1. Instala dependencias:

```bash
npm install
```

2. Crea un `.env` en esta carpeta (puedes copiar `.env.example`):

```env
VITE_TMDB_TOKEN=
VITE_TVSHOW_API_KEY=
```

3. Inicia Libreflix:

```bash
npm run dev
```

### Variables

- `VITE_TMDB_TOKEN`: token de TMDB (v4 bearer o v3 `api_key`). Se envía como cabecera `x-tmdb-token` al proxy; nunca se expone en la URL.
- `VITE_TVSHOW_API_KEY`: clave de [API-TVSHOW](https://api.tvshowapp.net/docs). El proxy de Vite la convierte en `x-api-key` hacia `https://api.tvshowapp.net`.
- `TVSHOW_API_KEY`: alias opcional solo de servidor, con la misma función que `VITE_TVSHOW_API_KEY`.

El idioma elegido (PT/ES/EN) traduce metadatos, audio y los rótulos de la interfaz.

## Cómo funciona el streaming

1. La UI carga los listados de TMDB en paralelo y deduplica los resultados por `media_type + id`.
2. En segundo plano se pide el detalle ligero de cada título. En series, ese detalle genera las temporadas y episodios ya emitidos.
3. Al reproducir, `resolveTvshowSources()` consulta:
   - Películas: `/api/tvshow/api/v1/movie/{tmdb_id}?lang=es|pt|en`.
   - Series: `/api/tvshow/api/v1/tv/{tmdb_id}/s{s}/e{e}?lang=es|pt|en`.
4. El proxy `/api/tvshow` añade `x-api-key` y devuelve las fuentes. Las URLs firmadas del CDN se sustituyen por un token opaco que solo el servidor puede resolver.
5. `hls.js` reproduce el máster y todas las peticiones pasan por `/api/stream`, que reenvía headers, soporta `Range` y reescribe el manifest/segmentos.
6. `resolveTvshowSources()` devuelve **todas** las fuentes disponibles: primero HLS (Seekee) y después los embeds de DoodStream (`dood.to`, `playmogo.com`, etc.). `/api/playmogo/resolve?url=...` normaliza `/d/` a `/e/`, lee `/pass_md5/` con `curl.exe` y construye el MP4 directo. El stream final y su `Referer` quedan en servidor; el navegador solo ve `/api/stream?source=playmogo&token=...`. Si una fuente falla, el reproductor pasa automáticamente a la siguiente conservando la posición.
7. Las respuestas de API-TVSHOW no se cachean: sus URLs firmadas del CDN caducan y reutilizarlas provoca `403`. La API solo se consulta al abrir el player.

## Metadatos de TMDB

Con un token configurado, Libreflix muestra:

- Logotipo oficial, tagline, sinopsis, valoración, géneros, clasificación por edad y productora.
- Backdrops reales en el hero, tarjetas, detalle y reproductor.
- Tráilers de YouTube con reproduce/silencia dentro del hero y del modal.
- Reparto y equipo con fotos, personaje y rol.
- Episodios con still, fecha de emisión, duración y sinopsis; los futuros se ocultan.
- Títulos similares/recomendados que también están en el catálogo.
- Búsqueda por título, sinopsis, género y reparto.

El token se lee de `.env` y viaja como cabecera `x-tmdb-token` a `/api/tmdb`. El proxy lo transforma en `Authorization: Bearer` (v4) o `api_key` (v3). Los metadatos se cachean 7 días **por idioma** en `libreflix.tmdb.cache.v1`.

## Despliegue en Vercel

El proyecto incluye funciones serverless en `api/` y reglas de enrutamiento en `vercel.json`:

1. Sube el repositorio a GitHub/GitLab/Bitbucket e impórtalo en Vercel (Framework Preset: **Vite**).
2. En **Settings → Environment Variables** de Vercel, configura:
   - `TMDB_TOKEN`: tu token de TMDB (v4 o v3).
   - `TVSHOW_API_KEY`: tu clave de API-TVSHOW.
   - `STREAM_TOKEN_SECRET`: una cadena aleatoria larga (por ejemplo `openssl rand -hex 32`) para cifrar los tokens *stateless* de `/api/stream`.
3. Despliega. Las rutas `/api/tmdb/*`, `/api/tvshow/*`, `/api/resolve`, `/api/playmogo/resolve` y `/api/stream` se ejecutan como Serverless Functions, y `/api/intro/*` se redirige mediante `vercel.json`.

## Scripts

- `npm run dev` - desarrollo con Vite
- `npm run build` - build de producción
- `npm run preview` - previsualiza el build
