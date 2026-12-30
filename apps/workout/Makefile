.PHONY: all build web worker generate check test e2e e2e-worker before image

all: check test build

# The packages of all apps are at the top of the repository.
MODULES := ../../node_modules/.package-lock.json

$(MODULES): ../../package-lock.json
	cd ../.. && npm ci
	touch $(MODULES)

build: web
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o workout ./cmd/workout

web: $(MODULES)
	node ../../web/platform/build.mjs .

# Run after changing internal/schema.
generate:
	go run ./cmd/genschema > web/src/schema.gen.ts

# The same as WebAssembly, for Cloudflare Workers.
worker: web
	mkdir -p cloudflare/build
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" cloudflare/build/
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o cloudflare/build/workout.wasm ./cmd/worker

# The app before this one, for the tests that move its data.
before: worker
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o before ./cmd/before
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o cloudflare/build/before.wasm ./cmd/before

check: $(MODULES)
	@test -z "$$(gofmt -l cmd internal ../../internal web/*.go *.go)" || { echo "run gofmt on:"; gofmt -l cmd internal ../../internal *.go; exit 1; }
	go vet ./... ../../internal/...
	GOOS=js GOARCH=wasm go vet ./cmd/worker ./cmd/before ../../internal/...
	npm run --silent check

test: $(MODULES)
	go test -race ./... ../../internal/...
	npm test --silent

# Browser tests, against the real binary. The first time, get
# a browser with `npx playwright install chromium`.
e2e: build before
	npm run --silent e2e

# The same tests in Cloudflare's own runtime. Before that, it signs up, syncs and
# restarts there with the version before this one, and moves to this one.
e2e-worker: build worker before
	node cloudflare/check.js
	E2E_WORKER=1 npm run --silent e2e

image:
	docker build -t workout -f Dockerfile ../..
