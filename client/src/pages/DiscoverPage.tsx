import { useMemo, useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Button, EmptyState, PageTitle, QuizCard, SkeletonCard } from '../components/UI';
import { api } from '../lib/api';
import { categories, seedQuizzes } from '../data/seed';
import type { ApiList, Difficulty, Quiz } from '../types';

const PAGE_SIZE = 12;
const difficulties: Array<Difficulty | 'all'> = ['all', 'easy', 'medium', 'hard', 'expert'];

export default function DiscoverPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [difficulty, setDifficulty] = useState<Difficulty | 'all'>('all');
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  const [offline, setOffline] = useState(false);
  const getKey = (index: number, previous: ApiList<Quiz> | null) => {
    if (previous && !previous.nextCursor) return null;
    const cursor = index === 0 ? '' : previous?.nextCursor;
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), sort });
    if (cursor) params.set('cursor', cursor);
    if (category !== 'all') params.set('category', category);
    if (difficulty !== 'all') params.set('difficulty', difficulty);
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
      return { items: seedQuizzes, nextCursor: null };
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
        (category === 'all' || quiz.category === category) && (difficulty === 'all' || quiz.difficulty === difficulty);
    });
  }, [data, query, category, difficulty]);
  const canLoadMore = !!data?.[data.length - 1]?.nextCursor;
  const clearFilters = () => { setQuery(''); setCategory('all'); setDifficulty('all'); };

  return <section className="discover-page">
    <PageTitle eyebrow="THE QUIZ LIBRARY" title="Find your next good question." description="Browse bright, bite-sized rounds made for a room full of curious people." action={<Link to="/create"><Button variant="secondary"><Icon name="plus"/> Make a quiz</Button></Link>}/>
    <div className="discovery-tools"><label className="search-control"><Icon name="search" size={19}/><input aria-label="Search quizzes" placeholder="Search quizzes, topics, ideas…" value={query} onChange={(event) => setQuery(event.target.value)}/>{query && <button onClick={() => setQuery('')} aria-label="Clear search"><Icon name="close" size={16}/></button>}</label>
      <div className="filter-row"><label><span>Topic</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All topics</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label><span>Level</span><select value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty | 'all')}>{difficulties.map((item) => <option key={item} value={item}>{item === 'all' ? 'Any level' : `${item[0].toUpperCase()}${item.slice(1)}`}</option>)}</select></label>
        <label><span>Order</span><select value={sort} onChange={(event) => setSort(event.target.value as 'popular' | 'new')}><option value="popular">Trending</option><option value="new">Newest</option></select></label>
      </div>
    </div>
    {(error || offline) && <div className="inline-note"><Icon name="info" size={16}/> Showing saved quizzes while we reconnect.</div>}
    {isLoading ? <div className="quiz-grid">{[0, 1, 2, 3, 4, 5].map((item) => <SkeletonCard key={item}/>)}</div> : quizzes.length ? <>
      <div className="results-heading"><span><strong>{quizzes.length}</strong> {quizzes.length === 1 ? 'round' : 'rounds'} to explore</span><span>Every round is better with a team.</span></div>
      <div className="quiz-grid">{quizzes.map((quiz) => <QuizCard key={quiz.id} quiz={quiz}/>)}</div>
      {canLoadMore && <div className="load-more"><Button variant="secondary" onClick={() => void setSize(size + 1)}>Load more quizzes <Icon name="arrow"/></Button></div>}
    </> : <EmptyState title="No quizzes on that wavelength." action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}>Try another topic or level — there’s always a fresh angle.</EmptyState>}
    <div className="discover-bottom"><span>Have a great quiz in mind?</span><Link to="/create">Start a draft <Icon name="arrow" size={16}/></Link></div>
  </section>;
}
