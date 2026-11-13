/**
 * abort-previous.ts — `abortPrevious`, exported at "@itsy/corgi/abort-previous".
 *
 * The classic search-as-you-type primitive: a new request aborts the previous
 * in-flight one from the same pipeline. Keyless by design — one plugin instance
 * == one logical stream. Spiritual successor to @itsy/abortable, minus that
 * library's bug of reusing a single AbortController (which stays "aborted"
 * forever after the first cancel); here every call mints a fresh one.
 */

import type { Fetcher, Plugin } from './core.ts';
import { ORDER, order } from './core.ts';

/** The `abortPrevious()` plugin, which can also cancel without a newer call. */
export interface AbortPrevious extends Plugin {
  /**
   * Abort the newest call made through this plugin, as a newer call would, but
   * without starting one: for when the user moves on (clears the search box,
   * presses Escape). The call rejects with `reason`, by default an `AbortError`
   * that `isAbortError` recognises. Like a supersede, it cuts a body still
   * downloading and any retries still queued; a call that has finished is
   * unaffected, and with nothing in flight it does nothing.
   *
   *   const previous = abortPrevious()
   *   const search = corgi.create({ plugins: [previous] })
   *   input.addEventListener('keydown', (e) => e.key === 'Escape' && previous.abort())
   *
   * One plugin in one client is one stream. Put into several clients (an
   * `extend`ed child is a separate stream), it aborts the newest call among them.
   */
  abort(reason?: unknown): void;
}

/**
 * Abort the previous in-flight request whenever a new one starts.
 *
 * Tagged `ORDER.cancel` (the outermost slot) so a superseding call cancels the
 * entire prior chain — including any retries or timeout it had running. The
 * superseded request rejects with an `AbortError` (detect with `isAbortError`;
 * it reads the same as a caller cancel), even when only its body is still
 * downloading — so read a `.raw()` Response before starting the next call.
 *
 *   import { corgi, isAbortError } from '@itsy/corgi'
 *   import { abortPrevious } from '@itsy/corgi/abort-previous'
 *
 *   // Plugins are client-level — build the client once and reuse it.
 *   const search = corgi.create({ plugins: [abortPrevious()] })
 *   try {
 *     const hits = await search.get('/search', { query: { q } }) // each call aborts the last
 *   } catch (err) {
 *     if (isAbortError(err)) return // superseded — expected, ignore
 *     throw err
 *   }
 *
 * To cancel without starting a newer call, keep the plugin and call its
 * `abort()` (see {@link AbortPrevious}).
 *
 * Stateful: the current request lives in a closure built when the pipeline is
 * composed, so keep it at the client level (one instance == one logical stream,
 * e.g. one search box). On a server, build the client per request — sharing one
 * at module scope lets unrelated requests cancel each other.
 */
export function abortPrevious(): AbortPrevious {
  // The newest call through this plugin, in whichever client, for abort(). One
  // reference rather than one per client, so a plugin shared by many clients holds no more.
  let newest: ((reason?: unknown) => void) | undefined;

  const plugin = order(ORDER.cancel, (next: Fetcher): Fetcher => {
    // Tears down the latest call. Kept past its response, so a supersede also cuts its body.
    let stop: ((reason?: unknown) => void) | undefined;

    return (url, init = {}) => {
      stop?.(new DOMException('Superseded by a newer request', 'AbortError'));

      // Fresh controller per call — never reuse one (that was @itsy/abortable's bug).
      const controller = new AbortController();

      // Merge the caller's signal in manually (not via AbortSignal.any, which
      // has Node bugs): forward its abort, carrying its reason, and handle the
      // already-aborted case up front since a `{ once: true }` listener wouldn't fire.
      const callerSignal = init.signal ?? undefined;
      if (callerSignal?.aborted) controller.abort(callerSignal.reason);
      const onAbort = () => controller.abort(callerSignal!.reason);
      callerSignal?.addEventListener('abort', onAbort, { once: true });

      // An undefined reason gets the platform's own AbortError, as with AbortController.abort()
      stop = newest = (reason) => {
        callerSignal?.removeEventListener('abort', onAbort);
        controller.abort(reason);
      };
      return next(url, { ...init, signal: controller.signal });
    };
  });

  return Object.assign(plugin, { abort: (reason?: unknown) => newest?.(reason) });
}
