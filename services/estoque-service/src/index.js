'use strict';

/**
 * Servico de Estoque - Loja Veloz
 * Responsavel por reservar e dar baixa em itens de estoque.
 */

const express = require('express');
const { Pool } = require('pg');
const client = require('prom-client');

const SERVICE_NAME = 'estoque-service';
const PORT = process.env.PORT || 3003;

function log(level, message, extra = {}) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: SERVICE_NAME, level, message, ...extra }));
}

const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: 'estoque_' });
const reservasTotal = new client.Counter({ name: 'estoque_reservas_total', help: 'Total de reservas de estoque', labelNames: ['resultado'] });
register.registerMetric(reservasTotal);

const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'veloz',
  password: process.env.DB_PASSWORD || 'veloz',
  database: process.env.DB_NAME || 'pedidos_veloz',
  max: 10
});

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS estoque (
      item_id VARCHAR(64) PRIMARY KEY,
      quantidade_disponivel INTEGER NOT NULL DEFAULT 0
    );
  `);
  // Seed inicial (idempotente) para permitir demo funcional
  await pool.query(`
    INSERT INTO estoque (item_id, quantidade_disponivel) VALUES
      ('SKU-001', 100), ('SKU-002', 50), ('SKU-003', 200)
    ON CONFLICT (item_id) DO NOTHING;
  `);
  log('info', 'Tabela estoque verificada/criada e populada com dados de demonstracao');
}

const app = express();
app.use(express.json());

app.use((req, res, next) => {
  const traceId = req.headers['x-trace-id'] || 'sem-trace';
  res.on('finish', () => log('info', 'requisicao processada', { traceId, method: req.method, path: req.path, status: res.statusCode }));
  next();
});

app.get('/health/live', (req, res) => res.status(200).json({ status: 'ok' }));
app.get('/health/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'not-ready', error: err.message });
  }
});
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

app.post('/estoque/reservar', async (req, res) => {
  const { itemId, quantidade } = req.body;
  if (!itemId || !quantidade) return res.status(400).json({ erro: 'itemId e quantidade sao obrigatorios' });

  const result = await pool.query(
    `UPDATE estoque SET quantidade_disponivel = quantidade_disponivel - $1
     WHERE item_id = $2 AND quantidade_disponivel >= $1
     RETURNING *`,
    [quantidade, itemId]
  );

  if (result.rows.length === 0) {
    reservasTotal.inc({ resultado: 'sem_estoque' });
    return res.status(409).json({ erro: 'Estoque insuficiente para o item', itemId });
  }
  reservasTotal.inc({ resultado: 'sucesso' });
  res.json({ status: 'RESERVADO', estoque: result.rows[0] });
});

app.post('/estoque/liberar', async (req, res) => {
  const { itemId, quantidade } = req.body;
  await pool.query(
    `UPDATE estoque SET quantidade_disponivel = quantidade_disponivel + $1 WHERE item_id = $2`,
    [quantidade, itemId]
  );
  res.json({ status: 'LIBERADO' });
});

app.get('/estoque', async (req, res) => {
  const result = await pool.query('SELECT * FROM estoque ORDER BY item_id');
  res.json(result.rows);
});

async function start() {
  await initDb();
  app.listen(PORT, () => log('info', `estoque-service ouvindo na porta ${PORT}`));
}

start().catch((err) => { log('error', 'Falha fatal ao iniciar', { error: err.message }); process.exit(1); });
