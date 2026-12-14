import {
  BrokerError,
  connect,
  listBrokers,
  type BrokerConnection,
  type BrokerId,
} from "@luxalgo/broker-sdk";

/**
 * The only module that imports @luxalgo/broker-sdk. Everything the journal does with a broker
 * is read-only (fetch a snapshot); the SDK's order entry (`@luxalgo/broker-sdk/orders`) is
 * never imported, and every outgoing call here is HTTPS-only and never follows redirects.
 */
export { BrokerError, listBrokers };
export type { BrokerId };

/** Brokers whose SDK follows server-supplied URLs are pinned to their documented host. */
const PINNED_HOSTS: Partial<Record<string, string>> = {
  "ibkr-flex": "ndcdyn.interactivebrokers.com",
};

export const guardedBrokerFetch =
  (broker: string, inner: typeof fetch = fetch): typeof fetch =>
  async (input, init) => {
    const raw = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const url = new URL(raw);
    const pinned = PINNED_HOSTS[broker];
    if (url.protocol !== "https:" || (pinned && url.hostname !== pinned))
      throw new Error("Outgoing broker request not allowed");
    return inner(input, { ...init, redirect: "error" });
  };

export const connectBroker = (options: {
  broker: BrokerId;
  credentials: Record<string, string>;
  onCredentialsRotated: (next: Record<string, string>) => void;
}): BrokerConnection =>
  connect({
    ...options,
    fetch: guardedBrokerFetch(options.broker),
  } as Parameters<typeof connect>[0]);
