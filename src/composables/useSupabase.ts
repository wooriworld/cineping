import { supabase } from 'src/supabase';

export function useSupabase() {
  async function getAll<T>(tableName: string): Promise<T[]> {
    const { data, error } = await supabase.from(tableName).select('*');
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  }

  async function getWhere<T>(
    tableName: string,
    field: string,
    value: string,
    limit = 1000,
  ): Promise<T[]> {
    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .eq(field, value)
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  }

  async function remove(tableName: string, id: string): Promise<void> {
    const { error } = await supabase.from(tableName).delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  return { getAll, getWhere, remove };
}
