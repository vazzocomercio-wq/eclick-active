import { randomUUID } from 'node:crypto';

export type Row = Record<string, any>;
/** Banco em memória com o pedaço do supabase-js que o serviço usa. */
export function fakeDb() {
  const t: Record<string, Row[]> = {};
  const from = (name: string) => {
    const rows = (t[name] ??= []);
    const tests: Array<(r: Row) => boolean> = [];
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Row[] = [];
    let max = Infinity;
    let desc: string | null = null;
    const run = (): Row[] => {
      if (op === 'insert') {
        rows.push(...payload);
        return payload;
      }
      let hit = rows.filter((r) => tests.every((f) => f(r)));
      if (desc) hit = [...hit].sort((a, b) => (a[desc!] < b[desc!] ? 1 : -1));
      hit = hit.slice(0, max);
      if (op === 'update') hit.forEach((r) => Object.assign(r, payload[0]));
      if (op === 'delete') t[name] = rows.filter((r) => !hit.includes(r));
      return hit;
    };
    const add = (f: (r: Row) => boolean) => (tests.push(f), q);
    const stamp = (r: Row) => ({ id: randomUUID(), created_at: new Date().toISOString(), is_internal_note: false, won_at: null, lost_at: null, ...r });
    const q: any = {
      select: () => q,
      insert: (v: Row | Row[]) => ((op = 'insert'), (payload = [v].flat().map(stamp)), q),
      update: (v: Row) => ((op = 'update'), (payload = [v]), q),
      upsert: (v: Row) => {
        t[name] = rows.filter((r) => r.conversation_id !== v.conversation_id).concat(v);
        return Promise.resolve({ error: null });
      },
      eq: (k: string, v: unknown) => add((r) => r[k] === v),
      neq: (k: string, v: unknown) => add((r) => r[k] !== v),
      is: (k: string, v: unknown) => add((r) => (r[k] ?? null) === v),
      in: (k: string, v: unknown[]) => add((r) => v.includes(r[k])),
      not: (k: string) => add((r) => r[k] != null),
      gte: (k: string, v: string) => add((r) => r[k] >= v),
      order: (k: string, o?: { ascending: boolean }) => ((desc = o?.ascending === false ? k : null), q),
      limit: (n: number) => ((max = n), q),
      maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: run()[0], error: null }),
      then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
    };
    return q;
  };
  return { t, from };
}
