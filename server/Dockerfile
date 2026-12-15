# The signalling server: Node and three packages, nothing else.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY index.mjs ./
USER node
EXPOSE 8080
CMD ["node", "index.mjs"]
