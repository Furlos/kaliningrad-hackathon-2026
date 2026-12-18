import { get } from 'node:https';

// Public inventory only. No bearer token, redirects or user input.
export function checkCloudModel(model, apiKey) {
  return new Promise(resolve => {
    let phase = 'dns';
    const request = get('https://foundation-models.api.cloud.ru/v1/models', {
      family: 4, agent: false,
      ...(typeof apiKey === 'string' && apiKey ? { headers: { authorization: 'Bearer ' + apiKey } } : {}),
      signal: AbortSignal.timeout(8000)
    }, response => {
      phase = 'body';
      if (response.statusCode !== 200) {
        resolve('http_' + response.statusCode);
        response.destroy();
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('error', () => resolve('body_error'));
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 4194304) { resolve('oversize'); response.destroy(); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const data = JSON.parse(Buffer.concat(chunks).toString()).data;
          resolve(data.some(item => item.id === model) ? 'available' : 'model_missing');
        } catch { resolve('invalid_inventory'); }
      });
    });
    request.on('socket', socket => {
      socket.once('lookup', error => { if (!error) phase = 'tcp'; });
      socket.once('connect', () => { phase = 'tls'; });
      socket.once('secureConnect', () => { phase = 'headers'; });
    });
    request.on('error', error => resolve(phase + (error.name === 'AbortError' ? '_timeout' : '_error')));
  });
}
