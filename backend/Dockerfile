# Built from the repo root so pnpm can see the workspace.
FROM node:24-slim
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY backend/package.json backend/
RUN pnpm install --filter @phronesis/backend --frozen-lockfile
COPY backend backend
WORKDIR /repo/backend
EXPOSE 4000
CMD ["pnpm", "start"]
