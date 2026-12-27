-- Einmal im Supabase SQL Editor ausführen.
create table public.abi_items (
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  id         text    not null,
  data       jsonb,
  updated_ms bigint  not null,
  deleted    boolean not null default false,
  primary key (user_id, id)
);

alter table public.abi_items enable row level security;

create policy "Nur eigene Einträge"
  on public.abi_items for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.abi_items from anon;
grant select, insert, update, delete on public.abi_items to authenticated;
