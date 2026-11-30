FROM node:26.13.1-slim AS build

RUN npm install -g corepack@0.36.0 && corepack enable

WORKDIR /app

# Install dependencies
COPY package.json yarn.lock .yarnrc.yml ./
RUN yarn install --immutable

# Copy source code and build
COPY . .
RUN yarn build

FROM node:26.13.1-slim AS production

RUN npm install -g corepack@0.36.0 && corepack enable

ENV NODE_ENV=production

USER node
WORKDIR /app

# Install only production dependencies
COPY --chown=node:node package.json yarn.lock .yarnrc.yml ./
RUN yarn workspaces focus --production && yarn cache clean --all

# Copy compiled files from build stage
COPY --from=build --chown=node:node /app/dist ./dist

CMD ["node", "dist/server.js"]
