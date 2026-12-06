/**
 * Resolver de embeds DoodStream / Playmogo.
 *
 * El embed /e/{code} se resuelve en el servidor: /api/playmogo/resolve lee
 * /pass_md5/ y devuelve un token opaco. La URL firmada de la CDN y el token
 * del embed nunca aparecen en el navegador; el video se sirve por /api/stream.
 */

export async function resolveDoodEmbed(embedUrl, label = 'DoodStream') {
  if (!embedUrl || !/^https?:\/\//i.test(embedUrl)) return null

  let response
  try {
    response = await fetch(`/api/playmogo/resolve?url=${encodeURIComponent(embedUrl)}`, {
      headers: { accept: 'application/json' },
    })
  } catch {
    return null
  }

  if (!response.ok) return null

  let data
  try {
    data = await response.json()
  } catch {
    return null
  }

  if (!data?.url) return null

  return {
    url: data.url,
    type: data.type || 'mp4',
    name: label,
    server: label,
    quality: 'MP4',
    audio: 'ORIG',
    headers: {},
    host: 'doodstream',
  }
}
