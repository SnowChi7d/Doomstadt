FROM node:22-slim
WORKDIR /app
COPY package.json server.js catalog.json ./
COPY lib ./lib
COPY public ./public
ENV PORT=3000 DATA_DIR=/data TRUST_PROXY=1
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
