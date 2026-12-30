import { useEffect, useState } from "preact/hooks";
import { api, type BackupToken } from "../api.ts";

/** The user's backup tokens, for the screen where they manage them. */
export function useBackupTokens(onError: (err: unknown) => void) {
  /** Missing until they're known. */
  const [tokens, setTokens] = useState<BackupToken[]>();
  /** The new one, which can't be shown again later. */
  const [made, setMade] = useState<string>();
  /** Why they aren't known. */
  const [failure, setFailure] = useState<{ err: unknown }>();
  const load = () => api.backupTokens().then(setTokens, (err) => setFailure({ err }));
  useEffect(() => void load(), []);
  const change = (work: Promise<unknown>) => void work.then(load, onError);
  return {
    tokens,
    made,
    failure,
    create: () => change(api.createBackupToken().then(({ token }) => setMade(token))),
    remove: (token: BackupToken) => change(api.removeBackupToken(token.id)),
  };
}
