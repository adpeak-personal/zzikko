import Link from 'next/link';
import { redirect } from 'next/navigation';
import { apiGet } from '@/lib/api.server';
import { query } from '@/lib/api';
import { getCurrentUser } from '@/lib/data';
import type { AdminUser, AdminUserFilter, Paged } from '@/lib/types';
import { Pager, Tabs } from '@/components/admin/ListNav';
import { Avatar, Tag } from '@/components/ui';
import { formatDate, formatNumber } from '@/lib/utils';

export const metadata = { title: '회원 관리' };

const FILTERS: { value: AdminUserFilter; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: '회원', label: '회원' },
  { value: '판매자', label: '판매자' },
  { value: '운영진', label: '운영진' },
  { value: 'suspended', label: '글쓰기 제한' },
  { value: 'withdrawn', label: '탈퇴' },
];

const SORTS = [
  { value: 'latest', label: '최근 가입순' },
  { value: 'posts', label: '글 많은 순' },
  { value: 'comments', label: '댓글 많은 순' },
];

const field = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-zz-400';

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; q?: string; sort?: string; page?: string }>;
}) {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/admin/users');
  if (me.role !== '운영진') redirect('/');

  const params = await searchParams;
  const filter = FILTERS.find((item) => item.value === params.filter)?.value ?? 'all';
  const sort = SORTS.find((item) => item.value === params.sort)?.value ?? 'latest';
  const q = params.q?.trim().slice(0, 50) || undefined;
  const page = Math.max(1, Math.floor(Number(params.page)) || 1);

  const data = await apiGet<Paged<AdminUser> & { counts: Record<AdminUserFilter, number> }>(
    `/admin/users${query({ filter, q, sort, page })}`,
  );

  // 기본값은 주소에서 뺀다
  const href = (next: { filter?: string; page?: number }) => {
    const target = next.filter ?? filter;
    return `/admin/users${query({
      filter: target === 'all' ? undefined : target,
      q,
      sort: sort === 'latest' ? undefined : sort,
      page: next.page && next.page > 1 ? next.page : undefined,
    })}`;
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-gray-900">회원 관리</h1>
        <p className="mt-1 text-sm text-gray-500">닉네임을 누르면 권한과 등급을 바꾸거나 글쓰기를 제한할 수 있습니다.</p>
      </div>

      <Tabs
        items={FILTERS.map(({ value, label }) => ({ href: href({ filter: value }), label, count: data.counts[value], active: value === filter }))}
      />

      <form className="flex flex-wrap gap-2">
        {filter !== 'all' && <input type="hidden" name="filter" value={filter} />}
        <select key={sort} name="sort" defaultValue={sort} aria-label="정렬" className={field}>
          {SORTS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <input
          key={q}
          name="q"
          defaultValue={q}
          maxLength={50}
          placeholder="닉네임 · 이메일 · 매장 이름"
          aria-label="회원 찾기"
          className={`${field} min-w-0 flex-1 sm:max-w-xs`}
        />
        <button className="rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white">찾기</button>
      </form>

      <section className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        {data.items.length > 0 ? (
          <table className="w-full text-sm">
            <thead className="border-b border-gray-100 text-left text-xs text-gray-500">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium">
                <th>회원</th>
                <th className="hidden md:table-cell">가입 방법</th>
                <th className="hidden sm:table-cell">등급</th>
                <th className="text-right">글</th>
                <th className="text-right">댓글</th>
                <th className="text-right">{filter === 'withdrawn' ? '탈퇴일' : '가입일'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {data.items.map((user) => (
                <tr key={user.id} className="hover:bg-gray-50 [&>td]:px-4 [&>td]:py-2.5">
                  <td className="w-full max-w-0">
                    <Link href={`/admin/users/${user.id}`} className="flex items-center gap-2.5">
                      <Avatar user={user} size={28} />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="truncate font-semibold text-gray-900">{user.nickname}</span>
                          {user.role !== '회원' && <Tag tone={user.role === '운영진' ? 'dark' : 'shop'}>{user.role}</Tag>}
                          {user.suspendedUntil && <Tag tone="warn">글쓰기 제한</Tag>}
                        </span>
                        {(user.shopName || user.email) && (
                          <span className="block truncate text-xs text-gray-400">{[user.shopName, user.email].filter(Boolean).join(' · ')}</span>
                        )}
                      </span>
                    </Link>
                  </td>
                  <td className="hidden whitespace-nowrap text-gray-500 md:table-cell">{user.joinedBy ?? '–'}</td>
                  <td className="hidden whitespace-nowrap text-gray-500 sm:table-cell">{user.level}</td>
                  <td className="text-right tabular-nums text-gray-700">{formatNumber(user.postCount)}</td>
                  <td className="text-right tabular-nums text-gray-700">{formatNumber(user.commentCount)}</td>
                  <td className="whitespace-nowrap text-right text-xs text-gray-500">{formatDate(user.withdrawnAt ?? user.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-16 text-center text-sm text-gray-400">{q ? `'${q}' 에 맞는 회원이 없습니다.` : '해당하는 회원이 없습니다.'}</p>
        )}
      </section>

      <Pager page={page} total={data.total} size={data.size} makeHref={(n) => href({ page: n })} />
    </div>
  );
}
