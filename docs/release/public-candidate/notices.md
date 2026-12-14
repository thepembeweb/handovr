# Third-party notices

This source export contains Handovr source, documentation, configuration, the dependency lockfile and synthetic fixtures. It excludes installed dependencies, generated browser and server packages, fonts, and recorded media. The table covers third-party material emitted when building the locked source. Preserve these notices and their [complete license texts](docs/third-party-license-texts.md) with redistributed browser and server packages.

The Studio browser build has HTML, two JS chunks and two stylesheets. The stylesheets include XYFlow styles and Tailwind CSS. The application uses locally installed or system fallback fonts, Unicode UI glyphs and the graph controls provided by XYFlow. The output contains no separately distributed font files, icon packs, photographs, screenshots, audio or video. Provider names identify external services.

The Vercel package embeds server code in the function entry points. The inspected full and voice-only builds use the same external package set. Native build-time dependencies, including Lightning CSS and Tailwind's platform tools, are installed for builds and are absent from the packaged output. Recheck platform binaries, license and source obligations before distributing an installation directory or native build tools. The table covers artifacts built on Windows with the locked versions. Validate a different release target against its actual output before redistribution.

The rows reflect package versions contributing JS or CSS to the produced bundles. Build-generated helper code appears after the package table. These records document upstream notices and distribution scope. Handovr source ownership, contributor rights, asset rights and publication authority require separate confirmation.

## Package inventory

| Component                               | Version | License      | Output                                     |
| --------------------------------------- | ------- | ------------ | ------------------------------------------ |
| `@cfworker/json-schema`                 | 4.1.8   | MIT          | Full server, Voice-only server             |
| `@fastify/ajv-compiler`                 | 4.0.9   | MIT          | Full server, Voice-only server             |
| `@fastify/deepmerge`                    | 3.2.4   | MIT          | Full server, Voice-only server             |
| `@fastify/error`                        | 4.3.0   | MIT          | Full server, Voice-only server             |
| `@fastify/fast-json-stringify-compiler` | 5.2.0   | MIT          | Full server, Voice-only server             |
| `@fastify/forwarded`                    | 3.1.2   | MIT          | Full server, Voice-only server             |
| `@fastify/merge-json-schemas`           | 0.2.2   | MIT          | Full server, Voice-only server             |
| `@fastify/proxy-addr`                   | 5.1.3   | MIT          | Full server, Voice-only server             |
| `@langchain/core`                       | 1.5.3   | MIT          | Full server, Voice-only server             |
| `@langchain/langgraph`                  | 1.7.7   | MIT          | Full server, Voice-only server             |
| `@langchain/langgraph-checkpoint`       | 1.2.3   | MIT          | Full server, Voice-only server             |
| `@pinojs/redact`                        | 0.4.0   | MIT          | Full server, Voice-only server             |
| `@xyflow/react`                         | 12.10.1 | MIT          | Browser JS, Browser CSS                    |
| `@xyflow/system`                        | 0.0.75  | MIT          | Browser JS                                 |
| `abstract-logging`                      | 2.0.1   | MIT          | Full server, Voice-only server             |
| `agent-base`                            | 6.0.2   | MIT          | Full server, Voice-only server             |
| `ajv`                                   | 8.20.0  | MIT          | Full server, Voice-only server             |
| `ajv-formats`                           | 3.0.1   | MIT          | Full server, Voice-only server             |
| `asynckit`                              | 0.4.0   | MIT          | Full server, Voice-only server             |
| `atomic-sleep`                          | 1.0.0   | MIT          | Full server, Voice-only server             |
| `avvio`                                 | 9.3.1   | MIT          | Full server, Voice-only server             |
| `axios`                                 | 1.22.0  | MIT          | Full server, Voice-only server             |
| `base64-js`                             | 1.5.1   | MIT          | Full server, Voice-only server             |
| `buffer-equal-constant-time`            | 1.0.1   | BSD-3-Clause | Full server, Voice-only server             |
| `call-bind-apply-helpers`               | 1.0.2   | MIT          | Full server, Voice-only server             |
| `call-bound`                            | 1.0.4   | MIT          | Full server, Voice-only server             |
| `classcat`                              | 5.0.5   | MIT          | Browser JS                                 |
| `combined-stream`                       | 1.0.8   | MIT          | Full server, Voice-only server             |
| `cookie`                                | 2.0.2   | MIT          | Full server, Voice-only server             |
| `d3-color`                              | 3.1.1   | ISC          | Browser JS                                 |
| `d3-dispatch`                           | 3.0.2   | ISC          | Browser JS                                 |
| `d3-drag`                               | 3.0.1   | ISC          | Browser JS                                 |
| `d3-ease`                               | 3.0.2   | BSD-3-Clause | Browser JS                                 |
| `d3-interpolate`                        | 3.0.2   | ISC          | Browser JS                                 |
| `d3-selection`                          | 3.0.1   | ISC          | Browser JS                                 |
| `d3-timer`                              | 3.0.2   | ISC          | Browser JS                                 |
| `d3-transition`                         | 3.0.2   | ISC          | Browser JS                                 |
| `d3-zoom`                               | 3.0.1   | ISC          | Browser JS                                 |
| `dayjs`                                 | 1.11.23 | MIT          | Full server, Voice-only server             |
| `debug`                                 | 4.4.3   | MIT          | Full server, Voice-only server             |
| `delayed-stream`                        | 1.0.0   | MIT          | Full server, Voice-only server             |
| `dequal`                                | 2.0.3   | MIT          | Full server, Voice-only server             |
| `dunder-proto`                          | 1.0.1   | MIT          | Full server, Voice-only server             |
| `ecdsa-sig-formatter`                   | 1.0.11  | Apache-2.0   | Full server, Voice-only server             |
| `es-define-property`                    | 1.0.1   | MIT          | Full server, Voice-only server             |
| `es-errors`                             | 1.3.0   | MIT          | Full server, Voice-only server             |
| `es-object-atoms`                       | 1.1.2   | MIT          | Full server, Voice-only server             |
| `es-set-tostringtag`                    | 2.1.0   | MIT          | Full server, Voice-only server             |
| `eventemitter3`                         | 4.0.7   | MIT          | Full server, Voice-only server             |
| `fast-decode-uri-component`             | 1.0.1   | MIT          | Full server, Voice-only server             |
| `fast-deep-equal`                       | 3.1.3   | MIT          | Full server, Voice-only server             |
| `fast-json-stringify`                   | 6.4.0   | MIT          | Full server, Voice-only server             |
| `fast-json-stringify`                   | 7.4.1   | MIT          | Full server, Voice-only server             |
| `fast-querystring`                      | 1.1.2   | MIT          | Full server, Voice-only server             |
| `fast-uri`                              | 3.1.9   | BSD-3-Clause | Full server, Voice-only server             |
| `fast-uri`                              | 4.2.4   | BSD-3-Clause | Full server, Voice-only server             |
| `fastify`                               | 5.2.1   | MIT          | Full server, Voice-only server             |
| `fastq`                                 | 1.20.3  | ISC          | Full server, Voice-only server             |
| `find-my-way`                           | 9.10.2  | MIT          | Full server, Voice-only server             |
| `follow-redirects`                      | 1.16.3  | MIT          | Full server, Voice-only server             |
| `form-data`                             | 4.0.7   | MIT          | Full server, Voice-only server             |
| `function-bind`                         | 1.1.2   | MIT          | Full server, Voice-only server             |
| `get-intrinsic`                         | 1.3.0   | MIT          | Full server, Voice-only server             |
| `get-proto`                             | 1.0.1   | MIT          | Full server, Voice-only server             |
| `gopd`                                  | 1.2.0   | MIT          | Full server, Voice-only server             |
| `has-flag`                              | 4.0.0   | MIT          | Full server, Voice-only server             |
| `has-symbols`                           | 1.1.0   | MIT          | Full server, Voice-only server             |
| `has-tostringtag`                       | 1.0.2   | MIT          | Full server, Voice-only server             |
| `hasown`                                | 2.0.4   | MIT          | Full server, Voice-only server             |
| `https-proxy-agent`                     | 5.0.1   | MIT          | Full server, Voice-only server             |
| `ipaddr.js`                             | 2.5.0   | MIT          | Full server, Voice-only server             |
| `js-tiktoken`                           | 1.0.21  | MIT          | Full server, Voice-only server             |
| `json-schema-ref-resolver`              | 3.0.1   | MIT          | Full server, Voice-only server             |
| `json-schema-traverse`                  | 1.0.0   | MIT          | Full server, Voice-only server             |
| `jsonwebtoken`                          | 9.0.3   | MIT          | Full server, Voice-only server             |
| `jwa`                                   | 2.0.1   | MIT          | Full server, Voice-only server             |
| `jws`                                   | 4.0.1   | MIT          | Full server, Voice-only server             |
| `langsmith`                             | 0.14.6  | MIT          | Full server, Voice-only server             |
| `light-my-request`                      | 6.8.1   | BSD-3-Clause | Full server, Voice-only server             |
| `lodash.includes`                       | 4.3.0   | MIT          | Full server, Voice-only server             |
| `lodash.isboolean`                      | 3.0.3   | MIT          | Full server, Voice-only server             |
| `lodash.isinteger`                      | 4.0.4   | MIT          | Full server, Voice-only server             |
| `lodash.isnumber`                       | 3.0.3   | MIT          | Full server, Voice-only server             |
| `lodash.isplainobject`                  | 4.0.6   | MIT          | Full server, Voice-only server             |
| `lodash.isstring`                       | 4.0.1   | MIT          | Full server, Voice-only server             |
| `lodash.once`                           | 4.1.1   | MIT          | Full server, Voice-only server             |
| `math-intrinsics`                       | 1.1.0   | MIT          | Full server, Voice-only server             |
| `mime-db`                               | 1.52.0  | MIT          | Full server, Voice-only server             |
| `mime-types`                            | 2.1.35  | MIT          | Full server, Voice-only server             |
| `ms`                                    | 2.1.3   | MIT          | Full server, Voice-only server             |
| `mustache`                              | 4.2.0   | MIT          | Full server, Voice-only server             |
| `object-inspect`                        | 1.14.0  | MIT          | Full server, Voice-only server             |
| `on-exit-leak-free`                     | 2.1.2   | MIT          | Full server, Voice-only server             |
| `p-finally`                             | 1.0.0   | MIT          | Full server, Voice-only server             |
| `p-queue`                               | 6.6.2   | MIT          | Full server, Voice-only server             |
| `p-timeout`                             | 3.2.0   | MIT          | Full server, Voice-only server             |
| `pg`                                    | 8.23.1  | MIT          | Full server, Voice-only server             |
| `pg-cloudflare`                         | 1.4.1   | MIT          | Full server, Voice-only server             |
| `pg-connection-string`                  | 2.14.1  | MIT          | Full server, Voice-only server             |
| `pg-int8`                               | 1.0.1   | ISC          | Full server, Voice-only server             |
| `pg-pool`                               | 3.14.0  | MIT          | Full server, Voice-only server             |
| `pg-protocol`                           | 1.16.1  | MIT          | Full server, Voice-only server             |
| `pg-types`                              | 2.2.0   | MIT          | Full server, Voice-only server             |
| `pgpass`                                | 1.0.5   | MIT          | Full server, Voice-only server             |
| `pino`                                  | 9.14.0  | MIT          | Full server, Voice-only server             |
| `pino-std-serializers`                  | 7.1.0   | MIT          | Full server, Voice-only server             |
| `postgres-array`                        | 2.0.0   | MIT          | Full server, Voice-only server             |
| `postgres-bytea`                        | 1.0.1   | MIT          | Full server, Voice-only server             |
| `postgres-date`                         | 1.0.7   | MIT          | Full server, Voice-only server             |
| `postgres-interval`                     | 1.2.0   | MIT          | Full server, Voice-only server             |
| `process-warning`                       | 4.0.1   | MIT          | Full server, Voice-only server             |
| `process-warning`                       | 5.1.1   | MIT          | Full server, Voice-only server             |
| `qs`                                    | 6.17.1  | BSD-3-Clause | Full server, Voice-only server             |
| `quick-format-unescaped`                | 4.0.4   | MIT          | Full server, Voice-only server             |
| `react`                                 | 19.0.0  | MIT          | Browser JS                                 |
| `react-dom`                             | 19.0.0  | MIT          | Browser JS                                 |
| `ret`                                   | 0.5.1   | MIT          | Full server, Voice-only server             |
| `reusify`                               | 1.1.0   | MIT          | Full server, Voice-only server             |
| `rfdc`                                  | 1.4.1   | MIT          | Full server, Voice-only server             |
| `safe-buffer`                           | 5.2.1   | MIT          | Full server, Voice-only server             |
| `safe-regex2`                           | 5.1.2   | MIT          | Full server, Voice-only server             |
| `safe-stable-stringify`                 | 2.5.0   | MIT          | Full server, Voice-only server             |
| `scheduler`                             | 0.25.0  | MIT          | Browser JS                                 |
| `secure-json-parse`                     | 3.0.2   | BSD-3-Clause | Full server, Voice-only server             |
| `semver`                                | 7.8.6   | ISC          | Full server, Voice-only server             |
| `set-cookie-parser`                     | 3.2.3   | MIT          | Full server, Voice-only server             |
| `side-channel`                          | 1.1.1   | MIT          | Full server, Voice-only server             |
| `side-channel-list`                     | 1.0.1   | MIT          | Full server, Voice-only server             |
| `side-channel-map`                      | 1.0.1   | MIT          | Full server, Voice-only server             |
| `side-channel-weakmap`                  | 1.0.2   | MIT          | Full server, Voice-only server             |
| `sonic-boom`                            | 4.2.1   | MIT          | Full server, Voice-only server             |
| `split2`                                | 4.2.0   | ISC          | Full server, Voice-only server             |
| `supports-color`                        | 7.2.0   | MIT          | Full server, Voice-only server             |
| `tailwindcss`                           | 4.0.14  | MIT          | Browser CSS                                |
| `thread-stream`                         | 3.2.0   | MIT          | Full server, Voice-only server             |
| `toad-cache`                            | 3.7.4   | MIT          | Full server, Voice-only server             |
| `twilio`                                | 6.4.0   | MIT          | Full server, Voice-only server             |
| `use-sync-external-store`               | 1.7.0   | MIT          | Browser JS                                 |
| `ws`                                    | 8.23.1  | MIT          | Full server, Voice-only server             |
| `xmlbuilder`                            | 13.0.2  | MIT          | Full server, Voice-only server             |
| `xtend`                                 | 4.0.2   | MIT          | Full server, Voice-only server             |
| `zod`                                   | 3.25.76 | MIT          | Browser JS, Full server, Voice-only server |
| `zod`                                   | 4.6.7   | MIT          | Full server, Voice-only server             |
| `zod-to-json-schema`                    | 3.25.2  | ISC          | Full server, Voice-only server             |
| `zustand`                               | 4.5.7   | MIT          | Browser JS                                 |

## Build-generated helpers

| Component                 | Version or host        | License | Output                     |
| ------------------------- | ---------------------- | ------- | -------------------------- |
| `Vite`                    | 6.2.2                  | MIT     | Browser JS                 |
| `@rollup/plugin-commonjs` | embedded in Vite 6.2.2 | MIT     | Browser JS                 |
| `esbuild`                 | 0.28.2                 | MIT     | Full and voice-only server |
