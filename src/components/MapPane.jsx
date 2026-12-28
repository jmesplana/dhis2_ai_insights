import React, { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { placeLabel } from '../utils/chartLabels.js'
import { formatValue } from '../utils/mapAnalysis.js'

function labelLocations(map, group, overlay, labels, selected) {
  if (!overlay || !map.getContainer().isConnected) return
  overlay.replaceChildren()
  if (labels === 'Off') return
  const size = map.getSize()
  const bounds = { left: 4, top: 4, right: size.x - 4, bottom: size.y - 4 }
  const occupied = [{ left: 0, right: 48, top: 0, bottom: 84 }]
  const layers = group.getLayers().sort((a, b) => Number(b.unit.id === selected) - Number(a.unit.id === selected))
  const ctx = document.createElement('canvas').getContext('2d')
  ctx.font = '500 12px Roboto, sans-serif'
  for (const shape of layers) {
    const layer = shape.getLayers()[0]
    const anchor = layer.getLatLng ? layer.getLatLng() : layer.getCenter()
    const point = map.latLngToContainerPoint(anchor)
    if (!map.getBounds().contains(anchor)) continue
    const text = labels === 'Names' ? shape.unit.displayName : shape.valueText
    const width = Math.ceil(ctx.measureText(text).width) + 12
    const center = { left: point.x - width / 2, right: point.x + width / 2, top: point.y - 10, bottom: point.y + 10 }
    const fits = center.left >= bounds.left && center.right <= bounds.right && center.top >= bounds.top &&
      center.bottom <= bounds.bottom && occupied.every(b => center.left >= b.right + 2 || center.right <= b.left - 2 ||
        center.top >= b.bottom + 2 || center.bottom <= b.top - 2)
    const box = fits && !layer.getLatLng ? center : placeLabel(point, width, 20, bounds, occupied)
    if (!box) continue
    occupied.push(box)
    const label = document.createElement('span')
    label.textContent = text
    Object.assign(label.style, { left: box.left + 'px', top: box.top + 'px', width: width + 'px' })
    overlay.appendChild(label)
  }
}

export default function MapPane({ title, locations, values, scale, selected, select, sync,
  labels, outlines, mini, suffix, onOpen, osm }) {
  const container = useRef(null)
  const overlay = useRef(null)
  const instance = useRef(null)
  const [tileError, setTileError] = React.useState(false)
  const count = locations.filter(u => Number.isFinite(values.get(u.id))).length
  useEffect(() => {
    const map = L.map(container.current, {
      scrollWheelZoom: false, maxZoom: 18, attributionControl: false, zoomSnap: 0.1,
      zoomControl: !mini, dragging: !mini, touchZoom: !mini, doubleClickZoom: !mini,
      boxZoom: !mini, keyboard: !mini, zoomAnimation: false
    })
    const group = L.featureGroup().addTo(map)
    for (const unit of locations) {
      const shape = L.geoJSON(unit.geometry, {
        pointToLayer: (_, latlng) => L.circleMarker(latlng, { radius: mini ? 3 : 7 })
      })
      shape.unit = unit
      if (!mini) shape.on('click', () => select(unit.id))
      group.addLayer(shape)
    }
    const fit = () => map.fitBounds(group.getBounds(), { padding: mini ? [6, 6] : [16, 16], maxZoom: 13, animate: false })
    const entry = { map, group, fit }
    instance.current = entry
    fit()
    if (!mini) sync.current.add(entry)
    function synchronize() {
      if (mini || sync.locked) return
      sync.locked = true
      try {
        for (const peer of sync.current) {
          if (peer !== entry) peer.map.setView(map.getCenter(), map.getZoom(), { animate: false })
        }
      } finally { sync.locked = false }
    }
    map.on('moveend', synchronize)
    const observer = new ResizeObserver(() => {
      if (!container.current?.isConnected) return
      map.invalidateSize()
      fit()
    })
    observer.observe(container.current)
    return () => {
      sync.current.delete(entry)
      observer.disconnect()
      map.off('moveend', synchronize)
      map.remove()
    }
  }, [locations, select, mini, sync])

  useEffect(() => {
    if (!osm) return
    const { map } = instance.current
    setTileError(false)
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, referrerPolicy: 'origin', keepBuffer: 0, updateWhenIdle: true,
      className: 'osm-light', crossOrigin: 'anonymous'
    })
    tiles.on('tileerror', () => setTileError(true)).addTo(map)
    return () => { tiles.off('tileerror'); tiles.remove() }
  }, [locations, select, mini, sync, osm])

  useEffect(() => {
    const { group, map } = instance.current
    group.eachLayer(shape => {
      const unit = shape.unit
      const value = values.get(unit.id)
      const active = unit.id === selected
      shape.setStyle({
        color: active ? '#212934' : '#526b88', weight: active ? 3 : outlines ? (mini ? .6 : 1) : 0,
        fillColor: scale.color(value), fillOpacity: osm ? .68 : 1
      })
      if (active) shape.bringToFront()
      const text = document.createElement('span')
      shape.valueText = Number.isFinite(value) ? (suffix ? value.toFixed(1) : formatValue(value)) + suffix : 'No data'
      text.textContent = unit.displayName + ' · ' + shape.valueText
      shape.unbindTooltip().bindTooltip(text, { sticky: true })
    })
    const draw = () => labelLocations(map, group, overlay.current, mini ? 'Off' : labels, selected)
    const clear = () => overlay.current?.replaceChildren()
    draw()
    map.on('movestart', clear).on('moveend resize', draw)
    return () => { map.off('movestart', clear).off('moveend resize', draw) }
  }, [locations, values, scale, selected, labels, outlines, mini, suffix, osm])

  return <div className="map-pane">
    <div className="map-heading">
      {mini ? <button onClick={onOpen}>{title}</button> : <strong>{title}</strong>}
      <span>{count ? count + '/' + locations.length + ' with data' : 'No data'}</span>
    </div>
    <div className="map-plot">
      <div className="geo-canvas" role="region" aria-label={title} ref={container} />
      <div className="map-labels" ref={overlay} />
    </div>
    {osm && <div className="osm-credit">{tileError && 'Some tiles unavailable · '}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
    </div>}
  </div>
}
