import { memoryStore } from "@scripturetips/storage";
import { type BuildSettings, memoryQueues } from "./settings.ts";

/** PDF build settings for tests: a memory file store, and queues the test finishes jobs on. */
export function testBuilds(dailyLimit = 10) {
  const store = memoryStore();
  const queues = memoryQueues();
  const settings: BuildSettings = { store, queues, dailyLimit };
  return { settings, store, queues };
}
