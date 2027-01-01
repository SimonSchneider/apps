# What every app's Makefile includes. The app is the folder that it's in.
APP := $(notdir $(CURDIR))
# The start of its settings: MY_APP for my-app.
SETTINGS := $(shell echo '$(APP)' | tr 'a-z-' 'A-Z_')

BIN := ../../node_modules/.bin
# The packages of all apps are at the top of the repository.
MODULES := ../../node_modules/.package-lock.json
# The small app that the tests of the shared server run against.
TESTED := ../../tests/server/app

.PHONY: all build web check test e2e e2e-worker dev dev-login image

all: check test build

$(MODULES): ../../package-lock.json
	cd ../.. && npm ci
	touch $(MODULES)

# The server, with the web app and the migrations inside: dist/server.js for
# Node, Bun or Deno, and dist/worker.js for Cloudflare Workers.
build: web
	node ../../server/build.mjs .

web: $(MODULES)
	node ../../web/platform/build.mjs .

check: $(MODULES)
	$(BIN)/tsc -p web
	$(BIN)/tsc -p server
	$(BIN)/tsc -p e2e
	$(BIN)/tsc -p ../../tests/server
	$(BIN)/tsc -p ../../tests/app
	$(BIN)/tsc -p ../../server
	$(BIN)/tsc -p ../../web/platform
	$(BIN)/tsc -p ../../web/platform/tsconfig.sw.json

test: $(MODULES)
	node --test 'web/test/*.test.ts' 'server/test/*.test.ts' '../../web/platform/test/*.test.ts' '../../server/test/*.test.ts'
	node $(TESTED)/build.mjs
	node --test '../../tests/server/*.test.ts' '../../tests/app/*.test.ts'

# Browser tests against the real server. The first time, get a browser with
# `npx playwright install chromium`.
e2e: build
	$(BIN)/playwright test -c e2e

# The same tests in Cloudflare's own runtime, which runs locally, and those of
# the shared server.
e2e-worker: build
	node $(TESTED)/build.mjs
	E2E_WORKER=1 node --test '../../tests/server/*.test.ts'
	E2E_WORKER=1 $(BIN)/playwright test -c e2e

# The app on http://localhost:8080. Run `make dev-login` next to it.
dev: build
	$(SETTINGS)_URL=http://localhost:8080 $(SETTINGS)_ADDR=localhost:8080 \
	$(SETTINGS)_OIDC_ISSUER=http://127.0.0.1:9096 $(SETTINGS)_OIDC_CLIENT_ID=$(APP) $(SETTINGS)_OIDC_CLIENT_SECRET=dev-secret \
	node dist/server.js

# A login provider that lets you in under any name.
dev-login:
	node ../../tools/dev-login.ts $(APP)

image:
	docker build -t $(APP) --build-arg APP=$(APP) ../..
