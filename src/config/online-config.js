// Shared game backend: configured once for every player of this published build.
// This is the Supabase publishable key, intentionally public for browser clients.
// Never replace it with sb_secret, service_role, or a database password.
export const ONLINE_CONFIG = Object.freeze({
  projectUrl: 'https://upukrvyqihgefjzipvnj.supabase.co',
  publishableKey: 'sb_publishable_V7L_XED20hfDME3nTeqWEA__IBIunkq'
});

export function isOnlineConfigured() {
  const key = String(ONLINE_CONFIG.publishableKey || '').trim();
  return Boolean(
    /^https:\/\//i.test(String(ONLINE_CONFIG.projectUrl || '').trim()) &&
    key.length >= 20 &&
    !/^sb_secret_/i.test(key) &&
    !/service_role/i.test(key)
  );
}
