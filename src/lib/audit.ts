import { createAdminClient } from '@/lib/supabase/admin';
import type { UserRole } from '@/types/database';

export interface AuditLogInput {
  actorId?: string | null;
  actorUsername: string;
  actorRole: UserRole | 'sistem';
  teamId?: string | null;
  teamName?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'new_password',
  'old_password',
  'current_password',
  'initial_password',
  'token',
  'secret',
]);

function sanitizeDetails(
  details?: Record<string, unknown>
): Record<string, unknown> {
  if (!details) return {};
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

/**
 * Mencatat aktivitas ke tabel audit_logs (append-only).
 * Tidak pernah menyimpan password atau rahasia.
 */
export async function recordAuditLog(input: AuditLogInput): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from('audit_logs').insert({
      actor_id: input.actorId ?? null,
      actor_username: input.actorUsername,
      actor_role: input.actorRole,
      team_id: input.teamId ?? null,
      team_name: input.teamName ?? null,
      action: input.action,
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      details: sanitizeDetails(input.details),
    });
    if (error) {
      console.error('[AUDIT_LOG_FAILED]', input.action, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[AUDIT_LOG_ERROR]', input.action, err);
    return false;
  }
}
