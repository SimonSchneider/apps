// Where the app runs on the computer of whoever builds it. The kit's sampler
// (Fields.tsx) is only there: it has a button that writes made-up rows into
// the open economy, which must not be within reach where real data lives.

/** Whether the page is on localhost or 127.0.0.1, which is where the app is developed and where its browser tests run, with the binary and in Cloudflare's runtime. */
export function onOwnComputer(hostname: string = location.hostname): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}
