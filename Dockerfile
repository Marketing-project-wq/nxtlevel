FROM node:24-alpine
WORKDIR /app
ENV PORT=8080 NODE_ENV=production
COPY package.json ./
COPY src ./src
COPY public ./public
CMD ["node", "src/server.js"]
