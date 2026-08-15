'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const app = require('../index.js');

// Teste de fumaca (smoke test) executado no job "lint-and-test" do pipeline de CI/CD.
// Sobe o app Express em uma porta efemera e valida que /health/live responde 200,
// sem depender de Postgres/RabbitMQ (que nao existem no runner do CI).
test('GET /health/live retorna status ok', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  const body = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/health/live`, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
    }).on('error', reject);
  });

  assert.strictEqual(body.status, 200);
  assert.strictEqual(body.data.status, 'ok');

  server.close();
});
