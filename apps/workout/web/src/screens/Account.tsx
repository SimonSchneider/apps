import { useContext } from "preact/hooks";
import { Account as Shared } from "platform/ui/account.tsx";
import { loginUrl } from "../api.ts";
import { Section } from "../ui/account.tsx";
import { StatusContext, useApp } from "../ui/context.tsx";
import { exportData, importData } from "../ui/files.ts";

export function Account() {
  const app = useApp();
  const status = useContext(StatusContext);
  return (
    <Shared {...app} status={status} back={null}>
      {status === "signedOut" && (
        <a class="btn primary" href={loginUrl()}>
          Sign in
        </a>
      )}
      <Section title="Backup files" text="A file with everything you logged, to keep or to bring here from somewhere else.">
        <button type="button" class="btn small" onClick={() => exportData(app)}>
          Export backup
        </button>
        <button type="button" class="btn small" onClick={() => importData(app)}>
          Import backup
        </button>
      </Section>
    </Shared>
  );
}
