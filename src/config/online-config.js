// One-time deployment configuration for the shared game backend.
// Players never enter these values in-game. The publishable key is public by design;
// NEVER put a Supabase secret/service_role key or database password here.
export const ONLINE_CONFIG = Object.freeze({
  projectUrl: '',
  publishableKey: ''
});

export function isOnlineConfigured() {
  return Boolean(
    /^https:\/\//i.test(String(ONLINE_CONFIG.projectUrl || '').trim()) &&
    String(ONLINE_CONFIG.publishableKey || '').trim().length >= 20 &&
    !/^sb_secret_/i.test(String(ONLINE_CONFIG.publishableKey || '').trim()) &&
    !/service_role/i.test(String(ONLINE_CONFIG.publishableKey || '').trim())
  );
}
