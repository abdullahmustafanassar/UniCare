ARG NODE_IMAGE
FROM ${NODE_IMAGE}
WORKDIR /app
COPY --chown=node:node service.mjs .
USER node
CMD ["node","/app/service.mjs"]
