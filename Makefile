# Runs a target in every app. For one of them: make -C apps/<app> <target>
APPS := $(notdir $(patsubst %/,%,$(wildcard apps/*/)))

.PHONY: check test e2e e2e-worker worker image
check test e2e e2e-worker worker image:
	@for app in $(APPS); do echo "== $$app"; $(MAKE) --no-print-directory -C apps/$$app $@ || exit 1; done
