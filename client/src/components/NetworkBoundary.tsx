import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Icon } from './Icon';
import { useI18n } from '../i18n/useI18n';

export function ServerWakeNotice() {
  const { t } = useI18n();
  const [state, setState] = useState<'checking' | 'ready' | 'sleeping' | 'offline'>('checking');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const check = async () => {
      try {
        await api.health();
        if (active) setState('ready');
      } catch {
        if (!active) return;
        setState(navigator.onLine ? 'sleeping' : 'offline');
        const delay = Math.min(30000, 1200 * 2 ** Math.min(attempt, 5)) * (0.8 + Math.random() * 0.4);
        timer = window.setTimeout(() => { setAttempt((value) => value + 1); void check(); }, delay);
      }
    };
    void check();
    const online = () => { setAttempt(0); void check(); };
    window.addEventListener('online', online);
    return () => { active = false; if (timer) window.clearTimeout(timer); window.removeEventListener('online', online); };
  }, [attempt]);
  if (state === 'ready') return null;
  return <div className="wake-notice" role="status"><span className={`wake-led ${state}`}/><div><strong>{state === 'offline' ? t('You’re offline') : t('common.reconnecting')}</strong>{state === 'offline' && <span>{t('Your connection will retry when you are back online.')}</span>}</div><Icon name="spark" size={18}/></div>;
}
