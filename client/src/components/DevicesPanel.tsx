import { useState } from 'react';
import useSWR from 'swr';
import { api } from '../lib/api';
import { useI18n } from '../i18n/useI18n';
import type { AccountNotification, DeviceInfo, DeviceList } from '../types';
import { Icon } from './Icon';
import { Button } from './UI';

function formatWhen(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

export function DevicesPanel() {
  const { t } = useI18n();
  const { data, mutate, isLoading } = useSWR<DeviceList>('/devices', api.devices, { fallbackData: { items: [], currentDeviceId: null, mostRecentDeviceId: null } });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const devices = data?.items ?? [];
  const currentIsNewest = Boolean(devices.find((device) => device.current)?.mostRecent ?? (data?.mostRecentDeviceId && data.currentDeviceId === data.mostRecentDeviceId));

  const revoke = async (device: DeviceInfo) => {
    if (busyId) return;
    setError(''); setStatus('');
    setBusyId(device.id);
    try {
      await api.revokeDevice(device.id);
      await mutate();
      setStatus(t('Signed out of {device}.', { device: device.label || device.platform }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not sign out that device.'));
    } finally { setBusyId(null); }
  };

  const signOutOthers = async () => {
    if (busyId) return;
    setError(''); setStatus('');
    setBusyId('others');
    try {
      await api.signOutOtherDevices();
      await mutate();
      setStatus(t('Signed out of every other device.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not sign out other devices.'));
    } finally { setBusyId(null); }
  };

  return (
    <section className="settings-card devices-card" aria-labelledby="devices-heading">
      <div className="devices-head">
        <div>
          <span className="eyebrow">{t('SECURITY')}</span>
          <h2 id="devices-heading">{t('Devices')}</h2>
          <p className="field-hint">{t('Every phone and computer signed into your account. The device you signed in on most recently is protected and cannot remove the others.')}</p>
        </div>
        <Button type="button" variant="secondary" disabled={Boolean(busyId) || currentIsNewest || devices.length < 2} onClick={() => void signOutOthers()}>
          <Icon name="logout" size={16}/> {busyId === 'others' ? t('Signing out…') : t('Sign out other devices')}
        </Button>
      </div>
      {currentIsNewest && devices.length > 1 && (
        <p className="inline-note"><Icon name="shield" size={16}/> {t('This is your most recently used device. To remove another device, sign in from an older device or sign out here and use that one.')}</p>
      )}
      {isLoading && <p className="field-hint">{t('Loading devices…')}</p>}
      <ul className="device-list">
        {devices.map((device) => (
          <li key={device.id} className={`device-row ${device.current ? 'is-current' : ''}`}>
            <span className="device-icon"><Icon name={/iPhone|iPad|Android/i.test(`${device.platform} ${device.label}`) ? 'monitor' : 'monitor'} size={20}/></span>
            <div className="device-info">
              <strong>
                {device.label || device.platform}
                {device.current && <span className="device-tag">{t('This device')}</span>}
                {device.mostRecent && <span className="device-tag device-tag-recent">{t('Most recent')}</span>}
              </strong>
              <span>{device.platform} · {device.browser}</span>
              {device.ipAddress && <span>{t('IP')} {device.ipAddress}</span>}
              {device.country && <span className="device-country-label"><Icon name="globe" size={13}/>{t('devices.country')}: {device.country}</span>}
              <span>{t('Last sign-in: {when}', { when: formatWhen(device.lastLoginAt ?? device.lastSeenAt) })}</span>
            </div>
            <div className="device-actions">
              {device.mostRecent && device.current && (
                <span className="device-protected" title={t('This device is the most recent one.')}><Icon name="lock" size={15}/> {t('Protected')}</span>
              )}
              {!device.current && (
                <Button type="button" variant="quiet" disabled={Boolean(busyId) || currentIsNewest} onClick={() => void revoke(device)}>
                  <Icon name="logout" size={15}/> {busyId === device.id ? t('Signing out…') : t('Remove')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="form-error" role="alert">{error}</p>}
      {status && <p className="success-message" role="status">{status}</p>}
    </section>
  );
}

export function NotificationsPanel() {
  const { t } = useI18n();
  const { data, mutate } = useSWR<{ items: AccountNotification[]; unread: number }>('/notifications', api.notifications, { fallbackData: { items: [], unread: 0 } });
  const items = data?.items ?? [];
  const markAll = async () => { await api.markAllNotificationsRead().catch(() => undefined); await mutate(); };
  return (
    <section className="settings-card notifications-card" aria-labelledby="notifications-heading">
      <div className="devices-head">
        <div>
          <span className="eyebrow">{t('ACTIVITY')}</span>
          <h2 id="notifications-heading">{t('Notifications')} {(data?.unread ?? 0) > 0 && <span className="unread-badge">{data?.unread}</span>}</h2>
          <p className="field-hint">{t('We tell you here whenever a new device signs in, including its IP address and model.')}</p>
        </div>
        {items.some((item) => !item.readAt) && <Button type="button" variant="quiet" onClick={() => void markAll()}><Icon name="check" size={15}/> {t('Mark all read')}</Button>}
      </div>
      {items.length === 0 ? <p className="field-hint">{t('No notifications yet.')}</p> : (
        <ul className="notification-list">
          {items.map((item) => (
            <li key={item.id} className={`notification-row ${item.readAt ? '' : 'is-unread'}`}>
              <span className="notification-icon"><Icon name={item.kind === 'new_device' ? 'shield' : 'info'} size={18}/></span>
              <div>
                <strong>{item.kind === 'new_device' ? t('New device signed in') : item.title}</strong>
                <p>{item.body}</p>
                <span className="notification-time">{formatWhen(item.createdAt)}</span>
              </div>
              {!item.readAt && <button type="button" className="icon-button" aria-label={t('Mark as read')} onClick={() => { void api.markNotificationRead(item.id).then(() => mutate()).catch(() => undefined); }}><Icon name="check" size={15}/></button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
