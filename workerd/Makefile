APPS := $(notdir $(patsubst %/,%,$(wildcard ../apps/*/)))
MODULES := ../node_modules/.package-lock.json

.PHONY: check test build image

$(MODULES): ../package-lock.json
	cd .. && npm ci
	touch $(MODULES)

check: $(MODULES)
	../node_modules/.bin/tsc -p .

test: build
	node --test 'test/*.test.*'

# What workerd/apps runs.
build: $(MODULES)
	@for app in $(APPS); do $(MAKE) --no-print-directory -C ../apps/$$app build || exit 1; done

image:
	docker build -t apps -f Dockerfile ..
