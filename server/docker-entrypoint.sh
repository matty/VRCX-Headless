#!/bin/sh
# The image's entry point. With VRCX_SELF_UPDATE=1 a small parent process runs the server, so the app can update it
# (server/src/bootstrap/main.ts); its heap is kept small because it only waits. Otherwise the server itself.
if [ "$VRCX_SELF_UPDATE" = "1" ]; then
    exec node --max-semi-space-size=1 --max-old-space-size=64 --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
        --disable-warning=ExperimentalWarning /app/server/src/bootstrap/main.ts "$@"
fi
# The heap's young generation, for each thread: V8's default of 16 MiB keeps about 100 MB more resident for no
# measurable speed here.
exec node --max-semi-space-size=8 --disable-warning=ExperimentalWarning --import ./server/register-hooks.mts \
    server/src/cli.ts "$@"
