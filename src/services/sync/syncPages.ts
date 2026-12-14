import type { SupabaseClient } from '@supabase/supabase-js';

const PAGE_SIZE = 1000;

export async function* syncPages(client: SupabaseClient, table: string, since: string, userId: string, signal?: AbortSignal) {
    // Replay the saved timestamp inclusively on each run. Within a run, use
    // the unique ID to advance through imports with identical timestamps.
    let last: { updated_at: string; id: string } | undefined;
    for (;;) {
        const source = client.from(table);
        const query = (table === 'receipts' ? source.select('id,updated_at,deleted_at') : source.select('*'))
            .eq('user_id', userId)
            .order('updated_at').order('id').limit(PAGE_SIZE);
        if (signal) query.abortSignal(signal);
        if (last) {
            query.or(
                `updated_at.gt.${last.updated_at},and(updated_at.eq.${last.updated_at},id.gt.${last.id})`
            );
        } else {
            query.gte('updated_at', since);
        }
        const { data, error } = await query;
        if (error) throw error;
        if (!data?.length) return;
        yield data;
        if (data.length < PAGE_SIZE) return;
        last = data[data.length - 1];
    }
}
