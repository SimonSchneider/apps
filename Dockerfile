# Builds an app's server into an empty image: Node, and one file with everything
# of the app. There's no operating system inside to keep patched. Rebuild to pick
# up a new release of Node. From this folder:
#
#   docker build -t parplan --build-arg APP=parplan .
#
# The file is the same on every platform, so building for another one
# (--platform linux/arm64) stays fast.

FROM --platform=$BUILDPLATFORM node:26-alpine AS build
ARG APP
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/$APP/package.json apps/$APP/
COPY web/platform web/platform
COPY server server
RUN npm ci --ignore-scripts -w apps/$APP -w server
COPY apps/$APP/web apps/$APP/web
COPY apps/$APP/server apps/$APP/server
RUN node web/platform/build.mjs apps/$APP && node server/build.mjs apps/$APP
# The command has the app's name, and /app leads to it.
RUN mkdir -p /out /data \
    && { echo '#!/usr/local/bin/node --disable-warning=ExperimentalWarning'; cat apps/$APP/dist/server.js; } > /out/$APP \
    && chmod +x /out/$APP && ln -s $APP /out/app

# The one for the platform that the image is for. Nothing runs in it here.
FROM node:26-alpine AS node

FROM scratch
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/libatomic.so.1 /usr/lib/
COPY --from=node /lib/ld-musl-*.so.1 /lib/
COPY --from=build /out/ /
# The database is in the current folder, unless a setting says otherwise. Mount a
# volume on it that user 65532 can write to.
COPY --from=build --chown=65532:65532 /data /data
WORKDIR /data
VOLUME /data
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=6s --start-period=5s CMD ["/app", "healthcheck"]
ENTRYPOINT ["/app"]
