# Runs a target in every app, and check, test and image in workerd too. For one of them: make -C apps/<app> <target>
APPS := $(notdir $(patsubst %/,%,$(wildcard apps/*/)))

.PHONY: check test e2e e2e-worker image
check test e2e e2e-worker image:
	@for app in $(APPS); do echo "== $$app"; $(MAKE) --no-print-directory -C apps/$$app $@ || exit 1; done
	@case $@ in check|test|image) echo "== workerd"; $(MAKE) --no-print-directory -C workerd $@ ;; esac
