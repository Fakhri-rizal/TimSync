export type UserRole = 'admin' | 'manpro' | 'ketua' | 'anggota';
export type TaskPriority = 'rendah' | 'sedang' | 'tinggi' | 'mendesak';
export type TaskStatus =
  | 'belum_dikerjakan'
  | 'sedang_dikerjakan'
  | 'menunggu_review'
  | 'selesai';

export interface Team {
  id: string;
  name: string;
  code: string;
  created_by: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  team_id: string | null;
  created_by: string | null;
  notification_email: string | null;
  whatsapp_number: string | null;
  whatsapp_verified: boolean;
  must_change_password: boolean;
  is_active: boolean;
  failed_login_attempts: number;
  locked_until: string | null;
  created_at: string;
  updated_at: string;
  team?: Team | null;
}

export interface TaskAssignee {
  id: string;
  task_id: string;
  user_id: string;
  status: TaskStatus;
  is_blocked: boolean;
  blocked_reason: string | null;
  return_note: string | null;
  evidence_url: string | null;
  evidence_type: 'file' | 'link' | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  updated_at: string;
  user?: Pick<Profile, 'id' | 'username' | 'full_name' | 'role'> | null;
}

export interface TaskNote {
  id: string;
  task_id: string;
  team_id: string;
  author_id: string;
  content: string;
  is_return_note: boolean;
  created_at: string;
  author?: Pick<Profile, 'id' | 'username' | 'full_name' | 'role'> | null;
}

export type NotificationType =
  | 'tugas_baru'
  | 'note_baru'
  | 'ubah_status'
  | 'h_minus_1'
  | 'terlambat'
  | 'ingatkan';

export interface AppNotification {
  id: string;
  user_id: string;
  team_id: string | null;
  task_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface TaskReminder {
  id: string;
  task_id: string;
  recipient_id: string;
  sender_id: string;
  last_reminded_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_username: string;
  actor_role: string;
  team_id: string | null;
  team_name: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface Task {
  id: string;
  team_id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  deadline: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  creator?: Pick<Profile, 'id' | 'username' | 'full_name'> | null;
  team?: Pick<Team, 'id' | 'name' | 'code'> | null;
  assignees: TaskAssignee[];
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manpro: 'Manajer Proyek',
  ketua: 'Ketua Tim',
  anggota: 'Anggota',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  belum_dikerjakan: 'Belum Dikerjakan',
  sedang_dikerjakan: 'Sedang Dikerjakan',
  menunggu_review: 'Menunggu Review',
  selesai: 'Selesai',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  rendah: 'Rendah',
  sedang: 'Sedang',
  tinggi: 'Tinggi',
  mendesak: 'Mendesak',
};

export function isAssigneeOverdue(deadline: string, status: TaskStatus): boolean {
  if (status === 'selesai') return false;
  return new Date(deadline).getTime() < Date.now();
}
