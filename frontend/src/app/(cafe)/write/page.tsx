import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getBoardGroups, getCurrentUser, getMyShop } from '@/lib/data';
import { PageTitle } from '@/components/ui';
import { BoardPicker } from './BoardPicker';
import { PostForm } from './PostForm';
import { PhotoForm } from './PhotoForm';
import { SimpleForm } from './SimpleForm';
import { QnaForm } from './QnaForm';

export const metadata: Metadata = { title: '글쓰기' };

const DESC: Record<string, string> = {
  photo: '사진을 올리고 짧은 설명을 남겨주세요.',
  simple: '시세표 사진을 올리고 조건을 적어주세요. 연락처는 매장 링크로 나갑니다.',
  qna: '받은 조건이 괜찮은지 물어보세요. 기종과 통신사를 적어두시면 답변이 빨라집니다.',
  editor: '궁금한 건 물어보고, 알게 된 정보는 나눠주세요.',
};

export default async function WritePage({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  const { board: boardSlug } = await searchParams;

  const me = await getCurrentUser();
  // 게시판은 작성 화면에서 못 바꾸므로, 로그인하고 돌아올 때 고른 게시판을 잃으면 안 된다
  const here = boardSlug ? `/write?board=${encodeURIComponent(boardSlug)}` : '/write';
  if (!me) redirect(`/login?next=${encodeURIComponent(here)}`);

  // 다 쓰고 나서 막히면 쓴 글을 잃는다 — 들어올 때 알려 준다
  if (me.suspendedUntil) {
    return (
      <div>
        <PageTitle title="글쓰기" />
        <p className="rounded-xl bg-amber-50 px-5 py-4 text-sm leading-relaxed text-amber-900">
          운영진이 글쓰기를 제한한 계정입니다.
          {!me.suspendedUntil.startsWith('9999') && ` ${me.suspendedUntil.slice(0, 16)} 이후에 다시 쓸 수 있습니다.`}
          {me.suspendReason && <span className="block">사유: {me.suspendReason}</span>}
        </p>
      </div>
    );
  }

  const boardGroups = await getBoardGroups();

  // 판매자 시세 글 아래에 붙을 링크를 안내하려고 받아 둔다. 판매자가 아니면 null 이다
  const shop = me.role === '판매자' ? await getMyShop() : null;

  // 어드민이 관리하는 게시판(IT 소식·스펙 비교·유심 요금제)은 글쓰기 대상이 아니고,
  // 판매자 전용 게시판은 판매자·운영진에게만, 관리자 전용 게시판은 운영진에게만 보여준다
  const writableGroups = boardGroups
    .map((group) => ({
      ...group,
      boards: group.boards.filter(
        (board) =>
          board.type !== 'news' &&
          board.type !== 'spec' &&
          board.type !== 'plan' &&
          (!board.sellerOnly || me.role === '판매자' || me.role === '운영진') &&
          (!board.adminOnly || me.role === '운영진'),
      ),
    }))
    .filter((group) => group.boards.length > 0);

  const writable = writableGroups.flatMap((group) => group.boards);
  if (writable.length === 0) notFound();

  // 게시판을 안 정했거나 여기 쓸 수 없는 게시판이면 먼저 고르게 한다 —
  // 아무 게시판이나 골라 주면 엉뚱한 곳에 쓰고도 바꿀 수가 없다
  const board = writable.find((item) => item.slug === boardSlug);
  if (!board) {
    return (
      <div>
        <PageTitle title="글쓰기" desc="어느 게시판에 쓸지 골라 주세요." />
        <BoardPicker boardGroups={writableGroups} />
      </div>
    );
  }

  return (
    <div>
      <PageTitle
        title="글쓰기"
        desc={DESC[board.writeMode]}
      />
      {/* 게시판 설정(writeMode)에 따라 작성 화면이 갈린다 — 저장 형식은 같다 */}
      {board.writeMode === 'photo' ? (
        <PhotoForm board={board} />
      ) : board.writeMode === 'simple' ? (
        <SimpleForm board={board} shop={shop} />
      ) : board.writeMode === 'qna' ? (
        <QnaForm board={board} />
      ) : (
        <PostForm board={board} canPostNotice={me.role === '운영진'} />
      )}
    </div>
  );
}
