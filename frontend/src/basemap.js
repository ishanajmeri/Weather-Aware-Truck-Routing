import { MaplibreGL } from '@maplibre/maplibre-gl-leaflet'
import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)

const BasemapLayer = MaplibreGL.extend({
  onRemove(map) {
    // Leaflet registers the layer before MapLibre creates its WebGL context.
    // A failed context must not prevent removal of the rest of the map.
    if (this.getMaplibreMap()) {
      MaplibreGL.prototype.onRemove.call(this, map)
    } else {
      this.getContainer()?.remove()
    }
  },
})

export function addBasemap(map, reportUnavailable) {
  const layer = new BasemapLayer({
    style: 'https://tiles.openfreemap.org/styles/positron',
    interactive: false,
    renderWorldCopies: false,
  })
  try {
    layer.addTo(map)
  } catch (error) {
    layer.remove()
    throw error
  }

  const renderer = layer.getMaplibreMap()
  let loaded = false
  renderer.on('load', () => {
    loaded = true
    reportUnavailable(false)
  })
  renderer.on('error', () => {
    if (!loaded) reportUnavailable(true)
  })
  renderer.on('webglcontextlost', () => reportUnavailable(true))
  renderer.on('webglcontextrestored', () => reportUnavailable(false))
}
