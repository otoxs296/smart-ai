create table conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null, updated_at timestamptz not null default now());
create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null, feedback smallint,
  created_at timestamptz not null default now());
alter table conversations enable row level security;
alter table messages enable row level security;
create policy own_conv on conversations for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_msg on messages for all
  using (exists (select 1 from conversations c where c.id = conversation_id and c.user_id = auth.uid()))
  with check (exists (select 1 from conversations c where c.id = conversation_id and c.user_id = auth.uid()));
