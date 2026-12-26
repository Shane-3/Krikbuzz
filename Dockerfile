# The page is built first, in a stage of its own, so the build tools are not in the final image.
FROM node:26-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY web/ web/
RUN npm run build

# The app: page, API, WebSocket and live match in one process. Built on the server, so it matches its processor.
FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app

# Packages first, so a change to the code does not install them again.
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
# Not the packages of the page: Vite has already put what it needs into the files below.
RUN npm ci --omit=dev --no-audit --no-fund -w server -w shared

COPY shared/ shared/
COPY server/ server/
COPY --from=web /app/web/dist web/dist

USER node
EXPOSE 3000
# node itself is process 1, so the stop signal reaches it. Through npm it would not, and the lock would not be handed over.
CMD ["node", "--import", "tsx", "server/src/main.ts"]
