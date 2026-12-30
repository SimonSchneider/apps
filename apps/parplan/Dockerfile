# Needs the top of the repository as its context, as that's where go.mod is:
#
#   docker build -t parplan -f apps/parplan/Dockerfile .

FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/parplan/package.json apps/parplan/
COPY web/platform web/platform
RUN npm ci --ignore-scripts -w apps/parplan
COPY apps/parplan/web apps/parplan/web
RUN node web/platform/build.mjs apps/parplan

FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/apps/parplan/web/dist apps/parplan/web/dist
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/parplan ./apps/parplan/cmd/parplan \
    && mkdir /out/data

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/parplan /parplan
COPY --from=build --chown=65532:65532 /out/data /data
USER 65532:65532
ENV PARPLAN_DB=/data/parplan.db
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=6s --start-period=5s CMD ["/parplan", "healthcheck"]
ENTRYPOINT ["/parplan"]
