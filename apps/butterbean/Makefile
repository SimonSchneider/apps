.PHONY: all build web worker generate check test e2e e2e-worker dev dev-login image

all: check test build

# The packages of all apps are at the top of the repository.
MODULES := ../../node_modules/.package-lock.json

$(MODULES): ../../package-lock.json
	cd ../.. && npm ci
	touch $(MODULES)

build: web
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o butterbean ./cmd/butterbean

web: $(MODULES)
	node ../../web/platform/build.mjs .

# The same as WebAssembly, for Cloudflare Workers.
worker: web
	mkdir -p cloudflare/build
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" cloudflare/build/
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o cloudflare/build/butterbean.wasm ./cmd/worker

# Run after changing internal/schema.
generate:
	go run ./cmd/genschema > web/src/schema.gen.ts

check: $(MODULES)
	@test -z "$$(gofmt -l cmd internal ../../internal web/*.go)" || { echo "run gofmt on:"; gofmt -l cmd internal ../../internal web/*.go; exit 1; }
	go vet ./... ../../internal/...
	GOOS=js GOARCH=wasm go vet ./cmd/worker ../../internal/...
	npm run --silent check

test: $(MODULES)
	go test -race ./... ../../internal/...
	GOOS=js GOARCH=wasm go test -exec="env -i 'PATH=$$PATH' '$$(go env GOROOT)/lib/wasm/go_js_wasm_exec'" ../../internal/platform/outbound
	npm test --silent

# Browser tests against the real binary. The first time, get a browser with
# `npx playwright install chromium`.
e2e: build
	npm run --silent e2e

# The same tests against the version for Cloudflare, which runs locally.
e2e-worker: build worker
	E2E_WORKER=1 npm run --silent e2e

# The app on http://localhost:8080. Run `make dev-login` next to it.
dev: build
	BUTTERBEAN_URL=http://localhost:8080 BUTTERBEAN_ADDR=localhost:8080 \
	BUTTERBEAN_OIDC_ISSUER=http://localhost:9096 BUTTERBEAN_OIDC_CLIENT_ID=butterbean BUTTERBEAN_OIDC_CLIENT_SECRET=dev-secret \
	./butterbean

# A login provider that lets you in under any name.
dev-login:
	go run ./cmd/devoidc

image:
	docker build -t butterbean -f Dockerfile ../..
