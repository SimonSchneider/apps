.PHONY: all build worker check test e2e e2e-worker image

all: check test build

build:
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o workout ./cmd/workout

# The same as WebAssembly, for Cloudflare Workers.
worker: cloudflare/node_modules
	cd cloudflare && npm run --silent build

cloudflare/node_modules: cloudflare/package-lock.json
	cd cloudflare && npm ci
	touch cloudflare/node_modules

check:
	@test -z "$$(gofmt -l cmd internal ../../internal *.go)" || { echo "run gofmt on:"; gofmt -l cmd internal ../../internal *.go; exit 1; }
	go vet ./... ../../internal/...
	GOOS=js GOARCH=wasm go vet ./cmd/workout ../../internal/...

test:
	go test -race ./... ../../internal/...
	npm test --silent

e2e:
	@echo "Workout has no browser tests"

# Signs up, syncs and restarts in Cloudflare's own runtime.
e2e-worker: worker
	cd cloudflare && npm run --silent check

image:
	docker build -t workout -f Dockerfile ../..
