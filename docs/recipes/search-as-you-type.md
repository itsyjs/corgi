# Search-as-you-type

Fire a request per keystroke and responses come back out of order, so a stale
result can overwrite a newer one. [`abortPrevious`](/plugins/abort-previous)
cancels the previous in-flight request whenever a new one starts.

## The client

```ts twoslash
import { corgi, isAbortError } from '@itsy/corgi';
import { abortPrevious } from '@itsy/corgi/abort-previous';
import { withTimeout } from '@itsy/corgi/timeout';

interface Result {
  id: string;
  title: string;
}

const search = corgi.create({
  baseURL: 'https://api.example.com',
  plugins: [abortPrevious(), withTimeout(5000)],
});

async function runSearch(q: string): Promise<Result[] | undefined> {
  try {
    return await search.get<Result[]>('/search', { query: { q } });
  } catch (err) {
    // The superseded request rejects with an AbortError — that's expected, ignore it.
    if (isAbortError(err)) return undefined;
    throw err; // a real failure
  }
}
```

Every call to `runSearch` supersedes the last: the older request is aborted (its
promise rejects with `AbortError`), and only the most recent one can resolve. No
manual `AbortController` bookkeeping.

## Cancel when the user moves on

Clearing the box, pressing Escape or picking a result leaves no newer request to supersede the
one in flight. Keep the plugin and call its `abort()`; the call rejects with an `AbortError`,
which `runSearch` already ignores:

```ts twoslash
import { corgi } from '@itsy/corgi';
import { abortPrevious } from '@itsy/corgi/abort-previous';
// ---cut---
const previous = abortPrevious();
const search = corgi.create({ plugins: [previous] });

function onClear() {
  previous.abort(); // no newer search, but the stale one still stops
}
```

## Keep the client stable

`abortPrevious` is stateful, remembering the current request in the pipeline built
by `corgi`. Create the client once (module scope in the browser, or per user
session), not per keystroke, or there's no shared state to cancel against.

::: warning On a server, build it per request
A shared module-scope client would let unrelated users cancel each other. In a
request handler:

```ts twoslash
import { corgi } from '@itsy/corgi';
import { abortPrevious } from '@itsy/corgi/abort-previous';
// ---cut---
function handler() {
  const search = corgi.create({ plugins: [abortPrevious()] }); // fresh per request
  // ...use search for this request only...
}
```

:::
