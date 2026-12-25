'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api';
import type { AdminUser, MemberLevel, MemberRole } from '@/lib/types';

const LEVELS: MemberLevel[] = ['새싹', '눈팅러', '단골', '고수', '성지지기'];
const ROLES: MemberRole[] = ['회원', '판매자', '운영진'];
const PERIODS = [
  { value: '1', label: '1일' },
  { value: '7', label: '7일' },
  { value: '30', label: '30일' },
  { value: '', label: '무기한' },
];

// 폭은 쓰는 자리에서 준다 — 여기에 w-full 을 두면 나란히 놓은 칸이 찌그러진다
const box = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-zz-400 disabled:bg-gray-50 disabled:text-gray-400';
const field = `${box} w-full`;
const button = 'rounded-lg px-4 py-2 text-sm font-semibold transition disabled:opacity-40';

const ROLE_WARNING: Record<MemberRole, string> = {
  운영진: '운영진이 되면 어드민의 모든 기능을 쓸 수 있습니다. 회원 정보도 볼 수 있습니다.',
  판매자: '판매자가 되면 시세표를 올릴 수 있습니다.',
  회원: '지금 권한을 거두고 일반 회원으로 바꿉니다.',
};

export function MemberActions({ user, isMe }: { user: AdminUser; isMe: boolean }) {
  const router = useRouter();
  const [days, setDays] = useState('7');
  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run: Run = async (path, method, body, done) => {
    setBusy(true);
    setMessage(null);
    try {
      await apiFetch(`/admin/users/${user.id}${path}`, { method, body: JSON.stringify(body) });
      setMessage({ ok: true, text: done });
      router.refresh();
    } catch (err) {
      const text = err instanceof ApiError ? (err.issues?.[0]?.message ?? err.message) : '저장하지 못했습니다.';
      setMessage({ ok: false, text });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {message && (
        <p role="status" className={`rounded-xl px-4 py-3 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
          {message.text}
        </p>
      )}

      {/* 저장하면 서버가 정한 값으로 입력칸을 다시 채운다 (권한을 바꾸면 등급도 따라 바뀐다) */}
      <EditForm key={[user.nickname, user.level, user.role, user.memo].join('|')} user={user} isMe={isMe} busy={busy} run={run} />

      {!isMe && user.role !== '운영진' && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="text-sm font-bold text-gray-900">글쓰기 제한</h2>
            {user.suspendedUntil ? (
              <>
                <p className="mt-2 text-sm text-gray-700">
                  {user.suspendedUntil.startsWith('9999') ? '무기한' : `${user.suspendedUntil.slice(0, 16)} 까지`} 제한 중입니다.
                  {user.suspendReason && <span className="block text-gray-500">사유: {user.suspendReason}</span>}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('/unsuspend', 'POST', {}, '제한을 풀었습니다.')}
                  className={`${button} mt-3 border border-gray-300 text-gray-700 hover:border-gray-500`}
                >
                  제한 풀기
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-xs text-gray-400">글·댓글·사진 올리기와 입점 신청을 막습니다. 로그인과 읽기는 됩니다.</p>
                <div className="mt-3 flex gap-2">
                  <select value={days} onChange={(event) => setDays(event.target.value)} aria-label="제한 기간" className={`${box} shrink-0`}>
                    {PERIODS.map(({ value, label }) => (
                      <option key={label} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    maxLength={200}
                    placeholder="사유 (회원에게 보입니다)"
                    aria-label="제한 사유"
                    className={`${box} min-w-0 flex-1`}
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('/suspend', 'POST', { days: days ? Number(days) : null, reason }, '글쓰기를 제한했습니다.')}
                  className={`${button} mt-3 bg-amber-600 text-white`}
                >
                  제한하기
                </button>
              </>
            )}
          </section>

          <section className="rounded-xl border border-red-100 bg-white p-5">
            <h2 className="text-sm font-bold text-gray-900">탈퇴 처리</h2>
            <p className="mt-1 text-xs leading-relaxed text-gray-500">
              이메일·로그인 정보·입점 신청서를 지우고 닉네임을 &lsquo;탈퇴회원&rsquo;으로 바꿉니다. 쓴 글과 댓글은 남습니다.
              {user.shopName && ' 매장 연락처도 내려갑니다.'} <b className="text-red-600">되돌릴 수 없습니다.</b>
            </p>
            <input
              value={confirmName}
              onChange={(event) => setConfirmName(event.target.value)}
              placeholder={`확인: ${user.nickname}`}
              aria-label="확인을 위해 닉네임 입력"
              className={`${field} mt-3`}
            />
            <button
              type="button"
              disabled={busy || confirmName.trim() !== user.nickname}
              onClick={() => void run('/withdraw', 'POST', { nickname: confirmName }, '탈퇴 처리했습니다.')}
              className={`${button} mt-3 bg-red-600 text-white`}
            >
              탈퇴시키기
            </button>
          </section>
        </div>
      )}
    </>
  );
}

type Run = (path: string, method: 'PATCH' | 'POST', body: unknown, done: string) => Promise<void>;

function EditForm({ user, isMe, busy, run }: { user: AdminUser; isMe: boolean; busy: boolean; run: Run }) {
  const [nickname, setNickname] = useState(user.nickname);
  const [level, setLevel] = useState(user.level);
  const [role, setRole] = useState(user.role);
  const [memo, setMemo] = useState(user.memo ?? '');

  const changed = nickname.trim() !== user.nickname || level !== user.level || role !== user.role || memo.trim() !== (user.memo ?? '');

  const save = () => {
    if (role !== user.role && !window.confirm(`'${user.nickname}' 님을 ${role}(으)로 바꿀까요?\n\n${ROLE_WARNING[role]}`)) return;
    void run(
      '',
      'PATCH',
      {
        ...(nickname.trim() !== user.nickname && { nickname }),
        ...(level !== user.level && level !== '운영진' && { level }),
        ...(role !== user.role && { role }),
        ...(memo.trim() !== (user.memo ?? '') && { memo }),
      },
      '저장했습니다.',
    );
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="text-sm font-bold text-gray-900">정보 바꾸기</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-gray-500">
          닉네임
          <input value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={30} className={`${field} mt-1`} />
        </label>
        <label className="text-xs text-gray-500">
          권한
          <select value={role} onChange={(event) => setRole(event.target.value as MemberRole)} disabled={isMe} className={`${field} mt-1`}>
            {ROLES.map((item) => (
              <option key={item} value={item} disabled={item === '판매자' && !user.shopId && user.role !== '판매자'}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-500">
          등급
          <select
            value={role === '운영진' ? '운영진' : level}
            onChange={(event) => setLevel(event.target.value as MemberLevel)}
            disabled={role === '운영진'}
            className={`${field} mt-1`}
          >
            {(role === '운영진' || level === '운영진') && <option value="운영진">운영진</option>}
            {LEVELS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-gray-400">
        {isMe
          ? '내 권한은 여기서 바꿀 수 없습니다.'
          : !user.shopId && user.role !== '판매자'
            ? '판매자는 판매자 신청을 승인하면 매장과 함께 연결됩니다.'
            : null}
      </p>
      <label className="mt-3 block text-xs text-gray-500">
        운영진 메모 (회원에게 안 보입니다)
        <textarea value={memo} onChange={(event) => setMemo(event.target.value)} maxLength={1000} rows={2} className={`${field} mt-1`} />
      </label>
      <button type="button" onClick={save} disabled={busy || !changed} className={`${button} mt-3 bg-gray-900 text-white`}>
        저장
      </button>
    </section>
  );
}
