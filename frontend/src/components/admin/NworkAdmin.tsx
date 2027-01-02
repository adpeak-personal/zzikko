'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Check, ChevronDown, CircleCheck, Copy, Eye, EyeOff, ListPlus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { ApiError, apiFetch, query } from '@/lib/api';
import { Pagination } from '@/components/board/Pagination';
import { cn, formatNumber } from '@/lib/utils';
import type { BlogProfile, NworkAccount, NworkSummary, Paged } from '@/lib/types';

/** 화면 필터 — URL 쿼리와 같은 모양 ('' 이면 전체) */
export interface NworkFilters {
  q: string;
  /** 검색어에 걸리는 것을 빼고 볼 때 '1' */
  exclude: string;
  role: string;
  /** 용도가 비어 있는 것만 ('1' 이면 켠 것) */
  noRole: string;
  /** 사용 가능('1') · 사용 불가('0') 탭. 둘을 섞어 보는 화면은 두지 않는다 */
  usable: '1' | '0';
}

const BASE = '/admin/nwork';

/** 아직 정하지 않은 용도로 DB 에 적혀 있는 값 */
const NO_ROLE = '미사용';

/** 고를 수 있는 용도. DB 에 이미 있는 다른 값(블로그준비 등)은 그 뒤에 붙는다 */
const KNOWN_ROLES = ['블로그', '밴드', '카페', NO_ROLE];

/**
 * 화면에 보일 용도 이름.
 * '미사용' 은 '사용 가능/불가' 와 헷갈려서 '미정' 으로 보여 준다. 저장된 값은 외부 프로그램이
 * 볼 수 있어 그대로 둔다.
 */
const roleLabel = (role: string) => (role === NO_ROLE || !role.trim() ? '미정' : role);

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

const inputClass = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-zz-400';

const hrefFor = (filters: NworkFilters, page = 1) => BASE + query({ ...filters, page: page > 1 ? page : undefined });

/** 'YYYY-MM-DD HH:MM:SS' → 'YY.MM.DD HH:MM' */
const shortDate = (value: string | null) => (value ? `${value.slice(2, 4)}.${value.slice(5, 7)}.${value.slice(8, 10)} ${value.slice(11, 16)}` : '-');

function RoleBadge({ role }: { role: string }) {
  const tone =
    role === '블로그'
      ? 'bg-zz-50 text-zz-700'
      : role === '블로그준비'
        ? 'bg-amber-50 text-amber-800'
        : role === '밴드'
          ? 'bg-sky-50 text-sky-700'
          : role === '카페'
            ? 'bg-emerald-50 text-emerald-700'
            : 'bg-gray-100 text-gray-500';
  return <span className={cn('whitespace-nowrap rounded px-2 py-1 text-xs font-medium', tone)}>{roleLabel(role)}</span>;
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
          {roleLabel(role)}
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

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-gray-600">
          계정 정보 <span className="font-normal text-gray-400">— 이름 · 생년 등</span>
          <input value={form.memo1} onChange={(e) => set('memo1', e.target.value)} maxLength={255} className={cn(inputClass, 'mt-1')} />
        </label>
        <label className="block text-xs font-medium text-gray-600">
          메모 <span className="font-normal text-gray-400">— 특이사항만</span>
          <input value={form.memo2} onChange={(e) => set('memo2', e.target.value)} maxLength={255} className={cn(inputClass, 'mt-1')} />
        </label>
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

function BulkBar({
  ids,
  roles,
  usable,
  onDone,
  onClear,
}: {
  ids: number[];
  roles: string[];
  /** 지금 보고 있는 탭 — 반대쪽으로 옮기는 버튼만 보여 준다 */
  usable: boolean;
  onDone: () => void;
  onClear: () => void;
}) {
  const [role, setRole] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const apply = async (patch: { role?: string; usable?: boolean }) => {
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
      <button type="button" disabled={saving} onClick={() => apply({ usable: !usable })} className={chip}>
        {usable ? '사용 불가로 옮기기' : '사용 가능으로 옮기기'}
      </button>
      <button type="button" onClick={onClear} className="ml-auto text-xs text-gray-500 hover:underline">
        선택 해제
      </button>
      {error && <p className="w-full text-xs text-red-600">{error}</p>}
    </div>
  );
}

/* ── 목록 ─────────────────────────────────────────── */

export function NworkAdmin({
  data,
  filters,
  profiles,
}: {
  data: Paged<NworkAccount> & { summary: NworkSummary };
  filters: NworkFilters;
  profiles: BlogProfile[];
}) {
  const router = useRouter();
  const { items, total, page, size, summary } = data;
  const [search, setSearch] = useState(filters.q);
  const [panel, setPanel] = useState<'new' | 'import' | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  // 용도 후보: 늘 쓰는 것 + DB 에 실제로 있는 것
  const roles = Array.from(new Set([...KNOWN_ROLES, ...summary.roles.map((r) => r.role)]));

  const go = (next: Partial<NworkFilters>) => {
    setSelected([]);
    setOpenId(null);
    router.push(hrefFor({ ...filters, ...next }));
  };

  const refresh = () => {
    setPanel(null);
    setOpenId(null);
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

  const usable = filters.usable === '1';

  const tab = (value: '1' | '0', label: string, count: number) => {
    const active = filters.usable === value;
    const Icon = value === '1' ? CircleCheck : Ban;
    return (
      <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={() => go({ usable: value })}
        className={cn(
          'flex flex-1 items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 transition',
          !active && 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50',
          active && value === '1' && 'border-emerald-500 bg-emerald-50 text-emerald-800',
          active && value === '0' && 'border-red-400 bg-red-50 text-red-700',
        )}
      >
        <Icon size={18} className="shrink-0" />
        <span className="font-bold">{label}</span>
        <span className="text-lg font-extrabold tabular-nums">{formatNumber(count)}</span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* 사용 가능과 사용 불가를 섞지 않는다. 개수는 검색어 안에서 센 것이라,
          찾는 아이디가 반대쪽 탭에 있으면 그쪽 숫자로 보인다 */}
      <div role="tablist" aria-label="계정 상태" className="flex gap-2">
        {tab('1', '사용 가능', summary.usable)}
        {tab('0', '사용 불가', summary.total - summary.usable)}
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
                placeholder="아이디 · 이름 · 메모 검색"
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
                    {roleLabel(role)} ({formatNumber(found?.count ?? 0)})
                  </option>
                );
              })}
              {summary.noRole > 0 && <option value="none">용도 빈칸 ({formatNumber(summary.noRole)})</option>}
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
        {selected.length > 0 && <BulkBar ids={selected} roles={roles} usable={usable} onDone={refresh} onClear={() => setSelected([])} />}
        {error && <p className="border-b border-gray-100 bg-red-50 px-5 py-2 text-xs text-red-600">{error}</p>}

        {items.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-gray-400">
            {usable ? '사용 가능' : '사용 불가'}에는 조건에 맞는 계정이 없습니다.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-[11px] font-semibold text-gray-500">
                  <th className="w-10 px-4 py-2">
                    <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="이 페이지 전체 선택" className="accent-zz-600" />
                  </th>
                  <th className="px-2 py-2">아이디</th>
                  <th className="px-2 py-2">용도</th>
                  <th className="hidden px-2 py-2 sm:table-cell">최근 작업</th>
                  <th className="hidden w-2/5 px-2 py-2 md:table-cell">메모</th>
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
                    open={openId === account.id}
                    onSelect={() => toggleOne(account.id)}
                    onToggle={() => setOpenId(openId === account.id ? null : account.id)}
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
  open,
  onSelect,
  onToggle,
  onDelete,
  onSaved,
}: {
  account: NworkAccount;
  roles: string[];
  profiles: BlogProfile[];
  selected: boolean;
  /** 비밀번호·계정 정보는 펼쳤을 때만 보인다 */
  open: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 반대쪽 탭으로 옮긴다. 여러 개 바꾸는 길(bulk)을 하나짜리로 쓴다 */
  const move = async () => {
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`${BASE}/bulk`, { method: 'POST', body: JSON.stringify({ ids: [account.id], usable: !account.usable }) });
      onSaved();
    } catch (err) {
      setError(message(err, '바꾸지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const actionClass =
    'flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50';

  return (
    <>
      <tr className={cn('border-b border-gray-100 align-middle', selected && 'bg-zz-50/40', open && 'bg-gray-50')}>
        <td className="px-4 py-2.5">
          <input type="checkbox" checked={selected} onChange={onSelect} aria-label={`${account.loginId} 선택`} className="accent-zz-600" />
        </td>
        <td className="px-2 py-2.5">
          <span className="flex items-center gap-0.5">
            <span className={cn('break-all font-mono text-sm font-semibold', account.usable ? 'text-gray-900' : 'text-gray-500')}>
              {account.loginId}
            </span>
            <CopyButton text={account.loginId} label="아이디 복사" />
          </span>
          {/* 메모 칸이 없는 좁은 화면에서는 아이디 아래에 붙인다 */}
          {account.memo2 && <span className="block text-xs text-gray-500 md:hidden">{account.memo2}</span>}
        </td>
        <td className="px-2 py-2.5">
          <RoleBadge role={account.role} />
        </td>
        <td className="hidden whitespace-nowrap px-2 py-2.5 text-xs text-gray-500 sm:table-cell">
          {account.lastWorkAt ? shortDate(account.lastWorkAt).slice(0, 8) : '-'}
        </td>
        <td className="hidden px-2 py-2.5 text-xs text-gray-600 md:table-cell">{account.memo2 || '-'}</td>
        <td className="px-2 py-2.5 text-right">
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              onToggle();
            }}
            aria-expanded={open}
            aria-label={`${account.loginId} 자세히`}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
          >
            <ChevronDown size={16} className={cn('transition-transform', open && 'rotate-180')} />
          </button>
        </td>
      </tr>

      {open && (
        <tr className="border-b border-gray-100">
          <td colSpan={6} className="p-0">
            {editing ? (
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
            ) : (
              <div className="space-y-3 bg-gray-50 px-5 pb-4 pt-1">
                <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 [&_dd]:min-w-0 [&_dd]:break-all [&_dd]:text-gray-800 [&_div]:flex [&_div]:items-center [&_dt]:w-20 [&_dt]:shrink-0 [&_dt]:text-gray-500">
                  <div>
                    <dt>비밀번호</dt>
                    <dd>
                      <PasswordCell id={account.id} />
                    </dd>
                  </div>
                  <div>
                    <dt>계정 정보</dt>
                    <dd>{account.memo1 || '-'}</dd>
                  </div>
                  <div>
                    <dt>최근 작업</dt>
                    <dd>{shortDate(account.lastWorkAt)}</dd>
                  </div>
                  <div>
                    <dt>로그인 확인</dt>
                    <dd>{shortDate(account.lastLoginCheckAt)}</dd>
                  </div>
                  <div>
                    <dt>블로그 프로필</dt>
                    <dd>{account.profile || '-'}</dd>
                  </div>
                  <div>
                    <dt>번호</dt>
                    <dd>{account.id}</dd>
                  </div>
                </dl>

                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={saving} onClick={() => void move()} className={actionClass}>
                    {account.usable ? <Ban size={13} /> : <CircleCheck size={13} />}
                    {account.usable ? '사용 불가로 옮기기' : '사용 가능으로 옮기기'}
                  </button>
                  <button type="button" onClick={() => setEditing(true)} className={actionClass}>
                    <Pencil size={13} /> 수정
                  </button>
                  <button type="button" onClick={onDelete} className={cn(actionClass, 'ml-auto text-red-600')}>
                    <Trash2 size={13} /> 삭제
                  </button>
                </div>
                {error && <p className="text-xs text-red-600">{error}</p>}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
