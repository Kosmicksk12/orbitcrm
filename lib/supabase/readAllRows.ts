import type { PostgrestError } from "@supabase/supabase-js";

const PAGE_SIZE = 500;

export async function readAllRows<Row>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: PostgrestError | null }>
): Promise<{ data: Row[] | null; error: PostgrestError | null }> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    if (data) rows.push(...data);
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
}
