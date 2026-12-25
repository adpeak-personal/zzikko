import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getBoardGroups, getCurrentUser, getMyShop } from '@/lib/data';
import { PageTitle } from '@/components/ui';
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
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/write');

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

  const { board: boardSlug = 'qna' } = await searchParams;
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
  const board = writable.find((item) => item.slug === boardSlug) ?? writable[0];
  if (!board) notFound();

  return (
    <div>
      <PageTitle
        title="글쓰기"
        desc={DESC[board.writeMode]}
      />
      {/* 게시판 설정(writeMode)에 따라 작성 화면이 갈린다 — 저장 형식은 같다 */}
      {board.writeMode === 'photo' ? (
        <PhotoForm boardGroups={writableGroups} board={board} />
      ) : board.writeMode === 'simple' ? (
        <SimpleForm boardGroups={writableGroups} board={board} shop={shop} />
      ) : board.writeMode === 'qna' ? (
        <QnaForm boardGroups={writableGroups} board={board} />
      ) : (
        <PostForm boardGroups={writableGroups} board={board} canPostNotice={me.role === '운영진'} />
      )}
    </div>
  );
}
