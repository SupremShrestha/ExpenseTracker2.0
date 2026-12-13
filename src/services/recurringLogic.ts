import type { AccountDb } from "../database/schema";
import { today } from "../utils/dates.ts";

const pad = (n: number) => String(n).padStart(2, '0');

// Same rule + same month always gives the same ID, on every device.
export async function occurrenceId(ruleId: string, month: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${ruleId}:${month}`)
  );
  const b = new Uint8Array(buf).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function dueDate(month: string, day: number): string {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return `${month}-${pad(Math.min(day, lastDay))}`;
}

function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m, 1); // JS months are 0-based, so this is the next month
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// Creates any missing entries whose due date has arrived. Safe to run often.
// Expense rules create expenses, income rules create income entries.
// Returns how many entries were created.
export async function generateRecurring(db: AccountDb, todayStr = today()): Promise<number> {
  const rules = await db.recurring.filter((r) => !r.deleted_at).toArray();
  if (rules.length === 0) return 0;

  const thisMonth = todayStr.slice(0, 7);
  let created = 0;

  for (const r of rules) {
    const isIncome = r.kind === 'income';
    const startMonth = r.starts_on.slice(0, 7);
    const lastKey = `rec-last:${r.id}`;
    // A rule can also be backdated by another device or a backup restore.
    const [savedStart, savedMonth] = (await db.meta.get(lastKey))?.value.split('|') ?? [];
    let month = savedStart === r.starts_on && savedMonth ? savedMonth : startMonth;
    // Compute hashes before opening the IndexedDB transaction. Crypto awaits
    // can otherwise allow the browser to auto-commit an idle transaction.
    const entries: { id: string; due: string }[] = [];
    for (let i = 0; month <= thisMonth && i < 120; i++) {
      const due = dueDate(month, r.day_of_month);
      if (due <= todayStr && due >= r.starts_on) {
        entries.push({ id: await occurrenceId(r.id, month), due });
      }
      month = nextMonth(month);
    }
    if (!entries.length) continue;

    await db.transaction('rw', db.recurring, db.income, db.expenses, db.meta, async () => {
      const current = await db.recurring.get(r.id);
      if (!current || current.deleted_at || current.updated_at !== r.updated_at) return;
      for (const { id, due } of entries) {
        // Check and insert atomically across tabs. A deleted entry still counts.
        const table = isIncome ? db.income : db.expenses;
        if (await table.get(id)) continue;
        const t = new Date().toISOString();
        const row = {
          id, wallet_id: r.wallet_id ?? null, amount: r.amount, note: r.note, created_at: t, updated_at: t,
          deleted_at: null, dirty: 1 as const,
        };
        if (isIncome) await db.income.add({ ...row, received_on: due });
        else await db.expenses.add({ ...row, category_id: r.category_id, spent_on: due });
        created++;
      }
      const lastMonth = entries[entries.length - 1].due.slice(0, 7);
      await db.meta.put({ key: lastKey, value: `${r.starts_on}|${lastMonth}` });
    });
  }
  return created;
}
