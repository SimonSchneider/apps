# What every app's Makefile includes. The app is the folder that it's in.
APP := $(notdir $(CURDIR))
# The start of its settings: MY_APP for my-app.
SETTINGS := $(shell echo '$(APP)' | tr 'a-z-' 'A-Z_')

BIN := ../../node_modules/.bin
# The packages of all apps are at the top of the repository.
MODULES := ../../node_modules/.package-lock.json
SHARED := ../../internal/... ../../tools/... ../../tests/...
GOFILES := cmd internal web/*.go ../../internal ../../tools ../../tests
WASM := GOOS=js GOARCH=wasm
# The small app that the tests of the shared server run against.
TESTED := ../../tests/server/app

# The app's part of the TypeScript server, in apps that have one.
TS := $(wildcard server/app.ts)
# The Go server for Cloudflare, until the app moves to the TypeScript one.
GO_WORKER := $(wildcard cloudflare/wrangler.jsonc)
TS_TESTS := $(wildcard server/test/*.test.ts)

.PHONY: all build-ts build web worker generate check test e2e e2e-worker dev dev-login image

all: check test build

$(MODULES): ../../package-lock.json
	cd ../.. && npm ci
	touch $(MODULES)

# One binary with the web app inside.
build: web
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/$(APP) ./cmd/$(APP)

web: $(MODULES)
	node ../../web/platform/build.mjs .

# The TypeScript server: dist/server.js for Node, Bun or Deno, and dist/worker.js
# for Cloudflare Workers.
build-ts: web
	node ../../server/build.mjs .

# The same as WebAssembly, for Cloudflare Workers.
worker: web
	mkdir -p cloudflare/build
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" cloudflare/build/
	$(WASM) go build -trimpath -ldflags="-s -w" -o cloudflare/build/$(APP).wasm ./cmd/$(APP)

# Run after changing internal/schema.
generate:
	go run ./cmd/genschema > web/src/schema.gen.ts

check: $(MODULES)
	@test -z "$$(gofmt -l $(GOFILES))" || { echo "run gofmt on:"; gofmt -l $(GOFILES); exit 1; }
	go vet ./... $(SHARED)
	$(WASM) go vet ./cmd/$(APP) ../../internal/... ../../tests/...
	$(BIN)/tsc -p web
	$(BIN)/tsc -p e2e
	$(if $(TS),$(BIN)/tsc -p server)
	$(BIN)/tsc -p ../../tests/server
	$(BIN)/tsc -p ../../server
	$(BIN)/tsc -p ../../web/platform
	$(BIN)/tsc -p ../../web/platform/tsconfig.sw.json

test: $(MODULES)
	go test -race ./... $(SHARED)
	$(WASM) go test -exec="env -i 'PATH=$$PATH' '$$(go env GOROOT)/lib/wasm/go_js_wasm_exec'" ../../internal/platform/outbound
	node --test 'web/test/*.test.ts' '../../web/platform/test/*.test.ts' '../../server/test/*.test.ts' $(TS_TESTS)
	go build -race -o $(TESTED)/build/test $(TESTED)
	node $(TESTED)-ts/build.mjs
	node --test '../../tests/server/*.test.ts'
	E2E_RUNTIME=node node --test '../../tests/server/*.test.ts'

# Browser tests against the real binary. The first time, get a browser with
# `npx playwright install chromium`.
e2e: build $(if $(TS),build-ts)
	$(BIN)/playwright test -c e2e
	$(if $(TS),E2E_RUNTIME=node $(BIN)/playwright test -c e2e)

# The same tests in Cloudflare's own runtime, which runs locally, and those of
# the shared server.
e2e-worker: $(if $(GO_WORKER),worker) $(if $(TS),build-ts)
	mkdir -p $(TESTED)/build
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" $(TESTED)/build/
	$(WASM) go build -trimpath -ldflags="-s -w" -o $(TESTED)/build/test.wasm $(TESTED)
	E2E_WORKER=1 node --test '../../tests/server/*.test.ts'
	node $(TESTED)-ts/build.mjs
	E2E_WORKER=1 E2E_RUNTIME=node node --test '../../tests/server/*.test.ts'
	$(if $(GO_WORKER),E2E_WORKER=1 $(BIN)/playwright test -c e2e)
	$(if $(TS),E2E_WORKER=1 E2E_RUNTIME=node $(BIN)/playwright test -c e2e)

# The app on http://localhost:8080. Run `make dev-login` next to it.
dev: build
	$(SETTINGS)_URL=http://localhost:8080 $(SETTINGS)_ADDR=localhost:8080 \
	$(SETTINGS)_OIDC_ISSUER=http://localhost:9096 $(SETTINGS)_OIDC_CLIENT_ID=$(APP) $(SETTINGS)_OIDC_CLIENT_SECRET=dev-secret \
	bin/$(APP)

# A login provider that lets you in under any name.
dev-login:
	go run ../../tools/devoidc -client $(APP)

image:
	docker build -t $(APP) --build-arg APP=$(APP) ../..
