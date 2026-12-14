import { AIProvider } from './provider.mjs';
import { parseRequestRules } from '../request-parser.mjs';

export class RulesProvider extends AIProvider {
  async extract(request) {
    return parseRequestRules(request);
  }
}
