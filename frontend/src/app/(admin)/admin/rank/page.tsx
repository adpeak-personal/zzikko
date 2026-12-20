import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/data';
import RankAdmin from '@/components/admin/RankAdmin';

export const metadata = { title: '네이버 순위' };

export default async function RankPage() {
  const me=await getCurrentUser();
  if (!me) redirect('/login?next=/admin/rank');
  if (me.role!=='운영진') redirect('/');
  return <RankAdmin />;
}
