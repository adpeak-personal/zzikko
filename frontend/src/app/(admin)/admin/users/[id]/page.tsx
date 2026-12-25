import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { apiGetOrNull } from '@/lib/api.server';
import { getCurrentUser } from '@/lib/data';
import type { AdminComment, AdminPost, AdminUser } from '@/lib/types';
import { Avatar, LevelBadge, Tag } from '@/components/ui';
import { formatNumber, formatRelative } from '@/lib/utils';
import { MemberActions } from './MemberActions';

export const metadata = { title: '회원 정보' };

interface Response {
  user: AdminUser;
  recentPosts: AdminPost[];
  recentComments: AdminComment[];
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getCurrentUser();
  if (!me) redirect(`/login?next=/admin/users/${encodeURIComponent(id)}`);
  if (me.role !== '운영진') redirect('/');
  if (!/^[1-9]\d{0,8}$/.test(id)) notFound();

  const data = await apiGetOrNull<Response>(`/admin/users/${id}`);
  if (!data) notFound();
  const { user, recentPosts, recentComments } = data;

  const facts = [
    ['이메일', user.email ?? '없음'],
    ['가입 방법', user.joinedBy ?? '–'],
    ['가입일', user.createdAt.slice(0, 16)],
    ['지역', user.region],
    ['매장', user.shopName ?? '없음'],
    ...(user.withdrawnAt ? [['탈퇴일', user.withdrawnAt.slice(0, 16)]] : []),
  ];

  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/admin/users" className="inline-flex items-center gap-0.5 text-sm text-gray-500 hover:text-gray-900">
        <ChevronLeft size={15} /> 회원 목록
      </Link>

      <section className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Avatar user={user} size={40} />
          <h1 className="min-w-0 break-all text-xl font-bold text-gray-900">{user.nickname}</h1>
          {user.role !== '운영진' && !user.withdrawnAt && <LevelBadge level={user.level} />}
          {user.role !== '회원' && <Tag tone={user.role === '운영진' ? 'dark' : 'shop'}>{user.role}</Tag>}
          {user.withdrawnAt && <Tag>탈퇴</Tag>}
        </div>
        <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {facts.map(([name, value]) => (
            <div key={name} className="flex gap-3">
              <dt className="w-16 shrink-0 text-gray-400">{name}</dt>
              <dd className="min-w-0 break-all text-gray-800">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {!user.withdrawnAt && <MemberActions user={user} isMe={user.id === me.id} />}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Recent title="쓴 글" count={user.postCount} href={`/admin/posts?authorId=${user.id}`}>
          {recentPosts.map((post) => (
            <Item key={post.id} href={`/board/${post.boardSlug}/${post.id}`} text={post.title} meta={`${post.boardName} · ${formatRelative(post.createdAt)}`} />
          ))}
        </Recent>
        <Recent title="쓴 댓글" count={user.commentCount} href={`/admin/posts?tab=comments&authorId=${user.id}`}>
          {recentComments.map((comment) => (
            <Item
              key={comment.id}
              href={`/board/${comment.boardSlug}/${comment.postId}`}
              text={comment.content}
              meta={`${comment.postTitle} · ${formatRelative(comment.createdAt)}`}
            />
          ))}
        </Recent>
      </div>
    </div>
  );
}

function Recent({ title, count, href, children }: { title: string; count: number; href: string; children: React.ReactNode[] }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
        <h2 className="text-sm font-bold text-gray-900">
          {title} {formatNumber(count)}
        </h2>
        {count > 0 && (
          <Link href={href} className="text-xs text-zz-600 hover:underline">
            모두 보기 →
          </Link>
        )}
      </header>
      {children.length > 0 ? (
        <ul className="divide-y divide-gray-50">{children}</ul>
      ) : (
        <p className="py-8 text-center text-sm text-gray-400">아직 없습니다.</p>
      )}
    </section>
  );
}

function Item({ href, text, meta }: { href: string; text: string; meta: string }) {
  return (
    <li>
      <Link href={href} className="block px-5 py-2.5 hover:bg-gray-50">
        <span className="line-clamp-1 text-sm text-gray-800">{text}</span>
        <span className="line-clamp-1 text-xs text-gray-400">{meta}</span>
      </Link>
    </li>
  );
}
