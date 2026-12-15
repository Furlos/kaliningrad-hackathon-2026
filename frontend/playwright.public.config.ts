import {defineConfig} from '@playwright/test';
import base from './playwright.config';
export default defineConfig({...base,timeout:150000,expect:{timeout:35000},workers:1,fullyParallel:false,retries:0});
