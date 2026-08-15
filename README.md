# Pedidos Veloz — Entrega Contínua de uma Plataforma de Pedidos em Microsserviços

> Do Docker Compose ao Kubernetes, com observabilidade e CI/CD.
> Projeto acadêmico (UniFECAF) — Cloud DevOps: Orchestrating Containers and Microservices.

🎥 **Vídeo pitch:** `<COLE_AQUI_O_LINK_DO_YOUTUBE_APOS_GRAVAR>` (roteiro em `docs/video-pitch-script.md`)

---

## 1. Visão geral da arquitetura

```
                          ┌──────────────────────┐
                          │     API Gateway       │  :3000 (HTTP)
                          │  (roteamento + trace) │
                          └───────────┬───────────┘
              ┌─────────────────────┼─────────────────────┐
              ▼                     ▼                     ▼
   ┌───────────────────┐  ┌──────────────────┐  ┌──────────────────┐
   │  Pedidos Service    │  │ Pagamentos Service│  │  Estoque Service  │
   │  :3001              │  │  :3002 (mock ext.) │  │  :3003            │
   └─────────┬───────────┘  └────────────────────┘  └─────────┬────────┘
             │                                                 │
             ▼                                                 ▼
     ┌───────────────┐                                 ┌───────────────┐
     │   PostgreSQL    │◄────────────────────────────────┤   PostgreSQL   │
     │  (pedidos)      │                                 │  (estoque)      │
     └───────────────┘                                 └───────────────┘
             │
             ▼ (evento assíncrono "pedido.criado")
     ┌───────────────┐
     │    RabbitMQ     │  → consumidores futuros (notificação, analytics)
     └───────────────┘

  Observabilidade: Prometheus (métricas) + Grafana (dashboards) + Jaeger/OTel (tracing)
```

**Fluxo de criação de um pedido:** `API Gateway → Pedidos Service → (reserva no Estoque Service) → (cobrança no Pagamentos Service) → persiste no Postgres → publica evento no RabbitMQ`. Se o pagamento é recusado, o estoque reservado é liberado automaticamente (padrão *Saga* simplificado, compensação síncrona).

---

## 2. Como rodar localmente (Docker Compose)

Pré-requisitos: Docker e Docker Compose instalados.

```bash
# 1. Clone o repositório e entre na pasta
cd pedidos-veloz

# 2. Copie o arquivo de variáveis de ambiente
cp .env.example .env

# 3. Suba TODO o ambiente com um único comando
docker compose up --build
```

Isso sobe: `api-gateway`, `pedidos-service`, `pagamentos-service`, `estoque-service`, `postgres`, `rabbitmq`, `prometheus`, `grafana` e `jaeger`, todos na mesma rede Docker (`backend`), com healthchecks e dependências ordenadas (`depends_on: condition: service_healthy`).

### Endpoints disponíveis após o `up`

| Serviço | URL | Descrição |
|---|---|---|
| API Gateway | http://localhost:8080 | Ponto único de entrada |
| Criar pedido | `POST http://localhost:8080/pedidos` | body: `{"clienteId":"c1","itemId":"SKU-001","quantidade":2,"valorUnitario":50}` |
| Listar pedidos | `GET http://localhost:8080/pedidos` | |
| Estoque | `GET http://localhost:8080/estoque/estoque` | itens de demonstração já populados |
| RabbitMQ console | http://localhost:15672 | usuário/senha `guest`/`guest` |
| Prometheus | http://localhost:9090 | métricas cruas |
| Grafana | http://localhost:3300 | usuário/senha `admin`/`admin` (datasource Prometheus já provisionado) |
| Jaeger UI | http://localhost:16686 | backend de tracing distribuído pronto para receber spans OTLP |

### Teste rápido via curl

```bash
curl -X POST http://localhost:8080/pedidos \
  -H "Content-Type: application/json" \
  -d '{"clienteId":"cliente-1","itemId":"SKU-001","quantidade":2,"valorUnitario":49.9}'
```

Para derrubar o ambiente e limpar os volumes:

```bash
docker compose down -v
```

---

## 3. Conteinerização e versionamento de imagens

- Cada serviço tem um **Dockerfile multi-stage** (`deps` → `runtime`), gerando imagens finais baseadas em `node:20-alpine` (enxutas), **sem devDependencies**, **sem cache do npm**, rodando com **usuário não-root** dedicado (`app`) e com `HEALTHCHECK` nativo do Docker.
- Versionamento de imagens: tag = SHA do commit (`ghcr.io/<org>/<serviço>:<sha>`) + `latest` para a última build da `main`. O SHA é o identificador **imutável** usado no deploy (nunca se faz deploy usando `latest` em produção, para evitar drift entre o que está rodando e o que está no Git).
- Registry: **GitHub Container Registry (GHCR)**, autenticado no pipeline via `GITHUB_TOKEN` (sem credenciais fixas).

---

## 4. Kubernetes — Produção mínima (`k8s/`)

Organizado com **Kustomize** (`k8s/base` + overlays `k8s/overlays/dev` e `k8s/overlays/prod`):

- **Deployments** para os 4 serviços, com `RollingUpdate` (`maxSurge: 1`, `maxUnavailable: 0` — nunca fica sem pod saudável durante o deploy), `readinessProbe`/`livenessProbe`, `resources.requests/limits`.
- **StatefulSet** para o PostgreSQL (com `PersistentVolumeClaim`) e **Deployment** para o RabbitMQ.
- **ConfigMap** (`configmap.yaml`) para configuração não sensível e **Secret** (`secret.example.yaml`, apenas template) para credenciais — nunca versionadas em texto plano (ver seção 7).
- **HPA** (`hpa.yaml`) para `api-gateway`, `pedidos-service` e `estoque-service` (os que recebem o fluxo crítico no pico de tráfego).
- **NetworkPolicy** (`networkpolicy.yaml`) com `default-deny` + liberações explícitas.
- **Namespace** com **Pod Security Admission** no perfil `restricted`.
- Containers rodam com `runAsNonRoot`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true` e `capabilities.drop: [ALL]`.

### Aplicar no cluster

```bash
kubectl apply -k k8s/overlays/dev    # ambiente de desenvolvimento (1 réplica por serviço)
# ou
kubectl apply -k k8s/overlays/prod   # produção (réplicas maiores, HPA ativo)
```

> Requer um Secret real criado previamente (ver comentários em `k8s/base/secret.example.yaml`).

---

## 5. CI/CD (`.github/workflows/ci-cd.yml`)

Pipeline em **GitHub Actions** com 3 jobs encadeados:

1. **`lint-and-test`** (roda em toda PR e push): instala dependências, roda `npm test` e `npm audit` para cada serviço (matriz).
2. **`build-and-push`** (só em push para `main`, após os testes passarem): build multi-stage da imagem, **scan de vulnerabilidades com Trivy** (gate de segurança), publicação no GHCR com tag = SHA + `latest`.
3. **`deploy`** (ambiente `production` do GitHub, com **aprovação manual obrigatória**): atualiza as tags de imagem no overlay `prod` via `kustomize edit set image`, aplica com `kubectl apply -k`, aguarda `kubectl rollout status` e faz **rollback automático** (`kubectl rollout undo`) se o deploy falhar.

Segredos usados pelo pipeline (`GITHUB_TOKEN`, `KUBE_CONFIG_DATA`) ficam em **GitHub Actions Secrets**, nunca em arquivo versionado.

---

## 6. Estratégia de deploy, observabilidade e escala

### Deploy: Rolling Update
Optamos por **Rolling Update** nativo do Kubernetes (em vez de Blue-Green ou Canary) porque, para o MVP de 4 semanas, ele já elimina o problema central relatado (indisponibilidade durante deploy) com o menor custo de infraestrutura adicional — não exige um segundo ambiente completo (Blue-Green) nem um controlador extra de tráfego progressivo (Canary, ex.: Argo Rollouts/Flagger). O `maxUnavailable: 0` garante zero downtime. Como evolução recomendada para a rota crítica de checkout, o relatório técnico discute a migração futura para **Canary com Argo Rollouts**, permitindo liberar uma nova versão para uma fração pequena do tráfego antes do rollout completo.

### Escalabilidade: HPA por CPU
`api-gateway`, `pedidos-service` e `estoque-service` escalam automaticamente entre 2 e 10-12 réplicas quando a utilização média de CPU passa de 65%, cobrindo o pico de tráfego da campanha promocional. VPA foi avaliado, mas não adotado no MVP para evitar conflito de reconciliação com o HPA rodando na mesma métrica (ver justificativa completa no relatório técnico).

### Observabilidade
- **Métricas**: cada serviço expõe `/metrics` no formato Prometheus (latência por rota, contadores de negócio como `pedidos_criados_total`, `pagamentos_processados_total`). Prometheus faz scrape a cada 10s; Grafana já vem com o datasource provisionado.
- **Logs**: formato **JSON estruturado** em stdout (princípio 12-factor "logs como stream"), com campo `traceId` de correlação em todas as linhas — pronto para agregação em um backend central (ex.: Loki/ELK).
- **Tracing distribuído**: infraestrutura pronta no `docker-compose.yml` (Jaeger + configuração de referência do OpenTelemetry Collector em `observability/otel/`). O `traceId` já é gerado no `api-gateway` e propagado via header `x-trace-id` entre todos os serviços, permitindo correlacionar logs entre serviços hoje. A instrumentação automática com o SDK do OpenTelemetry (spans completos no Jaeger) é o próximo passo natural, documentado como estratégia **conceitual** pronta para ativação sem mudança de infraestrutura.

---

## 7. Segurança e gestão de configuração

- **ConfigMap** para dados não sensíveis; **Secret** para credenciais, nunca commitado com valores reais (`secret.example.yaml` é só um template).
- Em produção real, a recomendação (justificada no relatório técnico) é usar **External Secrets Operator** integrado a um cofre gerenciado (AWS Secrets Manager / HashiCorp Vault) ou **Sealed Secrets**, permitindo GitOps sem expor segredos em texto plano no Git.
- **Pod Security Admission (restricted)** no namespace + `securityContext` restritivo em todos os containers.
- **NetworkPolicy** `default-deny` com liberações explícitas por serviço.
- Imagens escaneadas por vulnerabilidades (Trivy) antes de qualquer publicação.

---

## 8. Infraestrutura como Código (`terraform/`)

Esqueleto de Terraform (conforme escopo do desafio) que provisiona **VPC** e **cluster EKS gerenciado**, organizado em módulos (`modules/vpc`, `modules/eks`), com backend remoto (S3 + DynamoDB lock) e variáveis parametrizáveis por ambiente. Cada módulo traz, comentado, o caminho recomendado usando os módulos oficiais da comunidade (`terraform-aws-modules`), com um recurso mínimo funcional como placeholder para o esqueleto ser plan-ável de forma independente. Justificativa completa das escolhas no relatório técnico.

```bash
cd terraform
terraform init -backend-config="bucket=<seu-bucket>" -backend-config="region=sa-east-1" -backend-config="dynamodb_table=pedidos-veloz-tf-locks"
terraform plan
```

---

## 9. Estrutura do repositório

```
pedidos-veloz/
├── docker-compose.yml
├── .env.example
├── services/
│   ├── api-gateway/
│   ├── pedidos-service/
│   ├── pagamentos-service/
│   └── estoque-service/
├── k8s/
│   ├── base/
│   └── overlays/{dev,prod}/
├── .github/workflows/ci-cd.yml
├── terraform/
│   ├── main.tf, variables.tf, outputs.tf, providers.tf
│   └── modules/{vpc,eks}/
├── observability/
│   ├── prometheus/prometheus.yml
│   ├── grafana/datasource.yml
│   └── otel/otel-collector-config.yaml
└── docs/
    ├── relatorio-teorico.pdf
    ├── relatorio-pratico.pdf
    └── video-pitch-script.md
```

---

## 10. Referência de mercado utilizada na pesquisa

- **Zalando (case oficial no kubernetes.io)** — empresa de e-commerce que migrou de um datacenter monolítico para microsserviços em Kubernetes justamente para resolver o mesmo problema da Loja Veloz (autonomia de times e velocidade de entrega): https://kubernetes.io/case-studies/zalando/
- **Google Cloud "Online Boutique" (microservices-demo)** — aplicação de referência open-source com arquitetura de e-commerce em microsserviços, usada como inspiração de organização de serviços: https://github.com/GoogleCloudPlatform/microservices-demo

Detalhamento e aprendizados aplicados ao projeto estão no relatório técnico (`docs/relatorio-teorico.pdf`, seção 3).
