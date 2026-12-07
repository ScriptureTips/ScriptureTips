# PDF worker (apps/pdf-worker, book-designer.md §9): Node, Typst and the fonts, in a container of
# its own, never in the API's or the web app's. Built from the repository root. In development the
# `dev` stage runs the workspace's code (compose.yaml); the last stage is the production image:
#   docker build -f infra/docker/pdf-worker/Dockerfile -t scripturetips-pdf-worker .
# Workspace packages run from their TypeScript source, at their own paths (outside node_modules,
# where Node won't strip types), as in the API's image.
FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS runtime

# poppler-utils counts a PDF's pages for the cover's spine; libvips-tools cuts placed pictures down
# to what their pages show (apps/pdf-worker/src/crop.ts).
ARG TYPST_VERSION=0.15.1
ARG TYPST_SHA256=a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl xz-utils unzip poppler-utils libvips-tools \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL -o /tmp/typst.tar.xz \
    "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-x86_64-unknown-linux-musl.tar.xz" \
  && echo "${TYPST_SHA256}  /tmp/typst.tar.xz" | sha256sum -c - \
  && tar -xJf /tmp/typst.tar.xz -C /tmp \
  && install -m 0755 /tmp/typst-x86_64-unknown-linux-musl/typst /usr/local/bin/typst \
  && rm -rf /tmp/typst*

# The fonts, as recorded in docs/license-evidence (gentium, ezra-sil): same files, same hashes.
RUN mkdir -p /fonts \
  && curl -fsSL -o /tmp/gentium.zip \
    https://github.com/silnrsi/font-gentium/releases/download/v7.000/Gentium-7.000.zip \
  && echo "313e64963ba27851356060a725d36ce01680e5c5c63f46e4b40f15741c043e21  /tmp/gentium.zip" | sha256sum -c - \
  && curl -fsSL -o /tmp/ezra.zip https://software.sil.org/downloads/r/ezra/EzraSIL-2.51.zip \
  && echo "f16bcb3ec4473ac6a9f138ee0dbde7cc2f835e93a90cbe8649b3f32677760cc1  /tmp/ezra.zip" | sha256sum -c - \
  && unzip -j -q /tmp/gentium.zip "*.ttf" -d /fonts \
  && unzip -j -q /tmp/ezra.zip "*.ttf" -d /fonts \
  && chmod -R a+rX /fonts \
  && rm /tmp/*.zip

ENV FONT_PATH=/fonts

# Development: the workspace is mounted at /workspace.
FROM runtime AS dev
USER node
WORKDIR /workspace

# Only the worker's runtime dependencies, linked as in the workspace.
FROM runtime AS deps
RUN npm install -g pnpm@12.15.0
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --prod --filter "@scripturetips/pdf-worker..."

FROM runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=deps /repo/package.json /repo/pnpm-workspace.yaml ./
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=deps /repo/packages ./packages
COPY --from=deps /repo/apps/pdf-worker ./apps/pdf-worker
USER node
WORKDIR /repo/apps/pdf-worker
CMD ["node", "src/main.ts"]
