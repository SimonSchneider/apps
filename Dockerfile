# Builds an app's server into an empty image: one static binary and nothing else.
# There's no operating system inside to keep patched. Rebuild to pick up a new Go
# release or newer root certificates. From this folder:
#
#   docker build -t parplan --build-arg APP=parplan .
#
# The build stages run on the machine's own architecture and cross-compile, so
# building for another platform (--platform linux/arm64) stays fast.

FROM --platform=$BUILDPLATFORM node:22-alpine AS web
ARG APP
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/$APP/package.json apps/$APP/
COPY web/platform web/platform
COPY server/package.json server/
RUN npm ci --ignore-scripts -w apps/$APP
COPY apps/$APP/web apps/$APP/web
RUN node web/platform/build.mjs apps/$APP

FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
ARG APP
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY internal internal
COPY apps/$APP apps/$APP
COPY --from=web /src/apps/$APP/web/dist apps/$APP/web/dist
# The binary has the app's name, and /app leads to it.
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/$APP ./apps/$APP/cmd/$APP \
    && ln -s $APP /out/app && mkdir /data

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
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
