'use client';

import { useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';
import type { BlogProfile } from '@/lib/types';

interface Source { id: number; region: string; datedOn: string }
interface Card { title: string; source: string; columns: string[]; rows: string[][] }
interface Section { text: string; card: Card }
interface SourceLink { title: string; url: string }
interface Draft {
  title: string;
  intro: string;
  middle: string;
  outro: string;
  card: Card;
  comparison: Card;
  morePrices: Section[];
  details: Section[];
  links: SourceLink[];
  /** 이 원고를 써 줄 발로그의 양식 번호. 0 이면 양식 없이 만든 것 */
  skin: number;
  /** 모델이 써준 문장인가 — false 면 틀 문장이다 */
  written: boolean;
}
interface QueueItem { id: number; profile: string | null; title: string; status: keyof typeof STATUS; createdAt: string;
  /** 그 프로필에서 몇 번째로 작성되나. '작성 대기' 일 때만 있다 */
  turn: number | null }
interface QueuedDraft extends QueueItem { skin: number | null; payload: Draft }
interface QueuePage { items: QueueItem[]; total: number; size: number; page: number }

const BASE = '/admin/blog';
const STATUS = { pending: '승인 대기', queued: '작성 대기', writing: '입력 중', entered: '편집기 입력 완료' };
const field = 'block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';
const button = 'rounded-lg bg-zz-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

/** 문단 한 자리. `key` 는 payload 의 어느 칸인지 — 고친 글을 되돌려 보낼 때 쓴다 */
interface Slot { key: string; text: string; card?: Card }

/**
 * 네이버에 **올라가는 차례** 그대로 늘어놓는다.
 *
 * ⚠️ 작업기(`py/blog_writer/run_login.py` 의 `_write_queued_draft`)와 **같은 순서**여야 한다.
 *    여기만 고치면 화면에서 본 것과 올라가는 글이 달라진다 — 한쪽을 바꾸면 양쪽을 같이 본다.
 */
function layout(draft: Draft): Slot[] {
  const slots: Slot[] = [{ key: 'intro', text: draft.intro, card: draft.card }];
  (draft.morePrices ?? []).forEach((section, index) =>
    slots.push({ key: `more-${index}`, text: section.text, card: section.card }));
  if (draft.comparison) slots.push({ key: 'middle', text: draft.middle ?? '', card: draft.comparison });
  else if (draft.middle) slots.push({ key: 'middle', text: draft.middle });
  (draft.details ?? []).forEach((section, index) =>
    slots.push({ key: `detail-${index}`, text: section.text, card: section.card }));
  slots.push({ key: 'outro', text: draft.outro });
  return slots;
}

/** 고친 문단을 payload 모양으로 되돌린다 (`PATCH /admin/blog/drafts/:id` 가 받는 모양) */
function toEdit(title: string, slots: Slot[], texts: Record<string, string>) {
  const at = (key: string) => texts[key] ?? slots.find((slot) => slot.key === key)?.text ?? '';
  const pick = (prefix: string) => slots.filter((slot) => slot.key.startsWith(prefix)).map((slot) => at(slot.key));
  const middle = slots.some((slot) => slot.key === 'middle') ? at('middle') : undefined;
  const details = pick('detail-');
  return {
    title,
    intro: at('intro'),
    outro: at('outro'),
    ...(middle ? { middle } : {}),
    ...(pick('more-').length ? { morePriceTexts: pick('more-') } : {}),
    ...(details.length === 2 ? { detailTexts: details as [string, string] } : {}),
  };
}

/**
 * 대기열에 든 원고를 올라갈 모양으로 보여 주고, **문단을 고칠 수 있게** 한다.
 *
 * ⚠️ **표는 못 고친다.** 숫자는 시세표를 올릴 때 사람이 확인한 것이고 칸은 코드가
 *    계산한 것이다. 여기서 손대게 하면 확인을 거치지 않은 숫자가 블로그로 나간다.
 * ⚠️ **'승인 대기'·'작성 대기' 인 것만 고친다.** '입력 중' 은 작업기가 이미 자료를 들고 갔고,
 *    '편집기 입력 완료' 는 네이버에 들어가 있어서 여기서 고칠 것이 아니다.
 */
function DraftPreview({ item, onClose, onSaved }: {
  item: QueuedDraft; onClose: () => void; onSaved: () => void;
}) {
  const slots = layout(item.payload);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.payload.title);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canEdit = item.status === 'pending' || item.status === 'queued';
  const textOf = (slot: Slot) => texts[slot.key] ?? slot.text;

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      await apiFetch(`${BASE}/drafts/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(toEdit(title, slots, texts)),
      });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '고치지 못했어요.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border-2 border-zz-200 bg-white p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-gray-600">
            원고 #{item.id} · {item.profile ?? '삭제된 프로필'}
            {item.skin ? ` · 양식 ${item.skin}` : ''} · {STATUS[item.status]}
          </p>
          {editing
            ? <input className={`${field} mt-1 font-bold`} value={title} onChange={(e) => setTitle(e.target.value)} />
            : <h4 className="mt-1 text-lg font-bold">{item.payload.title}</h4>}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-sm">
          {canEdit && !editing && (
            <button type="button" className="text-zz-600 underline" onClick={() => setEditing(true)}>고치기</button>
          )}
          {editing && (
            <>
              <button type="button" className={button} disabled={saving} onClick={() => void save()}>
                {saving ? '저장 중…' : '저장'}
              </button>
              <button type="button" className="text-gray-600 underline" disabled={saving}
                onClick={() => { setEditing(false); setTexts({}); setTitle(item.payload.title); setError(''); }}>되돌리기</button>
            </>
          )}
          <button type="button" className="text-gray-600 underline" onClick={onClose}>닫기</button>
        </div>
      </div>
      <p className="mt-2 text-xs text-gray-600">
        아래 차례 그대로 편집기에 들어갑니다. 표는 작업기가 양식에 맞춰 <strong>그림으로 바꿔</strong> 넣습니다.
        {canEdit ? ' 표의 숫자는 시세표에서 온 것이라 고칠 수 없습니다.' : ` ${STATUS[item.status]} 상태라 고칠 수 없습니다.`}
      </p>
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
      <div className="mt-4 space-y-4">
        {slots.map((slot) => (
          <div key={slot.key} className="space-y-3">
            {editing ? (
              <textarea className={field} rows={4} value={textOf(slot)}
                onChange={(e) => setTexts({ ...texts, [slot.key]: e.target.value })} />
            ) : (
              textOf(slot).split('\n').filter((line) => line.trim()).map((line, index) => (
                <p key={index} className="text-sm leading-relaxed">{line}</p>
              ))
            )}
            {slot.card && <CardPreview card={slot.card} />}
          </div>
        ))}
        {item.payload.links?.length > 0 && (
          <div className="space-y-1 text-sm">
            <p className="font-semibold">출처 및 참고 링크</p>
            {item.payload.links.map((link) => (
              <p key={link.url}>{link.title}<br /><span className="text-gray-600">{link.url}</span></p>
            ))}
          </div>
        )}
      </div>
      <p className="mt-4 border-t border-gray-200 pt-3 text-xs text-gray-600">
        여기까지 적고 <strong>발행은 누르지 않습니다</strong> — 네이버에서 사람이 보고 누릅니다.
      </p>
    </div>
  );
}

function CardPreview({ card }: { card: Card }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 p-3">
      <table className="w-full text-left text-sm">
        <caption className="pb-2 text-left font-semibold">{card.title} · {card.source}</caption>
        <thead><tr>{card.columns.map((column) => <th className="bg-gray-50 p-2" key={column}>{column}</th>)}</tr></thead>
        <tbody>{card.rows.map((row, index) => (
          <tr className="border-b border-gray-100" key={index}>
            {row.map((value, column) => <td className="p-2" key={column}>{value}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function BlogDraftAdmin({ profiles, sources, queue }: {
  profiles: BlogProfile[];
  sources: Source[];
  queue: QueuePage;
}) {
  const [history, setHistory] = useState(queue);
  const [sheetId, setSheetId] = useState('');
  const [profileId, setProfileId] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<QueuedDraft | null>(null);
  const [message, setMessage] = useState('');

  async function request(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : '원고 요청을 처리하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(item: QueueItem) {
    setPreview(await apiFetch<QueuedDraft>(`${BASE}/drafts/${item.id}`));
  }

  async function loadPage(page: number) {
    setHistory(await apiFetch<QueuePage>(`${BASE}/drafts?page=${page}`));
  }

  async function removeDraft(item: QueueItem) {
    await apiFetch(`${BASE}/drafts/${item.id}`, { method: 'DELETE' });
    await loadPage(history.page);
    setMessage('원고를 삭제했어요.');
  }

  async function setApproved(item: QueueItem, approved: boolean) {
    try {
      await apiFetch(`${BASE}/drafts/${item.id}/approval`, { method: 'PATCH', body: JSON.stringify({ approved }) });
      setMessage(approved ? '승인했어요. 승인한 순서대로 작성돼요.' : '승인을 거뒀어요. 다시 승인하기 전에는 작성되지 않아요.');
    } finally {
      // 거절돼도 새로 받는다 — 그 사이 작업기가 집어갔을 수 있다
      await loadPage(history.page);
      if (preview?.id === item.id) await openPreview(item);
    }
  }

  async function enqueue(current: Draft) {
    await apiFetch(`${BASE}/drafts`, {
      method: 'POST',
      body: JSON.stringify({
        profileId: Number(profileId), sheetId: Number(sheetId),
        title: current.title, intro: current.intro, middle: current.middle, outro: current.outro,
        morePriceTexts: current.morePrices.map((item) => item.text),
        detailTexts: current.details.map((item) => item.text),
        links: current.links,
      }),
    });
    setDraft(null);
    setMessage('승인 대기로 저장했어요. 아래 목록에서 승인하면 작업기가 작성해요.');
    await loadPage(1);
  }

  function extraSections(current: Draft, key: 'morePrices' | 'details') {
    return current[key].map((item, index) => (
      <div className="space-y-3" key={item.card.title}>
        <label className="block text-sm">{item.card.title} 설명
          <textarea className={field} required maxLength={2000} rows={4} value={item.text}
            onChange={(e) => {
              const text = e.target.value;
              setDraft({ ...current, [key]: current[key].map((section, i) => i === index ? { ...section, text } : section) });
            }} />
        </label>
        <CardPreview card={item.card} />
      </div>
    ));
  }

  const bodyLength = draft
    ? [draft.intro, draft.middle, draft.outro, ...draft.morePrices.map((item) => item.text), ...draft.details.map((item) => item.text)]
        .reduce((total, paragraph) => total + [...paragraph.trim()].length, 0)
    : 0;
  const lastPage = Math.max(1, Math.ceil(history.total / history.size));

  return (
    <section className="space-y-5 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="text-lg font-bold">휴대폰 성지 원고</h2>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">지역 · 기준일
          <select className={field} value={sheetId} onChange={(e) => { setSheetId(e.target.value); setDraft(null); }}>
            <option value="">시세표 선택</option>
            {sources.map((item) => <option key={item.id} value={item.id}>{item.region} · {item.datedOn} (#{item.id})</option>)}
          </select>
        </label>
        <label className="text-sm">대상 블로그
          <select className={field} value={profileId} onChange={(e) => { setProfileId(e.target.value); setDraft(null); }}>
            <option value="">프로필 선택</option>
            {profiles.filter((p) => p.active && !p.pendingDelete).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <button type="button" className={button} disabled={!sheetId || !profileId || busy} onClick={() => void request(async () => {
          setDraft(await apiFetch<Draft>(`${BASE}/draft-sources/${sheetId}?profileId=${profileId}`));
        })}>초안 만들기</button>
      </fieldset>
      {draft && (
        <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
          {draft.written
            ? `양식 ${draft.skin} 에 맞춰 이 블로그용으로 쓴 문장입니다. 블로그마다 말투와 금액 표기가 다릅니다 — 그대로 올리기 전에 한 번 읽어주세요.`
            : '틀 문장입니다. ANTHROPIC_API_KEY 가 없어 모델을 부르지 못했습니다 — 이대로 여러 블로그에 넣으면 글이 전부 같아집니다.'}
        </p>
      )}
      {draft && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void request(() => enqueue(draft)); }}>
          <fieldset disabled={busy} className="space-y-3">
            <label className="block text-sm">제목
              <input className={field} required maxLength={200} value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <label className="block text-sm">시세표 앞 본문
              <textarea className={field} required maxLength={6000} rows={3} value={draft.intro}
                onChange={(e) => setDraft({ ...draft, intro: e.target.value })} />
            </label>
            <CardPreview card={draft.card} />
            {extraSections(draft, 'morePrices')}
            <label className="block text-sm">가입 조건 해설
              <textarea className={field} required maxLength={6000} rows={4} value={draft.middle}
                onChange={(e) => setDraft({ ...draft, middle: e.target.value })} />
            </label>
            <CardPreview card={draft.comparison} />
            {extraSections(draft, 'details')}
            <label className="block text-sm">마무리
              <textarea className={field} required maxLength={6000} rows={3} value={draft.outro}
                onChange={(e) => setDraft({ ...draft, outro: e.target.value })} />
            </label>
            <p className="text-sm text-gray-600">본문 {bodyLength.toLocaleString()}자 · 이미지 {2 + draft.morePrices.length + draft.details.length}장</p>
            <div className="space-y-3 rounded-lg border border-gray-200 p-3">
              <h3 className="text-sm font-semibold">출처 링크 (선택)</h3>
              {draft.links.length === 0 && <p className="text-sm text-gray-600">출처 링크 없음</p>}
              {draft.links.map((item, index) => (
                <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <label className="text-sm">제목
                    <input className={field} required maxLength={100} value={item.title}
                      onChange={(e) => {
                        const title = e.target.value;
                        setDraft({ ...draft, links: draft.links.map((link, i) => i === index ? { ...link, title } : link) });
                      }} />
                  </label>
                  <label className="text-sm">링크
                    <input type="url" className={field} required maxLength={2048} value={item.url} placeholder="https://"
                      onChange={(e) => {
                        const url = e.target.value;
                        setDraft({ ...draft, links: draft.links.map((link, i) => i === index ? { ...link, url } : link) });
                      }} />
                  </label>
                  <button type="button" className="px-2 py-2 text-sm text-gray-600 underline"
                    onClick={() => setDraft({ ...draft, links: draft.links.filter((_, i) => i !== index) })}>삭제</button>
                </div>
              ))}
              <div className="flex flex-wrap gap-3 text-sm text-zz-600">
                <button type="button" className="underline disabled:opacity-50"
                  disabled={draft.links.length >= 10 || draft.links.some((link) => link.url === 'https://zzikko.co.kr/sise')}
                  onClick={() => setDraft({ ...draft, links: [...draft.links, { title: '찍고 휴대폰 시세', url: 'https://zzikko.co.kr/sise' }] })}>찍고 링크 추가</button>
                <button type="button" className="underline disabled:opacity-50" disabled={draft.links.length >= 10}
                  onClick={() => setDraft({ ...draft, links: [...draft.links, { title: '', url: '' }] })}>직접 추가</button>
              </div>
            </div>
            <button className={button} disabled={busy || !profileId}>저장 · 승인 대기</button>
          </fieldset>
        </form>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
      <div>
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">원고 현황 <span className="text-sm font-normal text-gray-600">{history.total.toLocaleString()}건</span></h3>
          <button type="button" className="text-sm text-zz-600 underline" disabled={busy}
            onClick={() => void request(() => loadPage(history.page))}>새로고침</button>
        </div>
        <p className="mt-1 text-sm text-gray-600">
          <strong>작성 대기</strong>로 바꾼(승인한) 원고만, 프로필마다 먼저 승인한 것부터 한 번에 1개씩 작성해요.
        </p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="bg-gray-50 text-gray-700">
              <tr>
                {['제목', '프로필', '상태', '작성일', '보기', '삭제'].map((heading) => (
                  <th key={heading} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {history.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2 font-medium">{item.title}</td>
                  <td className="whitespace-nowrap px-3 py-2">{item.profile ?? '삭제된 프로필'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {item.status === 'pending' || item.status === 'queued' ? (
                      <div className="flex items-center gap-2">
                        <select className="rounded-md border border-gray-300 px-2 py-1" disabled={busy}
                          aria-label={`${item.title} 상태`} value={item.status}
                          onChange={(e) => {
                            const approved = e.target.value === 'queued';
                            void request(() => setApproved(item, approved));
                          }}>
                          <option value="pending">{STATUS.pending}</option>
                          <option value="queued">{STATUS.queued}</option>
                        </select>
                        {item.turn !== null && <span className="text-xs text-gray-600">{item.turn}번째</span>}
                      </div>
                    ) : STATUS[item.status]}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{item.createdAt.slice(0, 10)}</td>
                  <td className="px-3 py-2">
                    <button type="button" disabled={busy}
                      className="whitespace-nowrap rounded-md border border-gray-300 px-2 py-1 hover:bg-gray-50 disabled:opacity-40"
                      aria-label={`${item.title} 미리보기`}
                      onClick={() => void request(() => openPreview(item))}>보기</button>
                  </td>
                  <td className="px-3 py-2">
                    <button type="button" disabled={busy || item.status === 'writing'}
                      className="whitespace-nowrap rounded-md border border-red-200 px-2 py-1 text-red-700 hover:bg-red-50 disabled:opacity-40"
                      aria-label={`${item.title} 삭제`}
                      title={item.status === 'writing' ? '입력 중인 원고는 삭제할 수 없어요.' : undefined}
                      onClick={() => {
                        if (confirm(`“${item.title}” 원고를 삭제할까요?`)) void request(() => removeDraft(item));
                      }}>삭제</button>
                  </td>
                </tr>
              ))}
              {history.items.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-600">등록된 원고가 없어요.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {preview && (
          <DraftPreview
            item={preview}
            onClose={() => setPreview(null)}
            onSaved={() => void request(async () => {
              // 제목이 바뀌었을 수 있어 목록도 같이 새로 받는다
              setPreview(await apiFetch<QueuedDraft>(`${BASE}/drafts/${preview.id}`));
              await loadPage(history.page);
              setMessage('원고를 고쳤어요.');
            })}
          />
        )}
        {lastPage > 1 && (
          <nav aria-label="원고 페이지" className="mt-3 flex items-center justify-center gap-3 text-sm">
            <button type="button" className="rounded-md border px-3 py-1.5 disabled:opacity-40"
              disabled={busy || history.page <= 1} onClick={() => void request(() => loadPage(history.page - 1))}>이전</button>
            <span aria-live="polite" className="tabular-nums">{history.page} / {lastPage} 페이지</span>
            <button type="button" className="rounded-md border px-3 py-1.5 disabled:opacity-40"
              disabled={busy || history.page >= lastPage} onClick={() => void request(() => loadPage(history.page + 1))}>다음</button>
          </nav>
        )}
      </div>
    </section>
  );
}
