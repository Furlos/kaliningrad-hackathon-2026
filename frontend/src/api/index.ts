import type { ApiConfig } from '../types/procurement';
import type { ProcurementApi } from './contracts';
import { HttpProcurementApi } from './httpApi';
import { MockProcurementApi } from './mockApi';

const CONFIG_KEY = 'autosnab.api.config.v1';
export const initialApiConfig: ApiConfig = {
  mode: import.meta.env.VITE_API_MODE === 'mock' ? 'mock' : 'http',
  baseUrl: import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8787/api/v1',
};
export function readApiConfig(): ApiConfig {
  try { return { ...initialApiConfig, ...JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}') }; }
  catch { return initialApiConfig; }
}
export function writeApiConfig(config: ApiConfig) { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)); }
export function createApi(config: ApiConfig): ProcurementApi {
  return config.mode === 'http' ? new HttpProcurementApi(config) : new MockProcurementApi();
}

