# All apps in one image, which runs those that have an address. Rebuild to pick
# up new releases of workerd and Node. From the folder above:
#
#   docker build -t apps -f workerd/Dockerfile .
#
# workerd does the work. Node only makes its config, the backups and the health
# checks, and doesn't stay around.

FROM node:26-slim AS build
WORKDIR /srv
COPY . .
RUN npm ci --ignore-scripts
RUN for app in apps/*/; do node web/platform/build.mjs "$app" && node server/build.mjs "$app" || exit 1; done
RUN mkdir -p /out/srv /out/usr/local/bin /out/etc/ssl/certs /data \
    && cp -r --parents workerd/apps workerd/*.mjs workerd/*.js apps/*/server/wrangler.jsonc apps/*/dist/worker.js /out/srv \
    && cp node_modules/@cloudflare/workerd-linux-*/bin/workerd /out/usr/local/bin/ \
    && ln -s /srv/workerd/apps /out/usr/local/bin/apps
# Whom to trust on the internet. Node has that list built in, and workerd reads it from here.
RUN node -p 'require("node:tls").rootCertificates.join("\n")' > /out/etc/ssl/certs/ca-certificates.crt

FROM node:26-slim
COPY --from=build /out/ /
# Mount a volume on it that user 65532 can write to.
COPY --from=build --chown=65532:65532 /data /data
ENV APPS_DATA=/data
WORKDIR /data
VOLUME /data
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=6s --start-period=5s CMD ["apps", "healthcheck"]
ENTRYPOINT ["apps"]
