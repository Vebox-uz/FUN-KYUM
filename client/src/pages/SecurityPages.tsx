import { Link } from 'react-router-dom';
import { DevicesPanel, NotificationsPanel } from '../components/DevicesPanel';
import { PageTitle } from '../components/UI';
import { Icon } from '../components/Icon';
import { useI18n } from '../i18n/useI18n';

function AccountBack({ children }: { children: React.ReactNode }) {
  return <Link className="back-link" to="/account"><Icon name="back" size={16}/>{children}</Link>;
}
export function DevicesPage() {
  const { t } = useI18n();
  return <section className="security-page"><AccountBack>{t('Edit account')}</AccountBack><PageTitle eyebrow={t('SECURITY')} title={t('Devices')}/><DevicesPanel/></section>;
}
export function NotificationsPage() {
  const { t } = useI18n();
  return <section className="security-page"><AccountBack>{t('Edit account')}</AccountBack><PageTitle eyebrow={t('ACTIVITY')} title={t('Notifications')}/><NotificationsPanel/></section>;
}
