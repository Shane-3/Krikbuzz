# The app: API, WebSocket and live match in one process. Built on the server, so it matches its processor.
FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app

# Packages first, so a change to the code does not install them again.
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
RUN npm ci --omit=dev --no-audit --no-fund

COPY shared/ shared/
COPY server/ server/

USER node
EXPOSE 3000
# node itself is process 1, so the stop signal reaches it. Through npm it would not, and the lock would not be handed over.
CMD ["node", "--import", "tsx", "server/src/main.ts"]
