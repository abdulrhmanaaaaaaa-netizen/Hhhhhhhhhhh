FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node . .
USER node
EXPOSE 3000
CMD ["node", "dev-server.mjs"]
