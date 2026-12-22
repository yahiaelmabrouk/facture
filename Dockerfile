# One image for both parts: runs the pipeline on /app/invoices, then serves the review page.
# Usage: docker compose up --build   (see compose.yaml)
FROM node:22-slim

WORKDIR /app
RUN chown node:node /app
USER node

# Dependencies first, so a code change doesn't reinstall them.
COPY --chown=node:node pipeline/package.json pipeline/package-lock.json pipeline/
COPY --chown=node:node web/package.json web/package-lock.json web/
RUN npm ci --prefix pipeline && npm ci --prefix web

# The web app imports the pipeline's Zod schema, so it is built with both folders present.
COPY --chown=node:node pipeline pipeline
COPY --chown=node:node web web
RUN npm run build --prefix web

COPY --chown=node:node docker/start.sh docker/start.sh

EXPOSE 4173
CMD ["sh", "docker/start.sh"]
