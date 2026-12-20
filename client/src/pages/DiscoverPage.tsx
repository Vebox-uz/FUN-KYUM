import { useMemo, useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { CustomSelect, type SelectOption } from '../components/CustomSelect';
import { getCategoryColor } from '../components/ThemePreview';
import { Button, EmptyState, PageTitle, QuizCard, SkeletonCard } from '../components/UI';
import { api } from '../lib/api';
import { categories } from '../data/categories';
import { loadSeedQuizzes } from '../data/seedLibrary';
import type { ApiList, Difficulty, Quiz } from '../types';
import { QUIZ_LANGUAGES } from '../i18n/locales';
import { useI18n, type Translate } from '../i18n/useI18n';

const PAGE_SIZE = 12;

function buildTopicOptions(t: Translate): SelectOption<string>[] {
  return [
  { value: 'all', label: t('All topics'), description: t('Every subject in the library'), preview: <span className="topic-dot topic-dot-all" /> },
  ...categories.map((item) => ({
    value: item,
    label: item,
    preview: <span className="topic-dot" style={{ backgroundColor: getCategoryColor(item) }} />
  }))
  ];
}

function buildLevelOptions(t: Translate): SelectOption<Difficulty | 'all'>[] {
  return [
  { value: 'all', label: t('Any level'), preview: <span className="level-bars level-0"><i /><i /><i /><i /></span> },
  { value: 'easy', label: t('Easy'), preview: <span className="level-bars level-1"><i /><i /><i /><i /></span> },
  { value: 'medium', label: t('Medium'), preview: <span className="level-bars level-2"><i /><i /><i /><i /></span> },
  { value: 'hard', label: t('Hard'), preview: <span className="level-bars level-3"><i /><i /><i /><i /></span> },
  { value: 'expert', label: t('Expert'), preview: <span className="level-bars level-4"><i /><i /><i /><i /></span> }
  ];
}

function buildLanguageOptions(t: Translate): SelectOption<string>[] {
  return [
  { value: 'all', label: t('Any language'), description: t('Quizzes in every language'), preview: <Icon name="globe" size={16} /> },
  ...QUIZ_LANGUAGES.map((language) => ({
    value: language.id,
    label: language.label,
    description: `${language.short} · quiz content language`,
    badge: language.short
  }))
  ];
}

function buildSortOptions(t: Translate): SelectOption<'popular' | 'new'>[] {
  return [
  { value: 'popular', label: t('Trending'), description: t('Most played rounds first'), preview: <Icon name="spark" size={16} /> },
  { value: 'new', label: t('Newest'), description: t('Recently added quizzes'), preview: <Icon name="clock" size={16} /> }
  ];
}

export default function DiscoverPage() {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [difficulty, setDifficulty] = useState<Difficulty | 'all'>('all');
  const [language, setLanguage] = useState('all');
  const topicOptions = useMemo(() => buildTopicOptions(t), [t]);
  const levelOptions = useMemo(() => buildLevelOptions(t), [t]);
  const languageOptions = useMemo(() => buildLanguageOptions(t), [t]);
  const sortOptions = useMemo(() => buildSortOptions(t), [t]);
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  const [offline, setOffline] = useState(false);
  const getKey = (index: number, previous: ApiList<Quiz> | null) => {
    if (previous && !previous.nextCursor) return null;
    const cursor = index === 0 ? '' : previous?.nextCursor;
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), sort });
    if (cursor) params.set('cursor', cursor);
    if (category !== 'all') params.set('category', category);
    if (difficulty !== 'all') params.set('difficulty', difficulty);
    if (language !== 'all') params.set('language', language);
    if (query.trim()) params.set('search', query.trim());
    return `/quizzes?${params.toString()}`;
  };
  const { data, error, size, setSize, isLoading } = useSWRInfinite<ApiList<Quiz>>(getKey, async (key) => {
    const searchParams = key.slice(key.indexOf('?'));
    try {
      const page = await api.quizzes(searchParams);
      setOffline(false);
      return page;
    } catch {
      setOffline(true);
      if (new URLSearchParams(searchParams).has('cursor')) return { items: [], nextCursor: null };
      return { items: await loadSeedQuizzes(), nextCursor: null };
    }
  }, { revalidateFirstPage: false, persistSize: false });
  const quizzes = useMemo(() => {
    const all = data?.flatMap((page) => page.items) ?? [];
    const seen = new Set<string>();
    return all.filter((quiz) => {
      if (seen.has(quiz.id)) return false;
      seen.add(quiz.id);
      const search = query.trim().toLocaleLowerCase();
      return (!search || `${quiz.title} ${quiz.description} ${quiz.category}`.toLocaleLowerCase().includes(search)) &&
        (category === 'all' || quiz.category === category) && (difficulty === 'all' || quiz.difficulty === difficulty) &&
        (language === 'all' || (quiz.language ?? 'en') === language);
    });
  }, [data, query, category, difficulty, language]);
  const canLoadMore = !!data?.[data.length - 1]?.nextCursor;
  const clearFilters = () => { setQuery(''); setCategory('all'); setDifficulty('all'); setLanguage('all'); };
  const activeFilters = [category !== 'all', difficulty !== 'all', language !== 'all', Boolean(query.trim())].filter(Boolean).length;

  return <section className="discover-page">
    <PageTitle eyebrow="THE QUIZ LIBRARY" title={t('Find your next good question.')} description={t('Browse bright, bite-sized rounds made for a room full of curious people.')} action={<Link to="/create"><Button variant="secondary"><Icon name="plus"/> {t('Make a quiz')}</Button></Link>}/>
    <div className="discovery-tools">
      <label className="search-control"><Icon name="search" size={19}/><input aria-label={t('Search quizzes')} placeholder={t('Search quizzes, topics, ideas…')} value={query} onChange={(event) => setQuery(event.target.value)}/>{query && <button type="button" onClick={() => setQuery('')} aria-label={t('Clear search')}><Icon name="close" size={16}/></button>}</label>
      <div className="filter-row">
        <CustomSelect
          label={t('Topic')}
          value={category}
          options={topicOptions}
          onChange={setCategory}
          searchable
          searchPlaceholder="Search topics…"
          className="filter-select"
        />
        <CustomSelect
          label={t('Level')}
          value={difficulty}
          options={levelOptions}
          onChange={setDifficulty}
          className="filter-select"
        />
        <CustomSelect
          label={t('Language')}
          value={language}
          options={languageOptions}
          onChange={setLanguage}
          searchable
          searchPlaceholder={t('Search languages…')}
          className="filter-select"
        />
        <CustomSelect
          label={t('Order')}
          value={sort}
          options={sortOptions}
          onChange={setSort}
          className="filter-select"
        />
        {activeFilters > 0 && (
          <button type="button" className="filter-clear" onClick={clearFilters}>
            <Icon name="close" size={14}/> {t('Clear filters')} ({activeFilters})
          </button>
        )}
      </div>
    </div>
    {(error || offline) && <div className="inline-note"><Icon name="info" size={16}/> {t('Showing saved quizzes while we reconnect.')}</div>}
    {isLoading ? <div className="quiz-grid">{[0, 1, 2, 3, 4, 5].map((item) => <SkeletonCard key={item}/>)}</div> : quizzes.length ? <>
      <div className="results-heading"><span><strong>{quizzes.length}</strong> {quizzes.length === 1 ? t('round') : t('rounds')} {t('to explore')}</span><span>{t('Every round is better with a team.')}</span></div>
      <div className="quiz-grid">{quizzes.map((quiz) => <QuizCard key={quiz.id} quiz={quiz}/>)}</div>
      {canLoadMore && <div className="load-more"><Button variant="secondary" onClick={() => void setSize(size + 1)}>{t('Load more quizzes')} <Icon name="arrow"/></Button></div>}
    </> : <EmptyState title={t('No quizzes on that wavelength.')} action={<Button variant="secondary" onClick={clearFilters}>{t('Clear filters')}</Button>}>{t('Try another topic or level. There’s always a fresh angle.')}</EmptyState>}
    <div className="discover-bottom"><span>{t('Have a great quiz in mind?')}</span><Link to="/create">{t('Start a draft')} <Icon name="arrow" size={16}/></Link></div>
  </section>;
}
