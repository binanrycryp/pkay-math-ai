-- Conversations and messages for the Khmer STEM tutor.
-- Owner column is auth.users(id): Nhost Auth is the single user table.

create extension if not exists pgcrypto;

create table if not exists public.conversations (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null references auth.users (id) on delete cascade,
    title      text not null default '',
    summary    text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
    on public.conversations (user_id, updated_at desc);

create table if not exists public.messages (
    id              uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations (id) on delete cascade,
    user_id         uuid not null references auth.users (id) on delete cascade,
    role            text not null check (role in ('user', 'assistant', 'system', 'tool')),
    content         text not null,
    created_at      timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
    on public.messages (conversation_id, created_at);

create index if not exists messages_user_idx on public.messages (user_id);

-- Bump conversations.updated_at whenever a message lands, so history sorts correctly.
create or replace function public.touch_conversation()
returns trigger
language plpgsql
as $$
begin
    update public.conversations
       set updated_at = now()
     where id = new.conversation_id;
    return new;
end
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
    after insert on public.messages
    for each row execute function public.touch_conversation();
