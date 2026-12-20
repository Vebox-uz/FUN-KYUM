import { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { api } from '../lib/api';
import { useI18n } from '../i18n/useI18n';
import { Icon } from './Icon';
import { usePreferences } from '../state/preferences';
import { Button } from './UI';

const pinIcon = L.divIcon({
  className: 'device-map-pin',
  html: '<span></span>',
  iconSize: [26, 26],
  iconAnchor: [13, 13]
});

export type DeviceLocationValue = { latitude: number; longitude: number; label?: string };

function ClickPicker({ onPick }: { onPick: (value: DeviceLocationValue) => void }) {
  useMapEvents({
    click(event) {
      onPick({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    }
  });
  return null;
}

/**
 * Lets the user pick this device's location by name (search), by tapping the
 * map, or with the browser's GPS. The OpenStreetMap Nominatim service turns a
 * typed city or school name into coordinates and an address label.
 */
export function DeviceLocationModal({
  open,
  onClose,
  onSaved
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { t } = useI18n();
  const dark = usePreferences((state) => state.resolvedTheme === 'dark');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<Array<{ label: string; latitude: number; longitude: number }>>([]);
  const [searchError, setSearchError] = useState('');
  const [picked, setPicked] = useState<DeviceLocationValue | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!open) { setQuery(''); setResults([]); setSearchError(''); setPicked(null); setSaveError(''); }
  }, [open]);

  const search = async () => {
    const term = query.trim();
    if (term.length < 2) { setSearchError(t('Type a city, school, or address first.')); return; }
    setSearching(true); setSearchError(''); setResults([]);
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(term)}`, {
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('search failed');
      const data = await response.json() as Array<{ display_name: string; lat: string; lon: string }>;
      const mapped = data
        .map((item) => ({ label: item.display_name, latitude: Number(item.lat), longitude: Number(item.lon) }))
        .filter((item) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
      setResults(mapped);
      if (mapped.length === 0) setSearchError(t('No place matched that search. Try a nearby city or tap the map.'));
    } catch {
      setSearchError(t('Could not search for that place right now. You can still tap the map.'));
    } finally { setSearching(false); }
  };

  const useGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { setSaveError(t('This browser cannot share a location.')); return; }
    setLocating(true); setSaveError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPicked({ latitude: position.coords.latitude, longitude: position.coords.longitude, label: t('GPS') });
        setLocating(false);
      },
      () => { setLocating(false); setSaveError(t('Location permission was not granted, or this browser cannot share a location.')); },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }
    );
  };

  const center = useMemo<[number, number]>(() => (picked ? [picked.latitude, picked.longitude] : [41.3111, 69.2401]), [picked]);

  const save = async () => {
    if (!picked || saving) return;
    setSaving(true); setSaveError('');
    try {
      await api.updateDeviceLocation({ latitude: picked.latitude, longitude: picked.longitude, label: picked.label, source: 'manual' });
      onSaved?.();
      onClose();
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not save this location.'));
    } finally { setSaving(false); }
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="confirm-modal location-modal" role="dialog" aria-modal="true" aria-labelledby="location-modal-title" onClick={(event) => event.stopPropagation()}>
        <span className="eyebrow">{t('DEVICE LOCATION')}</span>
        <h2 id="location-modal-title">{t('Where is this device?')}</h2>
        <p>{t('Search for a place, tap the map, or use GPS. This shows on your Devices list only.')}</p>
        <div className="location-search-row">
          <input value={query} onChange={(event) => { setQuery(event.target.value); setSearchError(''); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void search(); } }} placeholder={t('City, school, or address')} aria-label={t('Search for a place')} />
          <Button type="button" variant="secondary" disabled={searching} onClick={() => void search()}>{searching ? t('Searching…') : t('Search')}</Button>
        </div>
        {searchError && <p className="form-error" role="alert">{searchError}</p>}
        {results.length > 0 && (
          <ul className="location-results">
            {results.map((result) => (
              <li key={`${result.latitude}-${result.longitude}`}>
                <button type="button" onClick={() => { setPicked(result); setResults([]); }}>{result.label}</button>
              </li>
            ))}
          </ul>
        )}
        <div className="location-map">
          <MapContainer center={center} zoom={picked ? 11 : 5} scrollWheelZoom style={{ height: 220, width: '100%' }} attributionControl={false}>
            <TileLayer url={dark ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png' : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'} attribution={t('Map data © OpenStreetMap contributors')} />
            <ClickPicker onPick={(value) => setPicked({ ...value, label: t('Pinned on map') })} />
            {picked && <Marker position={[picked.latitude, picked.longitude]} icon={pinIcon} />}
          </MapContainer>
        </div>
        <div className="location-modal-actions">
          <Button type="button" variant="secondary" disabled={locating} onClick={useGps}><Icon name="globe" size={16}/> {locating ? t('Locating…') : t('Use my GPS')}</Button>
          <div>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>{t('Cancel')}</Button>
            <Button type="button" disabled={!picked || saving} onClick={() => void save()}>{saving ? t('Saving…') : t('Save location')}</Button>
          </div>
        </div>
        {saveError && <p className="form-error" role="alert">{saveError}</p>}
      </section>
    </div>
  );
}
