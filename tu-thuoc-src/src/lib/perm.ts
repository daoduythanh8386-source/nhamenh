import type { Cabinet, Ctx, Permission } from './api';

export type Level = 'none' | 'view' | 'log' | 'manage';
const rank: Record<Level, number> = { none: 0, view: 1, log: 2, manage: 3 };
export const atLeast = (have: Level, need: Level) => rank[have] >= rank[need];

// Giống can_cabinet trên máy chủ, chỉ để ẩn/hiện nút. Máy chủ luôn kiểm tra lại.
export function cabinetLevel(c: Cabinet, ctx: Ctx, perms: Permission[]): Level {
  if (ctx.is_admin) return 'manage';
  let best: Level = c.kind === 'personal' ? 'none' : 'log';
  const up = (l: Level) => { if (rank[l] > rank[best]) best = l; };
  if (c.kind === 'personal') {
    if (c.owner_member_id === ctx.member_id) up('manage');
    for (const p of perms) if (p.grantee_member_id === ctx.member_id && p.subject_member_id === c.owner_member_id) up(p.level);
  }
  for (const p of perms) if (p.grantee_member_id === ctx.member_id && p.cabinet_id === c.id) up(p.level);
  return best;
}
