import { useEffect, useState } from 'react';
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { useI18n } from '../i18n/useI18n';
import { usePreferences } from '../state/preferences';

function Recenter({ latitude, longitude }: { latitude: number; longitude: number }) {
  const map = useMap();
  useEffect(() => { map.setView([latitude, longitude], map.getZoom(), { animate: false }); }, [latitude, longitude, map]);
  return null;
}

/**
 * Small OpenStreetMap viewer for a saved location. Leaflet's stylesheet is
 * imported by the modal that hosts this component so it comes from the app
 * bundle and stays within the Content-Security-Policy.
 */
export function LocationMap({ latitude, longitude, label, height = 190 }: { latitude: number; longitude: number; label?: string; height?: number }) {
  const { t } = useI18n();
  const dark = usePreferences((state) => state.resolvedTheme === 'dark');
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return (
    <div className="location-map" style={{ height }}>
      <MapContainer center={[latitude, longitude]} zoom={11} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }} attributionControl={false}>
        <TileLayer
          url={dark ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png' : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'}
          attribution={t('Map data © OpenStreetMap contributors')}
        />
        <Recenter latitude={latitude} longitude={longitude} />
        <CircleMarker center={[latitude, longitude]} radius={9} pathOptions={{ color: '#f05a3a', fillColor: '#f05a3a', fillOpacity: 0.85 }}>
          {label && <Tooltip>{label}</Tooltip>}
        </CircleMarker>
      </MapContainer>
    </div>
  );
}
