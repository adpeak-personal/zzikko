import { Check } from 'lucide-react';

/** 신청이 들어간 뒤. 방금 넣었을 때도, 나중에 다시 왔을 때도 같은 화면을 보여준다 */
export function ApplyDone() {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-zz-50 text-zz-600">
        <Check size={28} />
      </span>
      <h2 className="mt-4 text-xl font-extrabold text-gray-900">신청이 접수됐습니다</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-gray-600">
        영업일 기준 <b>1~2일 안에</b> 남겨주신 번호로 연락드리겠습니다.
        <br />
        승인되면 바로 시세표를 올리실 수 있습니다.
      </p>
    </div>
  );
}
