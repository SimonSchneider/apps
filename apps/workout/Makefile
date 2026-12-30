.PHONY: all build web worker generate check test e2e e2e-worker nextworker image

all: check test build

# The packages of all apps are at the top of the repository.
MODULES := ../../node_modules/.package-lock.json

$(MODULES): ../../package-lock.json
	cd ../.. && npm ci
	touch $(MODULES)

build:
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o workout ./cmd/workout

web: $(MODULES)
	node ../../web/platform/build.mjs .

# Run after changing internal/schema.
generate:
	go run ./cmd/genschema > web/src/schema.gen.ts

# The same as WebAssembly, for Cloudflare Workers.
worker: $(MODULES)
	mkdir -p cloudflare/build
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" cloudflare/build/
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o cloudflare/build/workout.wasm ./cmd/workout

# The app with the new frontend.
nextworker: worker
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o cloudflare/build/next.wasm ./cmd/nextworker

check: $(MODULES)
	@test -z "$$(gofmt -l cmd internal ../../internal web/*.go *.go)" || { echo "run gofmt on:"; gofmt -l cmd internal ../../internal *.go; exit 1; }
	go vet ./... ../../internal/...
	GOOS=js GOARCH=wasm go vet ./cmd/workout ./cmd/nextworker ../../internal/...
	npm run --silent check

test: $(MODULES)
	go test -race ./... ../../internal/...
	npm test --silent

e2e:
	@echo "Workout has no browser tests"

# Signs up, syncs and restarts in Cloudflare's own runtime, and moves to the
# version with the new frontend.
e2e-worker: nextworker
	node cloudflare/check.js

image:
	docker build -t workout -f Dockerfile ../..
