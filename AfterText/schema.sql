-- AfterText database setup for Supabase
-- Run the whole file in Supabase Dashboard -> SQL Editor -> New query.
-- This app uses Supabase Auth with a generated username@aftertext.invalid alias.
-- Turn OFF email confirmations in Authentication -> Providers -> Email for this demo setup.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now(),
  constraint username_format check (username ~ '^[a-zA-Z0-9_]{3,20}$')
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  desired_username text;
begin
  desired_username := lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)));
  insert into public.profiles (id, username)
  values (new.id, desired_username);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.get_direct_conversation(other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  found_id uuid;
begin
  if current_user_id is null or other_user is null or current_user_id = other_user then
    raise exception 'Invalid conversation request';
  end if;
  if not exists (select 1 from public.profiles where id = other_user) then
    raise exception 'User not found';
  end if;

  select cm1.conversation_id into found_id
  from public.conversation_members cm1
  join public.conversation_members cm2 on cm1.conversation_id = cm2.conversation_id
  join public.conversations c on c.id = cm1.conversation_id
  where cm1.user_id = current_user_id and cm2.user_id = other_user
    and (select count(*) from public.conversation_members cm3 where cm3.conversation_id = c.id) = 2
  limit 1;

  if found_id is null then
    insert into public.conversations default values returning id into found_id;
    insert into public.conversation_members (conversation_id, user_id)
    values (found_id, current_user_id), (found_id, other_user);
  end if;
  return found_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

-- Security-definer helper avoids recursive RLS checks on conversation_members.
create or replace function public.is_conversation_member(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = target_conversation and user_id = auth.uid()
  );
$$;
grant execute on function public.is_conversation_member(uuid) to authenticated;

drop policy if exists "Profiles are searchable by signed-in users" on public.profiles;
create policy "Profiles are searchable by signed-in users"
on public.profiles for select to authenticated using (true);

drop policy if exists "Users can read their conversations" on public.conversations;
create policy "Users can read their conversations"
on public.conversations for select to authenticated
using (public.is_conversation_member(id));

drop policy if exists "Members can read conversation membership" on public.conversation_members;
create policy "Members can read conversation membership"
on public.conversation_members for select to authenticated
using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can read messages" on public.messages;
create policy "Members can read messages"
on public.messages for select to authenticated
using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can send messages as themselves" on public.messages;
create policy "Members can send messages as themselves"
on public.messages for insert to authenticated
with check (
  sender_id = auth.uid()
  and public.is_conversation_member(conversation_id)
);

grant usage on schema public to authenticated;
grant select on public.profiles, public.conversations, public.conversation_members, public.messages to authenticated;
grant insert on public.messages to authenticated;
grant execute on function public.get_direct_conversation(uuid) to authenticated;

-- Enable realtime updates for new messages and new conversation memberships.
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.conversation_members;
exception when duplicate_object then null;
when others then null;
end $$;
