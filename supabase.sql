-- 苏州钓鱼地图 Supabase 建表（在 Supabase SQL Editor 执行一次）
create table if not exists public.spots (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 40),
  fish text not null default '' check (char_length(fish) <= 30),
  note text not null default '' check (char_length(note) <= 120),
  owner text not null check (char_length(owner) between 1 and 20),
  lat double precision not null check (lat > 18 and lat < 54),
  lon double precision not null check (lon > 73 and lon < 136),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table public.spots enable row level security;
-- anon 只能读公开列（读不到 code_hash）、只能插入；无 update/delete 权限
revoke all on public.spots from anon, authenticated;
grant select (id, name, fish, note, owner, lat, lon, created_at) on public.spots to anon;
grant insert (name, fish, note, owner, lat, lon, code_hash) on public.spots to anon;
grant usage, select on sequence public.spots_id_seq to anon;
drop policy if exists spots_select on public.spots;
drop policy if exists spots_insert on public.spots;
create policy spots_select on public.spots for select to anon using (true);
create policy spots_insert on public.spots for insert to anon with check (true);
-- 删除只能凭口令哈希走 RPC（security definer 绕过 RLS，但必须哈希匹配）
create or replace function public.delete_spot(p_id bigint, p_code_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.spots where id = p_id and code_hash = p_code_hash;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.delete_spot(bigint, text) from public;
grant execute on function public.delete_spot(bigint, text) to anon;
