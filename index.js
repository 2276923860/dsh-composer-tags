/**
 * Host half of the composer-tag bundle.
 *
 * The whole feature lives in the browser: the tag selector is a Client slot
 * entry and the draft decoration runs against the Client input facade, so this
 * half only exists to give the Loader row a live module. It starts no service,
 * registers no tool, and writes nothing to the session log.
 */

/** Activate the Host half. Nothing to register. */
export function apply() {}
