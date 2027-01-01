import type { Store } from "../../web/platform/sync/store.ts";
import type { Copying } from "../../web/platform/transfer.ts";

/** What an app says about its files in web/test/files.ts, for files.test.ts. */
export interface FilesTest {
  /** Makes something of every type, as people would. Fields that it leaves empty get made-up values. */
  examples(store: Store): unknown;
  /** In an app with the shared way of saving and opening files. */
  copying?: Copying;
  /** In others: the JSON of what the app saves. */
  save?(store: Store): string | Promise<string>;
  /** Opens that, or a backup, as the app does. Throws if it isn't one of the app's. */
  open?(store: Store, text: string): unknown;
  /** Fields that the examples leave empty for a reason, such as "session.plan". */
  unfilled?: string[];
  /** Fields that are another in what's opened, such as when it was made. */
  changes?: string[];
  /** Types that aren't saved. */
  leftOut?: string[];
}
