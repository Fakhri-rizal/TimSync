import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dispatchNotification } from '@/lib/notifications/dispatch';

function formatWib(iso: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));
}

async function handleCron(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      { error: 'CRON_SECRET belum dikonfigurasi di server.' },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get('authorization');
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json(
      { error: 'Unauthorized cron request.' },
      { status: 401 }
    );
  }

  const admin = createAdminClient();
  const now = new Date();
  const hMinus1Boundary = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const { data: openAssignees, error } = await admin
    .from('task_assignees')
    .select(
      `
      task_id,
      user_id,
      status,
      task:tasks!inner(id, team_id, title, deadline, created_by)
    `
    )
    .neq('status', 'selesai')
    .lte('task.deadline', hMinus1Boundary.toISOString());

  if (error) {
    console.error('[CRON_DEADLINE_QUERY_ERROR]', error.message);
    return NextResponse.json(
      { error: 'Gagal memeriksa deadline tugas.' },
      { status: 500 }
    );
  }

  const items = openAssignees ?? [];
  if (items.length === 0) {
    return NextResponse.json({
      ok: true,
      checked: 0,
      hMinus1Sent: 0,
      overdueSent: 0,
      checkedAtWib: formatWib(now.toISOString()),
    });
  }

  const taskIds = Array.from(new Set(items.map((i) => i.task_id)));
  const { data: existingLogs } = await admin
    .from('deadline_notification_logs')
    .select('task_id, user_id, kind')
    .in('task_id', taskIds);

  const sentSet = new Set(
    (existingLogs ?? []).map((l) => `${l.task_id}:${l.user_id}:${l.kind}`)
  );

  let hMinus1Sent = 0;
  let overdueSent = 0;

  for (const item of items) {
    const task = Array.isArray(item.task) ? item.task[0] : item.task;
    if (!task) continue;

    const deadlineMs = new Date(task.deadline).getTime();
    const isOverdue = deadlineMs < now.getTime();
    const kind = isOverdue ? 'terlambat' : 'h_minus_1';
    const key = `${task.id}:${item.user_id}:${kind}`;

    if (sentSet.has(key)) continue;

    const { error: logErr } = await admin
      .from('deadline_notification_logs')
      .insert({
        task_id: task.id,
        user_id: item.user_id,
        kind,
      });

    if (logErr) continue;
    sentSet.add(key);

    if (isOverdue) {
      overdueSent++;
      await dispatchNotification({
        userIds: [item.user_id, task.created_by],
        teamId: task.team_id,
        taskId: task.id,
        type: 'terlambat',
        title: 'Tugas Terlambat',
        body: `Tugas "${task.title}" telah melewati deadline (${formatWib(task.deadline)} WIB) dan belum selesai.`,
        url: `/tugas/${task.id}`,
      });
    } else {
      hMinus1Sent++;
      await dispatchNotification({
        userIds: [item.user_id],
        teamId: task.team_id,
        taskId: task.id,
        type: 'h_minus_1',
        title: 'Pengingat H-1 Deadline',
        body: `Tugas "${task.title}" akan mencapai deadline pada ${formatWib(task.deadline)} WIB.`,
        url: `/tugas/${task.id}`,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    checked: items.length,
    hMinus1Sent,
    overdueSent,
    checkedAtWib: formatWib(now.toISOString()),
  });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
