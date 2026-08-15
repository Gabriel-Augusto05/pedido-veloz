'use strict';

/**
 * Servico de Pedidos - Loja Veloz
 * Responsavel por criar e consultar pedidos.
 * Orquestra chamadas sincronas para Estoque (reserva) e Pagamentos (cobranca)
 * e publica o evento "PedidoCriado" de forma assincrona (fire-and-forget) no RabbitMQ
 * para consumidores futuros (ex.: notificacao, analytics) sem acoplar o caminho critico.
 */

const express = require('express');
const { Pool } = require('pg');
const axios = require('axios');
const amqp = require('amqplib');
const client = require('prom-client');

const SERVICE_NAME = 'pedidos-service';
const PORT = process.env.PORT || 3001;

// ---------- Logging estruturado (JSON logs -> stdout, principio 12-factor: logs como stream) ----------
function log(level, message, extra = {}) {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    service: SERVICE_NAME,
    level,
    message,
    ...extra
  }));
}

// ---------- Metricas Prometheus ----------
const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: 'pedidos_' });

const httpRequestDuration = new client.Histogram({
  name: 'pedidos_http_request_duration_seconds',
  help: 'Duracao das requisicoes HTTP em segundos',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2, 5]
});
const pedidosCriados = new client.Counter({
  name: 'pedidos_criados_total',
  help: 'Total de pedidos criados com sucesso'
});
const pedidosFalhados = new client.Counter({
  name: 'pedidos_falhados_total',
  help: 'Total de pedidos que falharam',
  labelNames: ['motivo']
});
register.registerMetric(httpRequestDuration);
register.registerMetric(pedidosCriados);
register.registerMetric(pedidosFalhados);

// ---------- Conexao com PostgreSQL ----------
const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'veloz',
  password: process.env.DB_PASSWORD || 'veloz',
  database: process.env.DB_NAME || 'pedidos_veloz',
  max: 10,
  idleTimeoutMillis: 30000
});

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pedidos (
      id SERIAL PRIMARY KEY,
      cliente_id VARCHAR(64) NOT NULL,
      item_id VARCHAR(64) NOT NULL,
      quantidade INTEGER NOT NULL CHECK (quantidade > 0),
      status VARCHAR(32) NOT NULL DEFAULT 'PENDENTE',
      valor_total NUMERIC(10,2),
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  log('info', 'Tabela pedidos verificada/criada com sucesso');
}

// ---------- RabbitMQ (mensageria opcional para eventos de dominio) ----------
let amqpChannel = null;
async function initAmqp() {
  const url = process.env.RABBITMQ_URL;
  if (!url) {
    log('warn', 'RABBITMQ_URL nao definido - eventos de dominio nao serao publicados (modo degradado)');
    return;
  }
  try {
    const conn = await amqp.connect(url);
    amqpChannel = await conn.createChannel();
    await amqpChannel.assertExchange('pedidos.eventos', 'topic', { durable: true });
    log('info', 'Conectado ao RabbitMQ e exchange pedidos.eventos declarada');
  } catch (err) {
    log('error', 'Falha ao conectar no RabbitMQ - seguindo sem mensageria', { error: err.message });
  }
}

function publicarEvento(routingKey, payload) {
  if (!amqpChannel) return;
  try {
    amqpChannel.publish(
      'pedidos.eventos',
      routingKey,
      Buffer.from(JSON.stringify(payload)),
      { contentType: 'application/json', persistent: true }
    );
    log('info', `Evento publicado: ${routingKey}`, { pedidoId: payload.id });
  } catch (err) {
    log('error', 'Falha ao publicar evento', { error: err.message });
  }
}

// ---------- App Express ----------
const app = express();
app.use(express.json());

// Middleware de metricas + correlacao (trace id simplificado propagado entre servicos)
app.use((req, res, next) => {
  req.traceId = req.headers['x-trace-id'] || `trace-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  res.setHeader('x-trace-id', req.traceId);
  const end = httpRequestDuration.startTimer();
  res.on('finish', () => {
    end({ method: req.method, route: req.route ? req.route.path : req.path, status_code: res.statusCode });
    log('info', 'requisicao processada', {
      traceId: req.traceId, method: req.method, path: req.path, status: res.statusCode
    });
  });
  next();
});

// Liveness: processo esta de pe
app.get('/health/live', (req, res) => res.status(200).json({ status: 'ok' }));

// Readiness: dependencias criticas (DB) estao respondendo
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

const ESTOQUE_URL = process.env.ESTOQUE_SERVICE_URL || 'http://estoque-service:3003';
const PAGAMENTOS_URL = process.env.PAGAMENTOS_SERVICE_URL || 'http://pagamentos-service:3002';

// Criar pedido: orquestra reserva de estoque -> cobranca -> persistencia -> evento
app.post('/pedidos', async (req, res) => {
  const { clienteId, itemId, quantidade, valorUnitario } = req.body;
  const headers = { headers: { 'x-trace-id': req.traceId } };

  if (!clienteId || !itemId || !quantidade || quantidade <= 0) {
    pedidosFalhados.inc({ motivo: 'payload_invalido' });
    return res.status(400).json({ erro: 'clienteId, itemId e quantidade (>0) sao obrigatorios' });
  }

  try {
    // 1) Reserva de estoque (chamada sincrona - garante consistencia antes de cobrar)
    await axios.post(`${ESTOQUE_URL}/estoque/reservar`, { itemId, quantidade }, headers);

    // 2) Cobranca (integracao externa simulada)
    const valorTotal = Number(valorUnitario || 10) * quantidade;
    const pagamento = await axios.post(`${PAGAMENTOS_URL}/pagamentos`, {
      clienteId, valor: valorTotal
    }, headers);

    if (pagamento.data.status !== 'APROVADO') {
      // Compensacao: libera o estoque reservado (padrao Saga simplificado)
      await axios.post(`${ESTOQUE_URL}/estoque/liberar`, { itemId, quantidade }, headers).catch(() => {});
      pedidosFalhados.inc({ motivo: 'pagamento_recusado' });
      return res.status(402).json({ erro: 'Pagamento recusado', detalhe: pagamento.data });
    }

    // 3) Persiste o pedido
    const result = await pool.query(
      `INSERT INTO pedidos (cliente_id, item_id, quantidade, status, valor_total)
       VALUES ($1, $2, $3, 'CONFIRMADO', $4) RETURNING *`,
      [clienteId, itemId, quantidade, valorTotal]
    );
    const pedido = result.rows[0];

    // 4) Publica evento de dominio (assincrono, nao bloqueia a resposta)
    publicarEvento('pedido.criado', { id: pedido.id, clienteId, itemId, quantidade, valorTotal, traceId: req.traceId });

    pedidosCriados.inc();
    return res.status(201).json(pedido);
  } catch (err) {
    pedidosFalhados.inc({ motivo: 'erro_interno' });
    log('error', 'Falha ao criar pedido', { error: err.message, traceId: req.traceId });
    return res.status(502).json({ erro: 'Falha ao processar pedido', detalhe: err.message });
  }
});

app.get('/pedidos', async (req, res) => {
  const result = await pool.query('SELECT * FROM pedidos ORDER BY criado_em DESC LIMIT 100');
  res.json(result.rows);
});

app.get('/pedidos/:id', async (req, res) => {
  const result = await pool.query('SELECT * FROM pedidos WHERE id = $1', [req.params.id]);
  if (result.rows.length === 0) return res.status(404).json({ erro: 'Pedido nao encontrado' });
  res.json(result.rows[0]);
});

async function start() {
  await initDb();
  await initAmqp();
  app.listen(PORT, () => log('info', `pedidos-service ouvindo na porta ${PORT}`));
}

// So inicia o servidor/DB/AMQP quando executado diretamente (node src/index.js).
// Quando importado por testes (require('./index')), apenas o app Express e exposto,
// permitindo testar rotas simples (ex.: /health/live) sem depender de Postgres/RabbitMQ.
if (require.main === module) {
  start().catch((err) => {
    log('error', 'Falha fatal ao iniciar o servico', { error: err.message });
    process.exit(1);
  });
}

module.exports = app;
