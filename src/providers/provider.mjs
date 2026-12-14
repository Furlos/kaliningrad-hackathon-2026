export class AIProvider {
  async extract(_request) {
    throw new Error('AIProvider.extract() is abstract');
  }
}
