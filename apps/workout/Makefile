.PHONY: all build web worker generate check test e2e e2e-worker next nextworker image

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

# The app with the new frontend: the server, and the same for Cloudflare.
next: web
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o next ./cmd/next

nextworker: worker web
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o cloudflare/build/next.wasm ./cmd/nextworker

check: $(MODULES)
	@test -z "$$(gofmt -l cmd internal ../../internal web/*.go *.go)" || { echo "run gofmt on:"; gofmt -l cmd internal ../../internal *.go; exit 1; }
	go vet ./... ../../internal/...
	GOOS=js GOARCH=wasm go vet ./cmd/workout ./cmd/nextworker ../../internal/...
	npm run --silent check

test: $(MODULES)
	go test -race ./... ../../internal/...
	npm test --silent

# Browser tests of the new frontend, against the real binary. The first time, get
# a browser with `npx playwright install chromium`.
e2e: build next
	npm run --silent e2e

# The same tests in Cloudflare's own runtime. Before that, it signs up, syncs and
# restarts there with the old version, and moves to the new one.
e2e-worker: next nextworker
	node cloudflare/check.js
	E2E_WORKER=1 npm run --silent e2e

image:
	docker build -t workout -f Dockerfile ../..
