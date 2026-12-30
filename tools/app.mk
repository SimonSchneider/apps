# What every app's Makefile includes. The app is the folder that it's in.
APP := $(notdir $(CURDIR))
# The start of its settings: MY_APP for my-app.
SETTINGS := $(shell echo '$(APP)' | tr 'a-z-' 'A-Z_')

BIN := ../../node_modules/.bin
# The packages of all apps are at the top of the repository.
MODULES := ../../node_modules/.package-lock.json
SHARED := ../../internal/... ../../tools/...
GOFILES := cmd internal web/*.go ../../internal ../../tools
WASM := GOOS=js GOARCH=wasm

.PHONY: all build web worker generate check test e2e e2e-worker dev dev-login image

all: check test build

$(MODULES): ../../package-lock.json
	cd ../.. && npm ci
	touch $(MODULES)

# One binary with the web app inside.
build: web
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/$(APP) ./cmd/$(APP)

web: $(MODULES)
	node ../../web/platform/build.mjs .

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
	$(WASM) go vet ./cmd/$(APP) ../../internal/...
	$(BIN)/tsc -p web
	$(BIN)/tsc -p e2e
	$(BIN)/tsc -p ../../web/platform
	$(BIN)/tsc -p ../../web/platform/tsconfig.sw.json

test: $(MODULES)
	go test -race ./... $(SHARED)
	$(WASM) go test -exec="env -i 'PATH=$$PATH' '$$(go env GOROOT)/lib/wasm/go_js_wasm_exec'" ../../internal/platform/outbound
	node --test 'web/test/*.test.ts' '../../web/platform/test/*.test.ts'

# Browser tests against the real binary. The first time, get a browser with
# `npx playwright install chromium`.
e2e: build
	$(BIN)/playwright test -c e2e

# The same tests in Cloudflare's own runtime, which runs locally.
e2e-worker: worker
	E2E_WORKER=1 $(BIN)/playwright test -c e2e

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
