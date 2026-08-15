# ---------- Stage 1: build/deps ----------
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

# ---------- Stage 2: runtime (imagem enxuta, final) ----------
FROM node:20-alpine AS runtime
ENV NODE_ENV=production

# Cria usuario nao-root dedicado (boa pratica de seguranca de contêiner)
RUN addgroup -S app && adduser -S app -G app

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

# Reduz superficie de ataque: apenas arquivos necessarios, sem devDependencies, sem cache do npm
USER app

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3001/health/live', r => process.exit(r.statusCode===200?0:1)).on('error', () => process.exit(1))"

CMD ["node", "src/index.js"]
