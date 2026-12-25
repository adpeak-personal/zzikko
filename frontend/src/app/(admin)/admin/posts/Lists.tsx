'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api';
import type { AdminComment, AdminPost } from '@/lib/types';
import { Tag } from '@/components/ui';
import { formatNumber, formatRelative } from '@/lib/utils';

const button = 'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:border-gray-500 disabled:opacity-40';
const danger = 'rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40';

/** 고르고 → 한 번에 처리. 글과 댓글이 같이 쓴다 */
function useBulk(kind: 'posts' | 'comments', ids: number[]) {
  const router = useRouter();
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // 처리하고 나면 목록에서 빠지는 것이 있다. 지금 보이는 것만 고른 것으로 친다
  const selected = picked.filter((id) => ids.includes(id));

  const run = async (action: string, done: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setMessage(null);
    try {
      const { changed } = await apiFetch<{ changed: number }>(`/admin/${kind}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ ids: selected, ...extra }),
      });
      setPicked([]);
      setMessage({ ok: true, text: `${changed}개를 ${done}` });
      router.refresh();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : '처리하지 못했습니다.' });
    } finally {
      setBusy(false);
    }
  };

  return {
    selected,
    disabled: busy || selected.length === 0,
    message,
    run,
    toggle: (id: number) => setPicked(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]),
    toggleAll: () => setPicked(selected.length === ids.length ? [] : ids),
  };
}

function Frame({ bulk, count, total, empty, actions, children }: {
  bulk: ReturnType<typeof useBulk>;
  count: number;
  total: number;
  empty: string;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      {bulk.message && (
        <p role="status" className={`rounded-xl px-4 py-3 text-sm ${bulk.message.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
          {bulk.message.text}
        </p>
      )}
      <section className="rounded-xl border border-gray-200 bg-white">
        {/* 아래쪽 글을 고르다가도 바로 누를 수 있게 붙여 둔다 (top-14 는 어드민 머리글 높이) */}
        <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-t-xl border-b border-gray-100 bg-white px-4 py-2.5">
          <label className="mr-auto flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" checked={count > 0 && bulk.selected.length === count} onChange={bulk.toggleAll} disabled={count === 0} className="size-4 accent-zz-600" />
            {bulk.selected.length > 0 ? `${bulk.selected.length}개 고름` : `전체 ${formatNumber(total)}개`}
          </label>
          {actions}
        </div>
        {count > 0 ? <ul className="divide-y divide-gray-50">{children}</ul> : <p className="py-16 text-center text-sm text-gray-400">{empty}</p>}
      </section>
    </div>
  );
}

function Row({ checked, onToggle, name, children }: { checked: boolean; onToggle: () => void; name: string; children: React.ReactNode }) {
  return (
    <li className={`flex gap-3 px-4 py-3 ${checked ? 'bg-zz-50/60' : 'hover:bg-gray-50'}`}>
      <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`${name} 고르기`} className="mt-0.5 size-4 shrink-0 accent-zz-600" />
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

const Author = ({ id, name }: { id: number; name: string }) => (
  <Link href={`/admin/users/${id}`} className="font-medium text-gray-600 hover:underline">
    {name}
  </Link>
);

export function PostList({ items, total, deleted, boards }: {
  items: AdminPost[];
  total: number;
  deleted: boolean;
  boards: { slug: string; name: string }[];
}) {
  const bulk = useBulk('posts', items.map((item) => item.id));
  const [target, setTarget] = useState('');
  const { selected, disabled, run } = bulk;
  const chosen = items.filter((item) => selected.includes(item.id));
  // 고른 글이 모두 공지면 내리고, 아니면 올린다
  const allNotice = chosen.length > 0 && chosen.every((item) => item.isNotice);

  const restore = () => {
    const own = chosen.filter((item) => item.deletedBy === '본인').length;
    if (own > 0 && !window.confirm(`${own}개는 글쓴이가 스스로 지운 글입니다. 그래도 되살릴까요?\n사진은 이미 지워졌을 수 있습니다.`)) return;
    void run('restore', '되살렸습니다.');
  };

  return (
    <Frame
      bulk={bulk}
      count={items.length}
      total={total}
      empty="해당하는 글이 없습니다."
      actions={
        deleted ? (
          <button type="button" disabled={disabled} onClick={restore} className={button}>
            되살리기
          </button>
        ) : (
          <>
            <select
              value={target}
              onChange={(event) => {
                const board = boards.find((item) => item.slug === event.target.value);
                setTarget('');
                if (board && window.confirm(`고른 글 ${selected.length}개를 '${board.name}' 게시판으로 옮길까요?`)) {
                  void run('move', `'${board.name}' 게시판으로 옮겼습니다.`, { boardSlug: board.slug });
                }
              }}
              disabled={disabled}
              aria-label="게시판 옮기기"
              className={button}
            >
              <option value="">게시판 옮기기</option>
              {boards.map((board) => (
                <option key={board.slug} value={board.slug}>
                  {board.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void run('notice', allNotice ? '공지에서 내렸습니다.' : '공지로 올렸습니다.', { on: !allNotice })}
              className={button}
            >
              {allNotice ? '공지 내리기' : '공지로 올리기'}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => window.confirm(`고른 글 ${selected.length}개를 지울까요?`) && void run('delete', '지웠습니다.')}
              className={danger}
            >
              지우기
            </button>
          </>
        )
      }
    >
      {items.map((post) => (
        <Row key={post.id} checked={selected.includes(post.id)} onToggle={() => bulk.toggle(post.id)} name={post.title}>
          <p className="flex items-center gap-1.5 text-sm">
            {post.isNotice && <Tag tone="zz">공지</Tag>}
            {deleted ? (
              <span className="line-clamp-1 text-gray-800">{post.title}</span>
            ) : (
              <Link href={`/board/${post.boardSlug}/${post.id}`} target="_blank" className="line-clamp-1 text-gray-900 hover:underline">
                {post.title}
              </Link>
            )}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs text-gray-400">
            <Author id={post.authorId} name={post.authorNickname} />
            <span>{[post.boardName, post.category].filter(Boolean).join(' · ')}</span>
            <span>조회 {formatNumber(post.views)}</span>
            <span>댓글 {formatNumber(post.commentCount)}</span>
            <span>{formatRelative(post.createdAt)}</span>
            {post.deletedAt && (
              <span className="text-red-600">
                {formatRelative(post.deletedAt)} {post.deletedBy ? `${post.deletedBy}이 지움` : '지움'}
              </span>
            )}
          </p>
        </Row>
      ))}
    </Frame>
  );
}

export function CommentList({ items, total, deleted }: { items: AdminComment[]; total: number; deleted: boolean }) {
  const bulk = useBulk('comments', items.map((item) => item.id));
  const { selected, disabled, run } = bulk;

  return (
    <Frame
      bulk={bulk}
      count={items.length}
      total={total}
      empty="해당하는 댓글이 없습니다."
      actions={
        deleted ? (
          <button type="button" disabled={disabled} onClick={() => void run('restore', '되살렸습니다.')} className={button}>
            되살리기
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => window.confirm(`고른 댓글 ${selected.length}개를 지울까요?`) && void run('delete', '지웠습니다.')}
            className={danger}
          >
            지우기
          </button>
        )
      }
    >
      {items.map((comment) => (
        <Row key={comment.id} checked={selected.includes(comment.id)} onToggle={() => bulk.toggle(comment.id)} name={comment.content.slice(0, 20)}>
          <p className="line-clamp-3 whitespace-pre-line break-words text-sm text-gray-900">{comment.content}</p>
          <p className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs text-gray-400">
            <Author id={comment.authorId} name={comment.authorNickname} />
            {comment.postDeleted ? (
              <span>{comment.postTitle} (지운 글)</span>
            ) : (
              <Link href={`/board/${comment.boardSlug}/${comment.postId}`} target="_blank" className="hover:underline">
                {comment.postTitle}
              </Link>
            )}
            <span>{formatRelative(comment.createdAt)}</span>
            {comment.deletedAt && <span className="text-red-600">{formatRelative(comment.deletedAt)} 지움</span>}
          </p>
        </Row>
      ))}
    </Frame>
  );
}
