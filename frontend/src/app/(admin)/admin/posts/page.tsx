import Link from 'next/link';
import { redirect } from 'next/navigation';
import { X } from 'lucide-react';
import { apiGet, apiGetOrNull } from '@/lib/api.server';
import { query } from '@/lib/api';
import { getBoards, getCurrentUser } from '@/lib/data';
import type { AdminComment, AdminPost, AdminUser, Paged } from '@/lib/types';
import { Pager, Tabs } from '@/components/admin/ListNav';
import { CommentList, PostList } from './Lists';

export const metadata = { title: '게시글 관리' };

const TABS = [
  { value: 'live', label: '글' },
  { value: 'notice', label: '공지' },
  { value: 'deleted', label: '지운 글' },
  { value: 'comments', label: '댓글' },
  { value: 'deleted-comments', label: '지운 댓글' },
];

const SORTS = [
  { value: 'latest', label: '최신순' },
  { value: 'views', label: '조회 많은 순' },
  { value: 'comments', label: '댓글 많은 순' },
];

const field = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-zz-400';

type Search = { tab?: string; board?: string; q?: string; scope?: string; sort?: string; authorId?: string; page?: string };

export default async function AdminPostsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/admin/posts');
  if (me.role !== '운영진') redirect('/');

  const params = await searchParams;
  const tab = TABS.find((item) => item.value === params.tab)?.value ?? 'live';
  const isComments = tab === 'comments' || tab === 'deleted-comments';
  const q = params.q?.trim().slice(0, 50) || undefined;
  const page = Math.max(1, Math.floor(Number(params.page)) || 1);
  const authorId = /^[1-9]\d{0,8}$/.test(params.authorId ?? '') ? params.authorId : undefined;
  const scope = params.scope === 'author' ? 'author' : undefined;

  // 기사·기종·요금제 게시판은 글이 아니라 각자의 화면에서 관리한다
  const boards = (await getBoards()).filter((board) => !['news', 'spec', 'plan'].includes(board.type));
  const board = isComments ? undefined : boards.find((item) => item.slug === params.board)?.slug;
  const sort = isComments ? undefined : SORTS.find((item) => item.value === params.sort && item.value !== 'latest')?.value;

  const [posts, comments, author] = await Promise.all([
    isComments ? null : apiGet<Paged<AdminPost>>(`/admin/posts${query({ state: tab, board, q, scope, sort, authorId, page })}`),
    isComments
      ? apiGet<Paged<AdminComment>>(`/admin/comments${query({ state: tab === 'comments' ? 'live' : 'deleted', q, scope, authorId, page })}`)
      : null,
    authorId ? apiGetOrNull<{ user: AdminUser }>(`/admin/users/${authorId}`) : null,
  ]);
  const list = (posts ?? comments)!;

  const href = (next: Partial<Record<keyof Search, string | number | undefined>>) =>
    `/admin/posts${query({ tab: tab === 'live' ? undefined : tab, board, q, scope, sort, authorId, ...next })}`;

  // 거르기나 쪽이 바뀌면 골라 둔 것을 비운다 — 안 보이는 글까지 지워지면 안 된다
  const listKey = href({ page });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-gray-900">게시글 관리</h1>
        <p className="mt-1 text-sm text-gray-500">글과 댓글을 골라 한 번에 지우거나 옮깁니다. 지운 것은 되살릴 수 있습니다.</p>
      </div>

      <Tabs
        items={TABS.map(({ value, label }) => ({ href: href({ tab: value === 'live' ? undefined : value }), label, active: value === tab }))}
      />

      <form className="flex flex-wrap gap-2" key={`form:${listKey}`}>
        {tab !== 'live' && <input type="hidden" name="tab" value={tab} />}
        {authorId && <input type="hidden" name="authorId" value={authorId} />}
        {!isComments && (
          <>
            <select name="board" defaultValue={board ?? ''} aria-label="게시판" className={field}>
              <option value="">모든 게시판</option>
              {boards.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </select>
            <select name="sort" defaultValue={sort ?? 'latest'} aria-label="정렬" className={field}>
              {SORTS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {value === 'latest' && tab === 'deleted' ? '최근 지운 순' : label}
                </option>
              ))}
            </select>
          </>
        )}
        <select name="scope" defaultValue={scope ?? ''} aria-label="검색 범위" className={field}>
          <option value="">{isComments ? '내용' : '제목+내용'}</option>
          <option value="author">글쓴이</option>
        </select>
        <input name="q" defaultValue={q} maxLength={50} placeholder="검색어" aria-label="검색어" className={`${field} min-w-0 flex-1 sm:max-w-xs`} />
        <button className="rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white">찾기</button>
      </form>

      {authorId && (
        <Link
          href={href({ authorId: undefined })}
          className="inline-flex items-center gap-1 rounded-full bg-zz-50 px-3 py-1 text-xs font-semibold text-zz-700"
        >
          {author?.user.nickname ?? `회원 ${authorId}`} 님이 쓴 것만 <X size={13} aria-label="해제" />
        </Link>
      )}

      {posts && <PostList key={listKey} items={posts.items} total={posts.total} deleted={tab === 'deleted'} boards={boards.map(({ slug, name }) => ({ slug, name }))} />}
      {comments && <CommentList key={listKey} items={comments.items} total={comments.total} deleted={tab === 'deleted-comments'} />}

      <Pager page={page} total={list.total} size={list.size} makeHref={(n) => href({ page: n > 1 ? n : undefined })} />
    </div>
  );
}
