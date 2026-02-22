export interface AppApiConfig {
  adminBaseUrl: string;
  chatWebhookUrl: string;
}

declare global {
  interface Window {
    __APP_API_CONFIG__?: Partial<AppApiConfig>;
  }
}

const DEFAULT_CONFIG: AppApiConfig = {
  adminBaseUrl: '/api/admin',
  chatWebhookUrl: '/n8n/webhook-test/chat'
};

const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, '');

const normalizeUrl = (value: string, fallback: string): string => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimTrailingSlash(trimmed);
};

const readBrowserOverrides = (): Partial<AppApiConfig> => {
  if (typeof window === 'undefined') return {};
  return window.__APP_API_CONFIG__ || {};
};

const browserOverrides = readBrowserOverrides();

export const API_ENDPOINTS: AppApiConfig = {
  adminBaseUrl: normalizeUrl(browserOverrides.adminBaseUrl || '', DEFAULT_CONFIG.adminBaseUrl),
  chatWebhookUrl: normalizeUrl(
    browserOverrides.chatWebhookUrl || '',
    DEFAULT_CONFIG.chatWebhookUrl
  )
};
