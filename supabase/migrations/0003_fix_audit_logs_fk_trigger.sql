-- TimSync: Perbaikan FK audit_logs agar penghapusan tim/profil tidak terblokir trigger append-only
-- Menghapus FK ON DELETE SET NULL pada audit_logs sehingga:
-- 1) Riwayat tetap 100% immutable (actor_id & team_id historis tetap utuh, tidak pernah di-UPDATE).
-- 2) Trigger prevent_audit_log_mutation() tetap memblokir semua UPDATE dan DELETE tanpa pengecualian.

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey;

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_team_id_fkey;
