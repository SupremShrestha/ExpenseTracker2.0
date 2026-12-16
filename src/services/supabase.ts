import { android } from "../mobile/android";
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  android ? { auth: { flowType: "pkce", detectSessionInUrl: false } } : {}
);