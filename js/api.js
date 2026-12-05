import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { testListForAI } from './catalog.js';

export const supa = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

export async function signIn() {
  const redirectTo = location.origin + location.pathname;
  const { error } = await supa.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, queryParams: { prompt: 'select_account' } } });
  if (error) throw error;
}

export const signOut = () => supa.auth.signOut();

// Is this Google account on the family list? Cached so the app opens offline.
export async function checkAccess(email) {
  const cacheKey = 'ht.access.' + email;
  try {
    const { data, error } = await supa.from('allowed_emails').select('email,is_admin').eq('email', email.toLowerCase()).maybeSingle();
    if (error) throw error;
    const res = { allowed: !!data, admin: !!data?.is_admin };
    localStorage.setItem(cacheKey, JSON.stringify(res));
    return res;
  } catch (e) {
    const cached = localStorage.getItem(cacheKey);
    if (cached) return { ...JSON.parse(cached), offline: true };
    throw e;
  }
}

export async function extractReport(files) {
  const { data, error } = await supa.functions.invoke('extract-report', { body: { files, known_tests: testListForAI() } });
  if (error) {
    let msg = error.message;
    try { const body = await error.context?.json?.(); if (body?.error) msg = body.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return data;
}

// --- Family access list (admins only; enforced by database rules) ---
export const access = {
  list: () => supa.from('allowed_emails').select('*').order('added_at'),
  add: (email, display_name, is_admin) => supa.from('allowed_emails').insert({ email: email.trim().toLowerCase(), display_name, is_admin }),
  remove: email => supa.from('allowed_emails').delete().eq('email', email),
  usage: () => supa.from('usage_log').select('email,created_at').gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString()),
};
