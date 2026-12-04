# Read-only Agent tool sample

This level-2 Wasm sample exposes one bounded tool through `agent.tool@1`. It receives only the declared boolean argument and returns a built-in fact.

It cannot use `host.call`, network, files, processes, settings, chat history, or conversation state. The operator must separately enable the installed plugin, approve `agent.tool@1`, and allowlist this plugin ID for chat Agent use.

Build and test with `node build.js` and `node test.js`. Set `minAppVersion` to the first client release that supports this capability.
