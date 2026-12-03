import { createReadStream } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { threadIdPattern } from './bootstrap.ts';

export type DeliveryEnd = 'completed' | 'interrupted';

// 只从已索引的本机会话提取指定轮次的结束元数据。
export async function readDeliveryHistory(threadId: string, turnIds: readonly string[],
  directory = process.env.CODEX_HOME || join(homedir(), '.codex')) {
  const finished = new Map<string, DeliveryEnd>();
  if (!threadIdPattern.test(threadId) || !turnIds.length) return finished;
  const pending = new Set(turnIds);
  try {
    const db = new DatabaseSync(join(directory, 'state_5.sqlite'), { readOnly: true });
    let path;
    try {
      path = db.prepare('SELECT rollout_path FROM threads WHERE id=?').get(threadId)?.rollout_path;
    } finally { db.close(); }
    if (typeof path !== 'string' || !isAbsolute(path) || !basename(path).endsWith(`-${threadId}.jsonl`)) return finished;
    const root = await realpath(directory);
    const file = await realpath(path);
    if (!['sessions', 'archived_sessions'].includes(relative(root, file).split(sep)[0]!)) return finished;

    const stream = createReadStream(file, { encoding: 'utf8' });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    let identityConfirmed = false;
    try {
      for await (const line of lines) {
        if (!identityConfirmed) {
          const meta = JSON.parse(line);
          if (meta?.type !== 'session_meta' || meta.payload?.id !== threadId) break;
          identityConfirmed = true;
          continue;
        }
        if (!line.includes('"task_complete"') && !line.includes('"turn_aborted"')) continue;
        const row = JSON.parse(line);
        if (row?.type !== 'event_msg' || !pending.has(row.payload?.turn_id)) continue;
        const { type, turn_id: id } = row.payload;
        if (type !== 'task_complete' && type !== 'turn_aborted') continue;
        finished.set(id, type === 'task_complete' ? 'completed' : 'interrupted');
        pending.delete(id);
        if (!pending.size) break;
      }
    } finally {
      lines.close();
      stream.destroy();
    }
  } catch { /* 缺库、历史格式变化或不完整记录均不视为结束证据。 */ }
  return finished;
}
