'use strict';

/**
 * API Gateway - Loja Veloz
 * Ponto unico de entrada HTTP. Roteia para os microsservicos internos,
 * injeta um trace id de correlacao quando ausente e expoe metricas agregadas.
 */

const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const client = require('prom-client');

const SERVICE_NAME = 'api-gateway';
const PORT = process.env.PORT || 3000;

const PEDIDOS_URL = process.env.PEDIDOS_SERVICE_URL || 'http://pedidos-service:3001';
const PAGAMENTOS_URL = process.env.PAGAMENTOS_SERVICE_URL || 'http://pagamentos-service:3002';
const ESTOQUE_URL = process.env.ESTOQUE_SERVICE_URL || 'http://estoque-service:3003';

function log(level, message, extra = {}) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: SERVICE_NAME, level, message, ...extra }));
}

const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: 'gateway_' });
const requestsTotal = new client.Counter({ name: 'gateway_requests_total', help: 'Total de requisicoes recebidas', labelNames: ['rota'] });
register.registerMetric(requestsTotal);

const app = express();

app.use((req, res, next) => {
  if (!req.headers['x-trace-id']) {
    req.headers['x-trace-id'] = `trace-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
  res.on('finish', () => log('info', 'requisicao roteada', {
    traceId: req.headers['x-trace-id'], method: req.method, path: req.path, status: res.statusCode
  }));
  next();
});

app.get('/health/live', (req, res) => res.status(200).json({ status: 'ok' }));
app.get('/health/ready', (req, res) => res.status(200).json({ status: 'ready' }));
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

app.use('/pedidos', (req, res, next) => { requestsTotal.inc({ rota: 'pedidos' }); next(); },
  createProxyMiddleware({ target: PEDIDOS_URL, changeOrigin: true }));

app.use('/pagamentos', (req, res, next) => { requestsTotal.inc({ rota: 'pagamentos' }); next(); },
  createProxyMiddleware({ target: PAGAMENTOS_URL, changeOrigin: true }));

app.use('/estoque', (req, res, next) => { requestsTotal.inc({ rota: 'estoque' }); next(); },
  createProxyMiddleware({ target: ESTOQUE_URL, changeOrigin: true }));

app.listen(PORT, () => log('info', `api-gateway ouvindo na porta ${PORT}`));
