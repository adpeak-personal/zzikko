'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import type { BlogProfile } from '@/lib/types';

/**
 * 원고 종류. 백엔드 `lib/blog/kinds.ts` 가 목록을 내려주므로 **여기에 이름을 박지 않는다** —
 * 종류를 더할 때 화면을 같이 고쳐야 하는 자리를 만들지 않기 위해서다.
 */
interface Kind { key: string; name: string; sourceLabel: string }
/** 그 종류로 고를 수 있는 자료 한 줄 (시세표 · 기종 · 유심 주제). 종류마다 뜻이 다르다 */
interface Source { id: number; label: string }
interface Card { title: string; source: string; columns: string[]; rows: string[][] }
interface Section { text: string; card: Card }
/** `title` 이 비면 주소를 그대로 적고, 있으면 그 글자에 링크를 건다 */
interface SourceLink { title: string; url: string }
/** 새 원고에 기본으로 들어가는 맨 아래 링크. 화면에서 고치거나 지울 수 있다 */
const DEFAULT_LINK: SourceLink = {
  title: '더 자세한 내용은 찍고 사이트에서 만날 수 있습니다',
  url: 'https://zzikko.co.kr',
};
/** 링크 칸을 잘못 채웠을 때 — 사람에게 그대로 보여 줄 말이 들어 있다 */
class LinkError extends Error {}
interface Draft {
  title: string;
  intro: string;
  middle: string;
  outro: string;
  card: Card;
  /** 없는 종류·자료도 있다. 빈 표를 그리면 안 되므로 `null` 로 온다 */
  comparison: Card | null;
  morePrices: Section[];
  details: Section[];
  links: SourceLink[];
  /** 이 원고를 써 줄 발로그의 양식 번호. 0 이면 양식 없이 만든 것 */
  skin: number;
  /** 모델이 써준 문장인가 — false 면 틀 문장이다 */
  written: boolean;
}
interface QueueItem { id: number; kind: string; profile: string | null; title: string; status: keyof typeof STATUS; createdAt: string;
  /** 그 프로필에서 몇 번째로 작성되나. '작성 대기' 일 때만 있다 */
  turn: number | null }
interface QueuedDraft extends QueueItem { skin: number | null; payload: Draft }
interface QueuePage { items: QueueItem[]; total: number; size: number; page: number }

const BASE = '/admin/blog';
/** 이날부터 올라간 글에 제목 이미지가 들어 있다 */
const COVER_FROM = '2026-12-25';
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
function toEdit(title: string, slots: Slot[], texts: Record<string, string>, links: SourceLink[]) {
  const at = (key: string) => texts[key] ?? slots.find((slot) => slot.key === key)?.text ?? '';
  const pick = (prefix: string) => slots.filter((slot) => slot.key.startsWith(prefix)).map((slot) => at(slot.key));
  const middle = slots.some((slot) => slot.key === 'middle') ? at('middle') : undefined;
  const details = pick('detail-');
  return {
    title,
    intro: at('intro'),
    outro: at('outro'),
    links,
    ...(middle ? { middle } : {}),
    ...(pick('more-').length ? { morePriceTexts: pick('more-') } : {}),
    // 종류마다 칸 수가 다를 수 있다 — 길이를 박지 않고 있는 만큼 보낸다
    ...(details.length ? { detailTexts: details } : {}),
  };
}

/**
 * 대기열에 든 원고를 **모달로** 올라갈 모양 그대로 보여 주고, **문단과 출처 링크를 고칠 수 있게** 한다.
 *
 * ⚠️ **표는 못 고친다.** 숫자는 시세표를 올릴 때 사람이 확인한 것이고 칸은 코드가
 *    계산한 것이다. 여기서 손대게 하면 확인을 거치지 않은 숫자가 블로그로 나간다.
 * ⚠️ **'승인 대기'·'작성 대기' 인 것만 고친다.** '입력 중' 은 작업기가 이미 자료를 들고 갔고,
 *    '편집기 입력 완료' 는 네이버에 들어가 있어서 여기서 고칠 것이 아니다.
 */
function DraftPreview({ item, notice, onClose, onSaved }: {
  item: QueuedDraft; notice: string; onClose: () => void; onSaved: () => void;
}) {
  const slots = layout(item.payload);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.payload.title);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<SourceLink[]>(item.payload.links ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canEdit = item.status === 'pending' || item.status === 'queued';
  // 제목 이미지가 생기기 전에 올라간 글에는 없다
  const hasCover = item.status !== 'entered' || item.createdAt >= COVER_FROM;
  const textOf = (slot: Slot) => texts[slot.key] ?? slot.text;
  const bodyLength = slots.reduce((total, slot) => total + [...textOf(slot).trim()].length, 0);

  const changed = editing && (title !== item.payload.title
    || slots.some((slot) => textOf(slot) !== slot.text)
    || JSON.stringify(links) !== JSON.stringify(item.payload.links ?? []));

  // 바깥을 잘못 누르거나 Esc 를 눌러 고치던 글을 날리지 않게 한 번 묻는다
  const close = () => {
    if (saving || (changed && !confirm('고친 내용을 저장하지 않고 닫을까요?'))) return;
    onClose();
  };

  // 열려 있는 동안 뒤 화면이 스크롤되지 않게 한다
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      await apiFetch(`${BASE}/drafts/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(toEdit(title, slots, texts, cleanLinks(links))),
      });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof LinkError ? err.message : '고치지 못했어요.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="원고 보기">
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-black/40" onClick={close} aria-label="닫기" />

      <div ref={box} tabIndex={-1} className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl outline-none">
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
          <div className="min-w-0 flex-1">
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
                  onClick={() => { setEditing(false); setTexts({}); setLinks(item.payload.links ?? []); setTitle(item.payload.title); setError(''); }}>되돌리기</button>
              </>
            )}
            <button type="button" className="rounded-full p-2 text-gray-600 hover:bg-gray-100" onClick={close} aria-label="닫기">
              <X size={20} />
            </button>
          </div>
        </div>
        {/* 고치다 난 오류는 아래로 내려가 있어도 보여야 해서 스크롤 밖에 둔다 */}
        {error && <p role="alert" className="mx-5 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {notice && <p role="status" className="mb-3 rounded-lg bg-zz-50 px-3 py-2 text-sm">{notice}</p>}
          <p className="text-xs text-gray-600">
            아래 차례 그대로 편집기에 들어갑니다.{hasCover && ' 맨 위 그림은 제목으로 저절로 만들어지고, 제목을 고치면 같이 바뀝니다.'} 표는 작업기가 양식에 맞춰 <strong>그림으로 바꿔</strong> 넣습니다.
            {canEdit ? ' 표의 숫자는 자료에서 온 것이라 고칠 수 없습니다.' : ` ${STATUS[item.status]} 상태라 고칠 수 없습니다.`}
          </p>
          <div className="mt-4 space-y-4">
            {hasCover && (
              // 제목을 고치면 그림도 바뀌므로 주소에 제목을 붙여 새로 받게 한다
              // eslint-disable-next-line @next/next/no-img-element
              <img className="w-full max-w-md rounded-lg border border-gray-200" alt="글 맨 앞에 들어가는 제목 이미지"
                src={`${BASE}/drafts/${item.id}/cover.png?t=${encodeURIComponent(item.payload.title)}`} />
            )}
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
            {editing && <LinkEditor links={links} onChange={setLinks} />}
            {!editing && item.payload.links?.length > 0 && (
              <div className="space-y-1 text-sm">
                <p>출처 및 참고 링크</p>
                {item.payload.links.map((link, index) => (
                  <p key={index} className="break-all">
                    <a href={link.url} target="_blank" rel="noreferrer" className="text-blue-700 underline">{link.title || link.url}</a>
                    {link.title && <span className="ml-2 text-xs text-gray-600">{link.url}</span>}
                  </p>
                ))}
              </div>
            )}
            {!editing && canEdit && !item.payload.links?.length && (
              <button type="button" className="text-sm text-zz-600 underline" onClick={() => { setLinks([DEFAULT_LINK]); setEditing(true); }}>링크 넣기</button>
            )}
          </div>
          <p className="mt-4 border-t border-gray-200 pt-3 text-xs text-gray-600">
            본문 {bodyLength.toLocaleString()}자 · 이미지 {slots.filter((slot) => slot.card).length + (hasCover ? 1 : 0)}장. <strong>작성 대기</strong>로 바꾸면 작업기가 적고 발행까지 누릅니다.
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * 저장하기 전에 다듬는다 — 빈 줄은 버리고, 주소 앞에 `https://` 가 없으면 붙인다.
 * 글자만 있고 주소가 없으면 멈춘다. 조용히 버리면 링크가 들어간 줄 안다.
 */
function cleanLinks(links: SourceLink[]): SourceLink[] {
  return links
    .map((link) => ({ title: link.title.trim(), url: link.url.trim() }))
    .filter((link) => link.title || link.url)
    .map((link) => {
      if (!link.url) throw new LinkError(`“${link.title}” 에 걸 링크 주소를 넣어주세요.`);
      return { ...link, url: /^[a-z][a-z\d+.-]*:/i.test(link.url) ? link.url : `https://${link.url}` };
    });
}

/** 본문 맨 아래에 붙는 링크. 텍스트를 비우면 주소가 그대로, 채우면 그 글자에 링크가 걸린다 */
function LinkEditor({ links, onChange }: { links: SourceLink[]; onChange: (links: SourceLink[]) => void }) {
  // 입력칸이 늘 하나는 보여야 한다 — 버튼 뒤에 숨기면 링크를 넣을 수 있는지 모른다
  const rows = links.length ? links : [{ title: '', url: '' }];
  const set = (index: number, patch: Partial<SourceLink>) =>
    onChange(rows.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 p-3">
      <div>
        <h3 className="text-sm font-semibold">블로그에 넣을 링크 (선택)</h3>
        <p className="mt-1 text-xs text-gray-600">
          링크만 넣으면 주소가 그대로 써지고, 텍스트도 넣으면 그 글자에 링크가 걸려요. 글 맨 아래에 들어가요.
        </p>
      </div>
      {rows.map((item, index) => (
        <div key={index} className="grid items-end gap-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto]">
          <label className="text-sm">링크
            <input type="url" className={field} maxLength={2048} value={item.url} placeholder="https://"
              onChange={(e) => set(index, { url: e.target.value })} />
          </label>
          <label className="text-sm">텍스트 (선택)
            <input className={field} maxLength={100} value={item.title} placeholder="비우면 주소가 그대로 써져요"
              onChange={(e) => set(index, { title: e.target.value })} />
          </label>
          <button type="button" className="px-2 py-2 text-sm text-gray-600 underline"
            aria-label={`링크 ${index + 1} 지우기`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}>지우기</button>
        </div>
      ))}
      <button type="button" className="text-sm text-zz-600 underline disabled:opacity-50" disabled={rows.length >= 10}
        onClick={() => onChange([...rows, { title: '', url: '' }])}>링크 추가</button>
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

export function BlogDraftAdmin({ profiles, kinds, sources, queue }: {
  profiles: BlogProfile[];
  /** 백엔드가 내려주는 원고 종류 목록. 첫 번째가 기본값이다 */
  kinds: Kind[];
  /** 기본 종류(목록의 첫 번째)의 자료. 종류를 바꾸면 다시 받아온다 */
  sources: Source[];
  queue: QueuePage;
}) {
  const [history, setHistory] = useState(queue);
  const [kind, setKind] = useState(kinds[0]?.key ?? 'sise');
  const [sourceList, setSourceList] = useState(sources);
  const [sourceId, setSourceId] = useState('');
  const [profileId, setProfileId] = useState('');
  const [links, setLinks] = useState<SourceLink[]>([DEFAULT_LINK]);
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
      setMessage(error instanceof ApiError || error instanceof LinkError ? error.message : '원고 요청을 처리하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(item: QueueItem) {
    setPreview(await apiFetch<QueuedDraft>(`${BASE}/drafts/${item.id}`));
  }

  /**
   * 종류를 바꾸면 **고를 자료가 통째로 달라진다** (시세표 → 기종 → 유심 주제).
   * 골라 둔 자료와 만들어 둔 초안은 다른 종류의 것이라 같이 비운다.
   */
  async function changeKind(next: string) {
    setKind(next);
    setSourceId('');
    setDraft(null);
    setSourceList([]);
    const { items } = await apiFetch<{ items: Source[] }>(`${BASE}/draft-sources?kind=${next}`);
    setSourceList(items);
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

  /**
   * 초안을 만들어 **바로 '승인 대기' 로 저장하고** 모달로 보여 준다. 고치는 건 거기서 한다.
   *
   * ⚠️ 초안은 만들 때마다 돈이 든다. 저장만 실패했으면 만든 글을 들고 있다가(`draft`)
   *    다시 누를 때 저장부터 한다.
   */
  async function createDraft() {
    // 링크를 잘못 적었으면 초안(유료)을 만들기 전에 멈춘다
    const sourceLinks = cleanLinks(links);
    const current = draft
      ?? await apiFetch<Draft>(`${BASE}/draft-sources/${sourceId}?kind=${kind}&profileId=${profileId}`);
    setDraft(current);
    const { id } = await apiFetch<{ id: number }>(`${BASE}/drafts`, {
      method: 'POST',
      body: JSON.stringify({
        profileId: Number(profileId), kind, sourceId: Number(sourceId),
        title: current.title, intro: current.intro, middle: current.middle || undefined, outro: current.outro,
        morePriceTexts: current.morePrices.map((item) => item.text),
        detailTexts: current.details.map((item) => item.text),
        links: sourceLinks,
      }),
    });
    setDraft(null);
    // 기본 링크만 남긴다 — 따로 넣은 링크가 남아 있으면 다음 블로그 원고에 모르고 들어간다
    setLinks([DEFAULT_LINK]);
    setMessage(current.written
      ? '승인 대기로 저장했어요. 읽어보고 상태를 작성 대기로 바꾸면 작업기가 작성해요.'
      : '승인 대기로 저장했어요. AI 를 부르지 못해 틀 문장으로 만들었으니, 고치지 않고 여러 블로그에 올리지 마세요.');
    await loadPage(1);
    setPreview(await apiFetch<QueuedDraft>(`${BASE}/drafts/${id}`));
  }

  const lastPage = Math.max(1, Math.ceil(history.total / history.size));
  const current = kinds.find((item) => item.key === kind);
  /** 목록에 종류를 적는다. 모르는 키(옛 원고)는 그냥 키를 보여 준다 */
  const kindName = (key: string) => kinds.find((item) => item.key === key)?.name ?? key;

  return (
    <section className="space-y-5 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="text-lg font-bold">블로그 원고</h2>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">글 종류
          <select className={field} value={kind} onChange={(e) => void request(() => changeKind(e.target.value))}>
            {kinds.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
          </select>
        </label>
        <label className="text-sm">{current?.sourceLabel ?? '자료'}
          <select className={field} value={sourceId} onChange={(e) => { setSourceId(e.target.value); setDraft(null); }}>
            <option value="">{sourceList.length ? '선택' : '고를 자료가 없어요'}</option>
            {sourceList.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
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
        <div className="sm:col-span-2"><LinkEditor links={links} onChange={setLinks} /></div>
        <button type="button" className={button} disabled={!sourceId || !profileId || busy} onClick={() => void request(createDraft)}>
          {busy ? '처리 중…' : draft ? '만든 초안 다시 저장' : '초안 만들기'}
        </button>
      </fieldset>
      {message && !preview && <p role="status" className="text-sm">{message}</p>}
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
                {['제목', '종류', '프로필', '상태', '작성일', '보기', '삭제'].map((heading) => (
                  <th key={heading} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {history.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2 font-medium">{item.title}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-gray-600">{kindName(item.kind)}</td>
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
                <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-600">등록된 원고가 없어요.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {preview && (
          // ⚠️ key 를 빼면 고치던 글이 다음에 여는 원고로 딸려 간다
          <DraftPreview
            key={preview.id}
            item={preview}
            notice={message}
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
