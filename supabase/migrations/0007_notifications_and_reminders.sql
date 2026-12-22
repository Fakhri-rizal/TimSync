-- TimSync Tahap 4: Notifikasi, Pengingat 3 Jam, Web Push Subscriptions, dan Log Cron Deadline
-- Jalankan file ini di Supabase SQL Editor setelah 0006_notes_realtime_and_profile_security.sql

-- 1. Tabel task_reminders (jeda 3 jam per tugas per penerima)
CREATE TABLE IF NOT EXISTS public.task_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_reminded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_reminders_unique UNIQUE (task_id, recipient_id)
);

-- 2. Tabel notifications (notifikasi dalam aplikasi)
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.teams(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.tasks(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('tugas_baru', 'note_baru', 'ubah_status', 'h_minus_1', 'terlambat', 'ingatkan')),
  title text NOT NULL,
  body text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications(user_id, is_read, created_at DESC);

-- 3. Tabel push_subscriptions (langganan Web Push VAPID per perangkat)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Tabel deadline_notification_logs (mencegah duplikasi cron H-1 & terlambat)
CREATE TABLE IF NOT EXISTS public.deadline_notification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('h_minus_1', 'terlambat')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deadline_notification_logs_unique UNIQUE (task_id, user_id, kind)
);

-- 5. Aktifkan RLS & GRANT
ALTER TABLE public.task_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deadline_notification_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.task_reminders FROM anon, public;
REVOKE ALL ON public.notifications FROM anon, public;
REVOKE ALL ON public.push_subscriptions FROM anon, public;
REVOKE ALL ON public.deadline_notification_logs FROM anon, public;

GRANT SELECT ON public.task_reminders TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.push_subscriptions TO authenticated;

GRANT ALL ON public.task_reminders TO service_role;
GRANT ALL ON public.notifications TO service_role;
GRANT ALL ON public.push_subscriptions TO service_role;
GRANT ALL ON public.deadline_notification_logs TO service_role;

-- Policies: task_reminders
DROP POLICY IF EXISTS "task_reminders_select_policy" ON public.task_reminders;
CREATE POLICY "task_reminders_select_policy" ON public.task_reminders
  FOR SELECT TO authenticated
  USING (
    recipient_id = auth.uid()
    OR (
      public.get_my_role() = 'manpro'
      AND public.is_my_managed_team(public.get_task_team_id(task_id))
    )
    OR (
      public.get_my_role() = 'ketua'
      AND public.get_task_team_id(task_id) = public.get_my_team_id()
    )
  );

-- Policies: notifications
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Policies: push_subscriptions
DROP POLICY IF EXISTS "push_subscriptions_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_own" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 6. Aktifkan Realtime untuk notifications
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
