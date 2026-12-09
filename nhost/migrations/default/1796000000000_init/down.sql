drop trigger if exists messages_touch_conversation on public.messages;
drop function if exists public.touch_conversation();
drop table if exists public.messages;
drop table if exists public.conversations;
