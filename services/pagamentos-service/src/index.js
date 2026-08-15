'use strict';

/**
 * Servico de Pagamentos - Loja Veloz
 * Simula a integracao com um gateway de pagamento externo (ex.: Stripe/PagSeguro).
 * A "credencial" do gateway vem de variavel de ambiente/Secret (nunca hardcoded).
 */

const express = require('express');
const client = require('prom-client');

const SERVICE_NAME = 'pagamentos-service';
const PORT = process.env.PORT || 3002;
const GATEWAY_API_KEY = process.env.PAYMENT_GATEWAY_API_KEY || 'chave-nao-configurada';
const TAXA_RECUSA = Number(process.env.PAYMENT_DECLINE_RATE || 0.1); // 10% de recusa simulada

function log(level, message, extra = {}) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: SERVICE_NAME, level, message, ...extra }));
}

const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: 'pagamentos_' });
const pagamentosProcessados = new client.Counter({ name: 'pagamentos_processados_total', help: 'Total de pagamentos processados', labelNames: ['status'] });
const latenciaGateway = new client.Histogram({ name: 'pagamentos_gateway_latencia_segundos', help: 'Latencia simulada do gateway externo', buckets: [0.05, 0.1, 0.2, 0.5, 1] });
register.registerMetric(pagamentosProcessados);
register.registerMetric(latenciaGateway);

const app = express();
app.use(express.json());

app.use((req, res, next) => {
  const traceId = req.headers['x-trace-id'] || 'sem-trace';
  res.on('finish', () => log('info', 'requisicao processada', { traceId, method: req.method, path: req.path, status: res.statusCode }));
  next();
});

app.get('/health/live', (req, res) => res.status(200).json({ status: 'ok' }));
app.get('/health/ready', (req, res) => res.status(200).json({ status: 'ready' }));
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

app.post('/pagamentos', async (req, res) => {
  const { clienteId, valor } = req.body;
  if (!clienteId || !valor) return res.status(400).json({ erro: 'clienteId e valor sao obrigatorios' });

  const end = latenciaGateway.startTimer();
  // Simula latencia de rede com um gateway externo real
  const latenciaMs = 80 + Math.random() * 250;
  await sleep(latenciaMs);
  end();

  const aprovado = Math.random() > TAXA_RECUSA;
  const status = aprovado ? 'APROVADO' : 'RECUSADO';
  pagamentosProcessados.inc({ status });

  log('info', 'pagamento processado via gateway externo (simulado)', {
    clienteId, valor, status, gatewayKeyPresente: GATEWAY_API_KEY !== 'chave-nao-configurada'
  });

  res.status(aprovado ? 200 : 402).json({
    status,
    transacaoId: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    valor
  });
});

app.listen(PORT, () => log('info', `pagamentos-service ouvindo na porta ${PORT}`));
