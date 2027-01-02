'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, Eye, EyeOff, ListPlus, Pencil, Plus, Search, Tags, Trash2, X } from 'lucide-react';
import { ApiError, apiFetch, query } from '@/lib/api';
import { Pagination } from '@/components/board/Pagination';
import { cn, formatNumber } from '@/lib/utils';
import type { BlogProfile, NworkAccount, NworkRole, NworkSummary, Paged } from '@/lib/types';

/** 화면 필터 — URL 쿼리와 같은 모양 ('' 이면 전체) */
export interface NworkFilters {
  q: string;
  /** 검색어에 걸리는 것을 빼고 볼 때 '1' */
  exclude: string;
  role: string;
  /** 용도가 비어 있는 것만 ('1' 이면 켠 것) */
  noRole: string;
  usable: '' | '1' | '0';
  working: '' | '1' | '0';
}

const BASE = '/admin/nwork';

/** 아직 정하지 않은 용도. 늘 있는 값이라 '용도 관리' 목록에는 나오지 않는다 */
const NO_ROLE = '미사용';

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

const inputClass = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-zz-400';

const hrefFor = (filters: NworkFilters, page = 1) => BASE + query({ ...filters, page: page > 1 ? page : undefined });

/** 'YYYY-MM-DD HH:MM:SS' → 'YY.MM.DD HH:MM' */
const shortDate = (value: string | null) => (value ? `${value.slice(2, 4)}.${value.slice(5, 7)}.${value.slice(8, 10)} ${value.slice(11, 16)}` : '-');

const roleTone = (role: string) =>
  role === '블로그'
    ? 'bg-zz-50 text-zz-700'
    : role === '블로그준비'
      ? 'bg-amber-50 text-amber-800'
      : role === '밴드'
        ? 'bg-sky-50 text-sky-700'
        : 'bg-gray-100 text-gray-500';

function RoleBadge({ role }: { role: string }) {
  return <span className={cn('whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium', roleTone(role))}>{role}</span>;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
      className="rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-gray-600"
    >
      {done ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
    </button>
  );
}

/** 비밀번호는 목록에 안 실려 온다 — 누를 때만 받아서 보여준다 */
function PasswordCell({ id }: { id: number }) {
  const [password, setPassword] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggle = async () => {
    if (password !== null) return setPassword(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ password: string }>(`${BASE}/${id}/password`);
      setPassword(res.password);
    } finally {
      setLoading(false);
    }
  };

  return (
    <span className="flex items-center gap-0.5">
      <span className="font-mono text-xs text-gray-700">{password ?? '••••••'}</span>
      <button
        type="button"
        onClick={toggle}
        disabled={loading}
        aria-label={password === null ? '비밀번호 보기' : '비밀번호 숨기기'}
        className="rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-gray-600"
      >
        {password === null ? <Eye size={13} /> : <EyeOff size={13} />}
      </button>
      {password !== null && <CopyButton text={password} label="비밀번호 복사" />}
    </span>
  );
}

function RoleSelect({
  value,
  onChange,
  roles,
  placeholder,
}: {
  value: string;
  onChange: (role: string) => void;
  roles: string[];
  /** 아무것도 안 고른 상태를 둘 때의 문구 */
  placeholder?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="용도" className={inputClass}>
      {placeholder && <option value="">{placeholder}</option>}
      {roles.map((role) => (
        <option key={role} value={role}>
          {role}
        </option>
      ))}
    </select>
  );
}

/* ── 한 계정 추가 · 수정 ─────────────────────────── */

type Draft = Pick<NworkAccount, 'id' | 'loginId' | 'memo1' | 'memo2' | 'memo3' | 'usable' | 'role' | 'working'> & {
  password: string;
  /** 붙일 블로그 작업 프로필 이름. 빈 값이면 어디에도 안 붙는다 */
  profile: string;
};

const emptyDraft = (): Draft => ({
  id: 0,
  loginId: '',
  password: '',
  memo1: '',
  memo2: '',
  memo3: '',
  usable: true,
  role: NO_ROLE,
  working: false,
  profile: '',
});

function AccountForm({
  draft,
  roles,
  profiles,
  onDone,
}: {
  draft: Draft;
  roles: string[];
  profiles: BlogProfile[];
  onDone: () => void;
}) {
  const [form, setForm] = useState(draft);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isNew = !form.id;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.loginId.trim()) return setError('아이디를 입력해 주세요.');
    if (isNew && !form.password) return setError('비밀번호를 입력해 주세요.');

    setSaving(true);
    setError(null);
    // 수정할 때 비밀번호 칸이 비어 있으면 보내지 않는다 — 기존 비밀번호 유지
    const { id, password, ...rest } = form;
    const body = { ...rest, loginId: rest.loginId.trim(), role: rest.role.trim() || NO_ROLE, ...(password ? { password } : {}) };
    try {
      await apiFetch(isNew ? BASE : `${BASE}/${id}`, { method: isNew ? 'POST' : 'PATCH', body: JSON.stringify(body) });
      onDone();
    } catch (err) {
      setError(message(err, '저장하지 못했습니다.'));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3 border-t border-gray-100 bg-gray-50/70 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-medium text-gray-600">
          아이디
          <input value={form.loginId} onChange={(e) => set('loginId', e.target.value)} maxLength={100} className={cn(inputClass, 'mt-1')} />
        </label>
        <label className="block text-xs font-medium text-gray-600">
          비밀번호 {!isNew && <span className="font-normal text-gray-400">(바꿀 때만 입력)</span>}
          <input
            value={form.password}
            onChange={(e) => set('password', e.target.value)}
            maxLength={100}
            autoComplete="off"
            className={cn(inputClass, 'mt-1 font-mono')}
          />
        </label>
        <label className="block text-xs font-medium text-gray-600">
          용도
          <div className="mt-1">
            <RoleSelect value={form.role} onChange={(role) => set('role', role)} roles={roles} />
          </div>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {(['memo1', 'memo2', 'memo3'] as const).map((key, i) => (
          <label key={key} className="block text-xs font-medium text-gray-600">
            메모{i + 1}
            <span className="font-normal text-gray-400">{i === 0 ? ' — 이름 · 생년 등' : i === 1 ? ' — 최근 작업 기록' : ''}</span>
            <input value={form[key]} onChange={(e) => set(key, e.target.value)} maxLength={255} className={cn(inputClass, 'mt-1')} />
          </label>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-medium text-gray-600">
          블로그 프로필
          <span className="font-normal text-gray-400"> — 이 계정이 쓸 크롬 프로필</span>
          <select value={form.profile} onChange={(e) => set('profile', e.target.value)} className={cn(inputClass, 'mt-1')}>
            <option value="">(안 씀)</option>
            {/* 비어 있는 프로필과, 지금 이 계정이 쓰고 있는 것만 고를 수 있다.
                남이 쓰는 프로필을 고르면 저장이 막히므로 애초에 안 보여준다 */}
            {profiles
              .filter((item) => item.accounts.length === 0 || item.accounts.some((a) => a.id === form.id))
              .map((item) => (
                <option key={item.id} value={item.name}>
                  {item.name}
                  {item.expectedIp ? ` · ${item.expectedIp}` : ' · IP 미정'}
                  {item.vpnLocation ? ` · ${item.vpnLocation}` : ''}
                </option>
              ))}
            {/* 이미 적혀 있는데 목록에 없으면(지워진 프로필 등) 값이 조용히 사라지지 않게 남겨 둔다 */}
            {form.profile && !profiles.some((item) => item.name === form.profile) && (
              <option value={form.profile}>{form.profile} (목록에 없음)</option>
            )}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.usable} onChange={(e) => set('usable', e.target.checked)} className="accent-zz-600" />
          사용 가능 (로그인이 막힌 계정은 끈다)
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.working} onChange={(e) => set('working', e.target.checked)} className="accent-zz-600" />
          작업 중 (프로그램이 쓰는 중)
        </label>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}

      <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
        <button type="button" onClick={onDone} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600">
          취소
        </button>
        <button type="submit" disabled={saving} className="rounded-lg bg-zz-600 px-5 py-2 text-sm font-semibold text-white hover:bg-zz-700 disabled:opacity-60">
          {saving ? '저장 중…' : '저장'}
        </button>
      </div>
    </form>
  );
}

/* ── 여러 줄 붙여넣기로 추가 ─────────────────────── */

function ImportForm({ roles, onDone }: { roles: string[]; onDone: () => void }) {
  const [text, setText] = useState('');
  const [role, setRole] = useState(NO_ROLE);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lines = text.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith('#')).length;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ added: number; skipped: string[] }>(`${BASE}/import`, {
        method: 'POST',
        body: JSON.stringify({ text, role: role.trim() || NO_ROLE }),
      });
      setResult(
        `${res.added}개 추가` +
          (res.skipped.length ? ` · 이미 있는 아이디 ${res.skipped.length}개는 건너뜀 (${res.skipped.slice(0, 5).join(', ')}${res.skipped.length > 5 ? ' …' : ''})` : ''),
      );
      setText('');
      onDone();
    } catch (err) {
      setError(message(err, '추가하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3 border-t border-gray-100 bg-gray-50/70 px-5 py-4">
      <label className="block text-xs font-medium text-gray-600">
        한 줄에 하나씩 <code className="rounded bg-white px-1">아이디|비밀번호|메모</code> (메모는 없어도 됩니다. 이미 있는 아이디는 건너뜁니다)
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder={'naverid1|password1|홍길동 / 900101\nnaverid2|password2'}
          className={cn(inputClass, 'mt-1 resize-y font-mono text-xs')}
        />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-48 text-xs font-medium text-gray-600">
          새 계정의 용도
          <div className="mt-1">
            <RoleSelect value={role} onChange={setRole} roles={roles} />
          </div>
        </label>
        <span className="pb-2 text-xs text-gray-400">{lines}줄</span>
        <button
          type="submit"
          disabled={saving || !lines}
          className="ml-auto rounded-lg bg-zz-600 px-5 py-2 text-sm font-semibold text-white hover:bg-zz-700 disabled:opacity-60"
        >
          {saving ? '추가 중…' : `${lines}개 추가`}
        </button>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
      {result && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{result}</p>}
    </form>
  );
}

/* ── 선택한 계정 한꺼번에 바꾸기 ─────────────────── */

function BulkBar({ ids, roles, onDone, onClear }: { ids: number[]; roles: string[]; onDone: () => void; onClear: () => void }) {
  const [role, setRole] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const apply = async (patch: { role?: string; usable?: boolean; working?: boolean }) => {
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`${BASE}/bulk`, { method: 'POST', body: JSON.stringify({ ids, ...patch }) });
      setRole('');
      onDone();
    } catch (err) {
      setError(message(err, '바꾸지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const chip = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50';

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-zz-100 bg-zz-50/60 px-5 py-2.5">
      <span className="text-sm font-semibold text-zz-700">{ids.length}개 선택</span>
      <div className="flex items-center gap-1">
        <div className="w-32">
          <RoleSelect value={role} onChange={setRole} roles={roles} placeholder="용도 고르기" />
        </div>
        <button type="button" disabled={saving || !role.trim()} onClick={() => apply({ role: role.trim() })} className={chip}>
          용도 바꾸기
        </button>
      </div>
      <button type="button" disabled={saving} onClick={() => apply({ usable: true })} className={chip}>
        사용 가능
      </button>
      <button type="button" disabled={saving} onClick={() => apply({ usable: false })} className={chip}>
        사용 불가
      </button>
      <button type="button" disabled={saving} onClick={() => apply({ working: false })} className={chip}>
        작업 중 해제
      </button>
      <button type="button" onClick={onClear} className="ml-auto text-xs text-gray-500 hover:underline">
        선택 해제
      </button>
      {error && <p className="w-full text-xs text-red-600">{error}</p>}
    </div>
  );
}

/* ── 용도 종류 관리 ───────────────────────────────── */

function RoleManager({
  roles,
  onChanged,
}: {
  roles: NworkRole[];
  /** 이름을 바꿨으면 (옛 이름, 새 이름), 지웠으면 (옛 이름) */
  onChanged: (from?: string, to?: string) => void;
}) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ from: string; to: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const run = async (request: () => Promise<unknown>, done: () => void) => {
    setSaving(true);
    setError(null);
    try {
      await request();
      done();
    } catch (err) {
      setError(message(err, '바꾸지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next) return;
    void run(
      () => apiFetch(`${BASE}/roles`, { method: 'POST', body: JSON.stringify({ name: next }) }),
      () => {
        setName('');
        onChanged();
      },
    );
  };

  const rename = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const { from } = editing;
    const to = editing.to.trim();
    if (!to || to === from) return setEditing(null);
    void run(
      () => apiFetch(`${BASE}/roles`, { method: 'PATCH', body: JSON.stringify({ from, to }) }),
      () => {
        setEditing(null);
        onChanged(from, to);
      },
    );
  };

  const remove = (item: NworkRole) => {
    const note = item.count ? `\n이 용도인 계정 ${item.count}개는 지워지지 않고 '미사용'으로 바뀝니다.` : '';
    if (!window.confirm(`'${item.name}' 용도를 지울까요?${note}`)) return;
    void run(
      () => apiFetch(`${BASE}/roles${query({ name: item.name })}`, { method: 'DELETE' }),
      () => onChanged(item.name),
    );
  };

  const small = 'rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50';

  return (
    <div className="space-y-3 border-b border-gray-200 bg-gray-50/70 px-5 py-4">
      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
        {roles.map((item) => (
          <li key={item.name} className="px-3 py-2">
            {editing?.from === item.name ? (
              <form onSubmit={rename} className="flex items-center gap-2">
                <input
                  value={editing.to}
                  onChange={(e) => setEditing({ from: item.name, to: e.target.value })}
                  maxLength={20}
                  autoFocus
                  aria-label={`${item.name} 새 이름`}
                  className={cn(inputClass, 'min-w-0 flex-1')}
                />
                <button type="submit" disabled={saving} className={cn(small, 'shrink-0 font-semibold text-zz-700')}>
                  저장
                </button>
                <button type="button" onClick={() => setEditing(null)} className={cn(small, 'shrink-0')}>
                  취소
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <RoleBadge role={item.name} />
                <span className="flex-1 text-xs text-gray-500">{formatNumber(item.count)}개</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setError(null);
                    setEditing({ from: item.name, to: item.name });
                  }}
                  aria-label={`${item.name} 이름 바꾸기`}
                  className={small}
                >
                  이름 바꾸기
                </button>
                <button type="button" disabled={saving} onClick={() => remove(item)} aria-label={`${item.name} 지우기`} className={cn(small, 'text-red-600')}>
                  지우기
                </button>
              </div>
            )}
          </li>
        ))}
        {roles.length === 0 && <li className="px-3 py-3 text-xs text-gray-400">아직 만든 용도가 없습니다.</li>}
      </ul>

      <form onSubmit={add} className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          placeholder="새 용도 이름"
          aria-label="새 용도 이름"
          className={cn(inputClass, 'min-w-0 flex-1 sm:max-w-xs')}
        />
        <button
          type="submit"
          disabled={saving || !name.trim()}
          className="shrink-0 rounded-lg bg-zz-600 px-4 py-2 text-sm font-semibold text-white hover:bg-zz-700 disabled:opacity-60"
        >
          추가
        </button>
      </form>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
          {error}
        </p>
      )}
      <p className="text-xs text-gray-500">이름을 바꾸면 그 용도인 계정도 함께 바뀝니다. 아직 안 정한 계정은 늘 &lsquo;미사용&rsquo;입니다.</p>
    </div>
  );
}

/* ── 목록 ─────────────────────────────────────────── */

export function NworkAdmin({
  data,
  filters,
  profiles,
}: {
  data: Paged<NworkAccount> & { summary: NworkSummary; roles: NworkRole[] };
  filters: NworkFilters;
  profiles: BlogProfile[];
}) {
  const router = useRouter();
  const { items, total, page, size, summary } = data;
  const [search, setSearch] = useState(filters.q);
  const [panel, setPanel] = useState<'new' | 'import' | 'roles' | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  const roles = [NO_ROLE, ...data.roles.map((item) => item.name)];

  const go = (next: Partial<NworkFilters>) => {
    setSelected([]);
    router.push(hrefFor({ ...filters, ...next }));
  };

  const refresh = () => {
    setPanel(null);
    setEditingId(null);
    setSelected([]);
    router.refresh();
  };

  const remove = async (account: NworkAccount) => {
    if (!window.confirm(`'${account.loginId}' 계정을 지울까요? 되돌릴 수 없습니다.`)) return;
    setError(null);
    try {
      await apiFetch(`${BASE}/${account.id}`, { method: 'DELETE' });
      router.refresh();
    } catch (err) {
      setError(message(err, '지우지 못했습니다.'));
    }
  };

  const allOnPage = items.length > 0 && items.every((item) => selected.includes(item.id));
  const toggleAll = () => setSelected(allOnPage ? [] : items.map((item) => item.id));
  const toggleOne = (id: number) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const statChip = (label: string, count: number, active: boolean, next: Partial<NworkFilters>) => (
    <button
      key={label}
      type="button"
      onClick={() => go(next)}
      className={cn(
        'rounded-lg border px-3 py-2 text-left transition',
        active ? 'border-zz-300 bg-zz-50' : 'border-gray-200 bg-white hover:bg-gray-50',
      )}
    >
      <span className="block text-[11px] text-gray-500">{label}</span>
      <span className="text-base font-bold text-gray-900">{formatNumber(count)}</span>
    </button>
  );

  const noFilter = !filters.q && !filters.exclude && !filters.role && !filters.noRole && !filters.usable && !filters.working;

  return (
    <div className="space-y-4">
      {/* 요약 — 누르면 그 조건으로 거른다 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(120px,1fr))]">
        {/* 상태만 칩으로 둔다. 용도·작업중은 검색칸 옆 select 에서 고르고, 둘은 교집합으로 걸린다 */}
        {statChip('전체', summary.total, noFilter, { q: '', exclude: '', role: '', noRole: '', usable: '', working: '' })}
        {statChip('사용 가능', summary.usable, filters.usable === '1', { usable: filters.usable === '1' ? '' : '1' })}
        {statChip('사용 불가', summary.total - summary.usable, filters.usable === '0', { usable: filters.usable === '0' ? '' : '0' })}
      </div>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <header className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-gray-50 px-5 py-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              go({ q: search.trim() });
            }}
            // 모바일에서는 검색칸이 한 줄을 다 쓰고, 버튼들은 다음 줄로
            className="flex min-w-0 basis-full items-center gap-1 sm:basis-auto sm:flex-1"
          >
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="아이디 · 메모 검색"
                className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm outline-none focus:border-zz-400"
              />
            </div>
            {/* 찾기 ↔ 빼기. 같은 검색어로 '작업 이 들어간 것'과 '안 들어간 것'을 오간다 */}
            <button
              type="button"
              onClick={() => go({ q: search.trim(), exclude: filters.exclude === '1' ? '' : '1' })}
              title={
                filters.exclude === '1'
                  ? '지금은 검색어가 든 것을 빼고 있습니다. 누르면 찾기로 돌아갑니다'
                  : '누르면 검색어가 든 것을 빼고 봅니다'
              }
              aria-pressed={filters.exclude === '1'}
              className={cn(
                'shrink-0 rounded-lg border px-2.5 py-1.5 text-sm transition',
                filters.exclude === '1'
                  ? 'border-red-300 bg-red-50 font-semibold text-red-600'
                  : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
              )}
            >
              제외
            </button>
            {filters.q && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  go({ q: '', exclude: '' });
                }}
                aria-label="검색 지우기"
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
              >
                <X size={14} />
              </button>
            )}

            {/* 용도와 '작업 중' 을 한 칸에 모았다. 위의 사용 가능/불가 와 **교집합**으로 걸린다.
                값 앞에 무엇으로 거를지를 붙여 둔다 (role: / working) — 둘은 다른 칸이라서 */}
            {/* 개수는 **지금 고른 상태(사용 가능/불가)와 검색어 안에서** 센 것이다.
                그래야 고르기 전에 몇 개가 나올지 알 수 있다 */}
            <select
              value={filters.noRole === '1' ? 'none' : filters.role ? `role:${filters.role}` : ''}
              onChange={(event) => {
                const picked = event.target.value;
                go({
                  noRole: picked === 'none' ? '1' : '',
                  role: picked.startsWith('role:') ? picked.slice(5) : '',
                });
              }}
              aria-label="용도로 거르기"
              className="shrink-0 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-zz-400"
            >
              <option value="">용도 전체</option>
              {roles.map((role) => {
                const found = summary.roles.find((r) => r.role === role);
                return (
                  <option key={role} value={`role:${role}`}>
                    {role} ({formatNumber(found?.count ?? 0)})
                  </option>
                );
              })}
              <option value="none">용도 없음 ({formatNumber(summary.noRole)})</option>
            </select>
          </form>
          <span className="text-sm text-gray-500">
            {formatNumber(total)}개
            {filters.q && filters.exclude === '1' && (
              <span className="ml-1 text-xs text-red-600">‘{filters.q}’ 뺀 것</span>
            )}
          </span>
          <button
            type="button"
            onClick={() => setPanel(panel === 'roles' ? null : 'roles')}
            aria-expanded={panel === 'roles'}
            className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            <Tags size={14} /> 용도 관리
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === 'import' ? null : 'import')}
            className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            <ListPlus size={14} /> 여러 개 추가
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === 'new' ? null : 'new')}
            className="flex items-center gap-1 rounded-lg bg-zz-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-zz-700"
          >
            <Plus size={14} /> 새 계정
          </button>
        </header>

        {panel === 'new' && <AccountForm draft={emptyDraft()} roles={roles} profiles={profiles} onDone={refresh} />}
        {panel === 'import' && <ImportForm roles={roles} onDone={() => router.refresh()} />}
        {panel === 'roles' && (
          <RoleManager
            roles={data.roles}
            onChanged={(from, to) => {
              // 고르고 있던 용도의 이름이 바뀌거나 없어지면 거르는 조건도 따라간다
              if (from && filters.role === from) go({ role: to ?? '' });
              router.refresh();
            }}
          />
        )}
        {selected.length > 0 && <BulkBar ids={selected} roles={roles} onDone={refresh} onClear={() => setSelected([])} />}
        {error && <p className="border-b border-gray-100 bg-red-50 px-5 py-2 text-xs text-red-600">{error}</p>}

        {items.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-gray-400">조건에 맞는 계정이 없습니다.</p>
        ) : (
          // 표가 넓어서 모바일에서는 이 상자 안에서만 가로로 밀린다 (페이지 전체는 안 밀리게)
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-[11px] font-semibold text-gray-500">
                  <th className="w-10 px-4 py-2">
                    <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="이 페이지 전체 선택" className="accent-zz-600" />
                  </th>
                  <th className="px-2 py-2">번호</th>
                  <th className="px-2 py-2">아이디</th>
                  <th className="px-2 py-2">비밀번호</th>
                  <th className="px-2 py-2">메모1</th>
                  <th className="px-2 py-2">메모2</th>
                  <th className="px-2 py-2">용도</th>
                  <th className="px-2 py-2">상태</th>
                  <th className="px-2 py-2">최근 작업</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    roles={roles}
                    profiles={profiles}
                    selected={selected.includes(account.id)}
                    editing={editingId === account.id}
                    onSelect={() => toggleOne(account.id)}
                    onEdit={() => setEditingId(editingId === account.id ? null : account.id)}
                    onDelete={() => remove(account)}
                    onSaved={refresh}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {total > size && <Pagination page={page} total={total} size={size} makeHref={(n) => hrefFor(filters, n)} />}
    </div>
  );
}

function AccountRow({
  account,
  roles,
  profiles,
  selected,
  editing,
  onSelect,
  onEdit,
  onDelete,
  onSaved,
}: {
  account: NworkAccount;
  roles: string[];
  profiles: BlogProfile[];
  selected: boolean;
  editing: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  // 메모2 는 이 칸에서 바로 고친다. 밖에서 목록이 새로 오면 그 값을 따라간다
  const [memo2, setMemo2] = useState(account.memo2);
  const [lastMemo2, setLastMemo2] = useState(account.memo2);
  if (lastMemo2 !== account.memo2) {
    setLastMemo2(account.memo2);
    setMemo2(account.memo2);
  }

  const saveMemo2 = async () => {
    if (memo2 === account.memo2) return;
    setSaving(true);
    try {
      await apiFetch(`${BASE}/${account.id}/memo2`, { method: 'PATCH', body: JSON.stringify({ value: memo2 }) });
      onSaved();
    } catch {
      // 저장이 안 됐으면 적던 것을 되돌린다 — 저장된 줄 알면 안 된다
      setMemo2(account.memo2);
    } finally {
      setSaving(false);
    }
  };

  /** 용도 · 상태를 바로 바꾼다. 여러 개 바꾸는 길(bulk)을 하나짜리로 쓴다 */
  const change = async (patch: { role?: string; usable?: boolean }) => {
    setSaving(true);
    try {
      await apiFetch(`${BASE}/bulk`, { method: 'POST', body: JSON.stringify({ ids: [account.id], ...patch }) });
      onSaved();
    } catch (err) {
      // 칸은 원래 값으로 돌아간다. 말없이 돌아가면 바뀐 줄 안다
      window.alert(message(err, '바꾸지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <tr className={cn('border-b border-gray-100 align-middle', selected && 'bg-zz-50/40', !account.usable && 'text-gray-400')}>
        <td className="px-4 py-2">
          <input type="checkbox" checked={selected} onChange={onSelect} aria-label={`${account.loginId} 선택`} className="accent-zz-600" />
        </td>
        <td className="px-2 py-2 text-xs text-gray-400">{account.id}</td>
        <td className="px-2 py-2">
          <span className="flex items-center gap-0.5">
            <span className="font-mono text-xs font-semibold text-gray-800">{account.loginId}</span>
            <CopyButton text={account.loginId} label="아이디 복사" />
          </span>
        </td>
        <td className="px-2 py-2">
          <PasswordCell id={account.id} />
        </td>
        <td className="max-w-[200px] truncate px-2 py-2 text-xs" title={account.memo1}>
          {account.memo1 || '-'}
        </td>
        {/* 메모2 는 '최근 작업 기록' 자리라 자주 바뀐다. 눌러서 바로 적게 둔다 */}
        <td className="px-2 py-2 text-xs">
          <input
            value={memo2}
            onChange={(event) => setMemo2(event.target.value)}
            onBlur={() => void saveMemo2()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') setMemo2(account.memo2);
            }}
            disabled={saving}
            maxLength={255}
            placeholder="-"
            aria-label={`${account.loginId} 메모2`}
            title={memo2}
            className="w-[180px] rounded border border-transparent bg-transparent px-1 py-0.5 text-xs outline-none hover:border-gray-200 focus:border-zz-400 disabled:opacity-50"
          />
        </td>
        <td className="px-2 py-2">
          <select
            value={account.role}
            disabled={saving}
            onChange={(event) => void change({ role: event.target.value })}
            aria-label={`${account.loginId} 용도`}
            className={cn(
              'rounded border border-transparent py-0.5 pl-1 pr-5 text-xs outline-none hover:border-gray-200 focus:border-zz-400 disabled:opacity-50',
              roleTone(account.role),
            )}
          >
            {/* 목록에 없는 값(빈칸 등)이면 첫 용도로 잘못 보이지 않게 그 값도 넣는다 */}
            {!roles.includes(account.role) && <option value={account.role}>{account.role || '없음'}</option>}
            {roles.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </td>
        <td className="whitespace-nowrap px-2 py-2 text-xs">
          {/* 수정 화면을 열지 않고 여기서 바로 바꾼다. 가장 자주 건드리는 값이다 */}
          <select
            value={account.usable ? '1' : '0'}
            disabled={saving}
            onChange={(event) => void change({ usable: event.target.value === '1' })}
            aria-label={`${account.loginId} 상태`}
            className={cn(
              'rounded border border-transparent bg-transparent py-0.5 pl-1 pr-5 text-xs outline-none hover:border-gray-200 focus:border-zz-400 disabled:opacity-50',
              account.usable ? 'text-emerald-700' : 'text-red-500',
            )}
          >
            <option value="1">사용 가능</option>
            <option value="0">사용 불가</option>
          </select>
        </td>
        <td className="whitespace-nowrap px-2 py-2 text-xs text-gray-500" title={`로그인 확인 ${shortDate(account.lastLoginCheckAt)}`}>
          {shortDate(account.lastWorkAt)}
        </td>
        <td className="whitespace-nowrap px-2 py-2 text-right">
          <button type="button" onClick={onEdit} aria-label="수정" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
            {editing ? <X size={14} /> : <Pencil size={14} />}
          </button>
          <button type="button" onClick={onDelete} aria-label="삭제" className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
            <Trash2 size={14} />
          </button>
        </td>
      </tr>
      {editing && (
        <tr>
          <td colSpan={10} className="p-0">
            <AccountForm
              draft={{
                id: account.id,
                loginId: account.loginId,
                password: '',
                memo1: account.memo1,
                memo2: account.memo2,
                memo3: account.memo3,
                profile: account.profile ?? '',
                usable: account.usable,
                role: account.role,
                working: account.working,
              }}
              roles={roles}
              profiles={profiles}
              onDone={onSaved}
            />
          </td>
        </tr>
      )}
    </>
  );
}
