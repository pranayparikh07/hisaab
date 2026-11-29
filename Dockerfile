FROM node:24-alpine AS build
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package*.json ./
COPY client/package*.json ./client/
COPY server/package*.json ./server/
RUN npm ci
COPY client ./client
COPY server ./server
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache sqlite-libs libstdc++
COPY package*.json ./
COPY client/package*.json ./client/
COPY server/package*.json ./server/
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/client/dist ./client/dist
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/package.json ./server/package.json
EXPOSE 3001
ENV NODE_ENV=production PORT=3001 DATABASE_PATH=/tmp/bolohisab.db BOLOHISAB_CONTAINER=1
CMD ["node","server/dist/index.js"]
