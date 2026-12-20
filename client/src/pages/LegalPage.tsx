import { NavLink } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PageTitle } from '../components/UI';
import { useI18n, type Translate } from '../i18n/useI18n';

const LAST_UPDATED = 'December 15, 2026';

function buildDocuments(t: Translate) {
  return {
  terms: {
    title: t('Terms of Service'),
    description: t('The ground rules for creating quizzes, hosting a room, and playing with QuizBlast.'),
    sections: [
      { title: '1. About these terms', paragraphs: ['These Terms of Service (“Terms”) apply when you access or use QuizBlast, including its website, quiz library, accounts, and live game rooms (“Service”). “Vebox,” “we,” and “us” refer to the operator of QuizBlast. By using the Service, you agree to these Terms. If you do not agree, do not use the Service.'] },
      { title: '2. Eligibility and accounts', paragraphs: ['You may use the Service only if you can lawfully agree to these Terms where you live. If you are not old enough to do so, ask a parent or legal guardian to review and approve your use. You are responsible for keeping your sign-in details private and for activity carried out through your account. Give accurate account information and tell us if you believe your account has been used without permission.', 'Some game rooms are designed for guests and use a temporary nickname and room session rather than a QuizBlast account. A nickname is visible to people in that room; do not use another person’s name or include sensitive information.'] },
      { title: '3. Quizzes and your content', paragraphs: ['You keep the rights you already have in quiz material you submit. You confirm that you have permission to upload, publish, and use that material, including any text or images you did not create. You grant Vebox a limited, non-exclusive, worldwide, royalty-free permission to host, store, display, reproduce, and transmit your content as needed to operate, secure, and provide the Service, and to let people play or share quizzes according to their visibility settings.', 'Public quizzes may appear in browse and search results. Unlisted quizzes are available to people with the link. Private quizzes are limited to the account that owns them. You can edit or delete your quizzes, subject to technical delays, backups, and records that must be retained by law.'] },
      { title: '4. Acceptable use', paragraphs: ['Use the Service lawfully and respectfully. You may not use it to harass, threaten, impersonate, exploit, or expose another person; publish unlawful, hateful, sexually exploitative, or otherwise harmful material; infringe someone’s intellectual-property or privacy rights; distribute malware; probe or disrupt the Service; evade access controls; or manipulate likes, play counts, rankings, or game results.', 'Our Community Guidelines explain these expectations in more detail and form part of these Terms. We may remove content, restrict a room, or suspend access when reasonably necessary to protect people, rights, or the Service.'] },
      { title: '5. Live games and fair play', paragraphs: ['Hosts are responsible for the quizzes they choose and for managing their room. Players must follow the host’s reasonable instructions and the Community Guidelines. Room PINs are for joining a game, not proof of identity. Do not share private room links or rejoin credentials without permission. Scores and game state are provided for entertainment and learning; the Service is not a certification or assessment authority.'] },
      { title: '6. QuizBlast and third-party services', paragraphs: ['The Service, its software, and its branding are owned by Vebox or its licensors and are protected by applicable law. These Terms do not transfer ownership of QuizBlast to you. The Service may link to or rely on third-party services, including image hosting and infrastructure providers; those services may have their own terms and privacy practices.'] },
      { title: '7. Availability, suspension, and changes', paragraphs: ['We work to keep QuizBlast useful and secure, but features may change, be interrupted, or become unavailable. We may update these Terms when the Service or applicable requirements change. We will post the current version here with a revised date. Continued use after an update takes effect means you accept the updated Terms, to the extent allowed by law.', 'You can stop using the Service at any time and request account deletion in Settings. We may suspend or end access for a serious or repeated breach, security risk, or legal requirement.'] },
      { title: '8. Disclaimers and liability', paragraphs: ['To the extent permitted by law, the Service is provided “as is” and “as available,” without promises that it will always be uninterrupted, error-free, or suitable for a particular purpose. Nothing in these Terms excludes a consumer right or other protection that cannot legally be excluded. To the extent permitted by law, Vebox is not responsible for indirect or consequential loss arising from use of the Service.'] },
      { title: '9. Contact and applicable law', paragraphs: ['These Terms are subject to the laws and mandatory protections that apply to you and the Service. Nothing here removes any non-waivable rights you may have. For questions about these Terms, visit the Vebox website.'] }
    ]
  },
  privacy: {
    title: t('Privacy Policy'),
    description: t('What information QuizBlast uses, why it is used, and the choices available to you.'),
    sections: [
      { title: '1. Information you provide', paragraphs: ['When you create an account, QuizBlast processes your display name, email address, and password verifier. Passwords are stored as salted cryptographic hashes, not as readable passwords. You may also provide quiz titles, descriptions, questions, answer options, explanations, and uploaded images.', 'When you join a live room, the Service processes your nickname, room membership, answers, and score so the game can run. Live room state is held temporarily by the game server; the application does not save a full answer-by-answer replay.'] },
      { title: '2. Technical and security information', paragraphs: ['The Service receives standard connection and request information needed to deliver pages, APIs, and live games. The application uses a keyed, pseudonymous hash of a client network address for rate limits and abuse prevention; the application database is not designed to store raw IP addresses. Hosting and network providers may keep their own security logs under their policies.', 'A completed live game may produce a compact history entry containing the quiz title, player count, and top scores. The database record is assigned a 90-day expiry timestamp. It does not contain the full set of player answers.'] },
      { title: '3. Cookies, browser storage, and offline features', paragraphs: ['Account sessions use a secure, HttpOnly refresh-token cookie. Short-lived access credentials are held in memory by the client. QuizBlast also uses browser storage for preferences such as theme and sound, temporary live-room rejoin details, and offline quiz likes and practice counts. Those offline totals stay in that browser and are not sent to the server.', 'The installable web app may cache public library data and static assets to support faster loading or offline browsing. See the Cookie Notice for details and browser controls.'] },
      { title: '4. How information is used', bullets: ['Provide accounts, quizzes, discovery, live rooms, and player scoring.', 'Save the quizzes, likes, and settings you request.', 'Protect accounts and rooms, limit abuse, troubleshoot errors, and maintain the Service.', 'Respond to support requests and comply with lawful obligations.'] },
      { title: '5. When information is shared', paragraphs: ['We do not sell personal information. Information is shared with service providers only as needed to operate QuizBlast, for example, database, hosting, security, and image-hosting providers, and with people who can access a quiz or room according to the visibility and sharing choices you make. We may also disclose information when required by law or when reasonably necessary to protect users, rights, and the Service.'] },
      { title: '6. Retention and your choices', paragraphs: ['Account and quiz information is retained while needed to provide the Service or meet legal and security obligations. You can edit or delete quizzes and request account deletion through Settings. Deleting an account removes or detaches account data as described by the Service’s deletion process; limited records may remain in backups or be retained where the law requires it. Live room data is temporary. Completed-game history is assigned the expiry period described above, and infrastructure backups may follow separate retention schedules.', 'You can clear browser storage or cookies through your browser settings. Clearing session storage may remove your ability to rejoin an active room.'] },
      { title: '7. Children and policy updates', paragraphs: ['QuizBlast is a general-audience quiz tool, not a service designed to collect children’s sensitive information. If you believe a child has provided personal information inappropriately, contact Vebox through its website. We may update this policy when the Service or its providers change; the revised date at the top shows when it was last updated.'] }
    ]
  },
  cookies: {
    title: 'Cookie Notice',
    description: t('A short guide to the cookies and browser storage used by QuizBlast.'),
    sections: [
      { title: '1. Essential session cookie', paragraphs: ['When you sign in, QuizBlast uses a refresh-token cookie to keep your account session working. It is marked Secure, HttpOnly, and SameSite=None, is scoped to the authentication API, and is rotated when refreshed. It is essential to sign-in and account security; it is not used for advertising. Blocking cookies may prevent sign-in from working in some browser or cross-site configurations.'] },
      { title: '2. Local and session storage', paragraphs: ['QuizBlast stores non-cookie data in your browser: your light/dark theme and sound preferences, temporary credentials needed to rejoin an active live room, and local engagement for quizzes opened while offline. Offline likes and play counts are local to that browser and are not shared with other users or sent to QuizBlast’s server.'] },
      { title: '3. PWA cache and controls', paragraphs: ['If you install QuizBlast or use it offline, the Service Worker may cache the app shell, static assets, and selected public browse data. This cache is used for app functionality, not advertising. You can remove it by clearing the site’s data in your browser or uninstalling the web app. Clearing the cache may require a network connection to reload the latest version.'] },
      { title: '4. Your choices', paragraphs: ['You can block or delete cookies and site data using your browser controls. If you block the essential session cookie or clear rejoin storage, sign-in or room recovery may stop working. QuizBlast does not currently use advertising cookies in this client build.'] }
    ]
  },
  'community-guidelines': {
    title: 'Community Guidelines',
    description: t('Keep QuizBlast curious, fair, and welcoming for everyone in the room.'),
    sections: [
      { title: '1. Treat people with respect', bullets: ['Keep nicknames and quiz content welcoming; do not bully, threaten, harass, or target people.', 'Do not impersonate another person or expose private or identifying information.', 'Remember that room PINs and nicknames are visible to other people in the game.'] },
      { title: '2. Make quizzes safe and lawful', bullets: ['Create and share content you have the right to use. Give credit where required and do not upload copyrighted images or text without permission.', 'Do not publish illegal, hateful, sexually exploitative, threatening, or otherwise harmful content.', 'Do not include another person’s sensitive information or encourage dangerous behavior.'] },
      { title: '3. Play fairly and protect the Service', bullets: ['Do not cheat, manipulate scores or engagement totals, spam rooms, or disrupt another host’s game.', 'Do not attempt to access accounts, rooms, or data that are not yours, or interfere with security controls.', 'Use the Service for quizzes and learning, not for scams, malware, or unlawful activity.'] },
      { title: '4. Moderation and contact', paragraphs: ['Vebox may remove content, close a room, or restrict an account when needed to address a safety, rights, security, or legal concern. If you have a concern about content or these guidelines, contact Vebox through its website. Include enough context to identify the issue, but do not send passwords or other sensitive credentials.'] }
    ]
  }
} as const;
}

type LegalDocument = 'terms' | 'privacy' | 'cookies' | 'community-guidelines';

const documentLinks: Array<{ id: LegalDocument; path: string; label: string }> = [
  { id: 'terms', path: '/terms', label: 'Terms of Service' },
  { id: 'privacy', path: '/privacy', label: 'Privacy Policy' },
  { id: 'cookies', path: '/cookies', label: 'Cookie Notice' },
  { id: 'community-guidelines', path: '/community-guidelines', label: 'Community Guidelines' }
];

export function LegalPage({ kind }: { kind: LegalDocument }) {
  const { t } = useI18n();
  const documents = buildDocuments(t);
  const document = documents[kind];
  return <article className="legal-page">
    <PageTitle eyebrow={t('QUIZBLAST POLICIES')} title={document.title} description={document.description}/>
    <div className="legal-meta"><span><Icon name="clock" size={15}/> {t('Last updated')} {t(LAST_UPDATED)}</span><span>{t('QuizBlast · operated by Vebox')}</span></div>
    <div className="legal-notice" role="note"><Icon name="info" size={18}/><p>{t('These policies describe the current QuizBlast experience. Check this page for updates as the service changes.')}</p></div>
    <div className="legal-layout">
      <nav className="legal-nav" aria-label={t('Legal documents')}>{documentLinks.map((link) => <NavLink key={link.id} to={link.path}>{t(link.label)}<Icon name="chevron" size={16}/></NavLink>)}</nav>
      <div className="legal-content">{document.sections.map((section) => <section key={section.title}><h2>{t(section.title)}</h2>{'paragraphs' in section && section.paragraphs.map((paragraph) => <p key={paragraph}>{t(paragraph)}</p>)}{'bullets' in section && <ul>{section.bullets.map((item) => <li key={item}>{t(item)}</li>)}</ul>}</section>)}</div>
    </div>
    <div className="legal-contact"><div><span className="eyebrow">{t('NEED A HAND?')}</span><strong>{t('Questions about these policies?')}</strong></div><a href="https://vebox.uz" target="_blank" rel="noopener noreferrer">{t('Visit Vebox')} <Icon name="external" size={15}/></a></div>
  </article>;
}
