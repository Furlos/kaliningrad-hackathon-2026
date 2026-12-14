import type { ApiConfig } from '../types/procurement';
import type { ProcurementApi } from './contracts';
import { HttpProcurementApi } from './httpApi';
import { MockProcurementApi } from './mockApi';

const CONFIG_KEY = 'autosnab.api.config.v1';
export const initialApiConfig: ApiConfig = {
  mode: import.meta.env.VITE_API_MODE === 'mock' ? 'mock' : 'http',
  // Production uses same-origin HTTPS by default (for a Space/API reverse proxy).
  // Local development keeps the documented backend port.
  baseUrl: import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? `${window.location.origin}/api/v1` : 'http://127.0.0.1:8787/api/v1'),
};
export function readApiConfig(): ApiConfig {
  try {
    const stored = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}') as Partial<ApiConfig>;
    const config = { ...initialApiConfig, ...stored, mode: initialApiConfig.mode };
    // A cached localhost HTTP URL must not break the published HTTPS demo.
    if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
      try {
        if (new URL(config.baseUrl, window.location.href).protocol !== 'https:') config.baseUrl = initialApiConfig.baseUrl;
      } catch { config.baseUrl = initialApiConfig.baseUrl; }
    }
    return config;
  }
  catch { return initialApiConfig; }
}
export function writeApiConfig(config: ApiConfig) { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)); }
export function createApi(config: ApiConfig): ProcurementApi {
  return config.mode === 'http' ? new HttpProcurementApi(config) : new MockProcurementApi();
}

