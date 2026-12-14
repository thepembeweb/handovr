# R02 dependency and redistribution inventory

This inventory expands the Windows installation's `pnpm -r licenses list --prod --json` output to exact package-version rows. It includes installed build-time and optional dependencies declared in the production graph. Workspace packages are Handovr source. The lockfile also declares optional packages for other platforms. An installed-only row contributed no bytes to the audited output. Audit records contain package and asset identities without local install paths.

## Build verification

Node 22.19.0 and pnpm 10.28.1 built the workspace and the standard and voice-only Vercel outputs. The Vite audit compared the generated chunks and assets byte-for-byte to packaged static files and examined Rollup's nonzero rendered modules. CSS was matched to the Tailwind and XYFlow imports and content. The esbuild audit compared the instrumented bundle to each packaged function and mapped inputs with nonzero emitted bytes. The full and voice-only packages do not include an installed dependency tree. The package set excludes Lightning CSS, its Windows binary, and the other platform-native build tools. Vite's bundled CommonJS runtime notice comes from its published Rollup contributor license section. Esbuild's emitted runtime helpers use its MIT notice.

| Output                        | SHA-256                                                            |
| ----------------------------- | ------------------------------------------------------------------ |
| assets/index-BTq0g1KG.js      | `c545f734defe7a7223284c413d767badbfc285463b36e9755f4c419a35bdd175` |
| assets/graph-WNlGmZJ7.js      | `db3c3a7ce3f27faa2f6fa658d761e5d75651f4ea5082650a9a34ffea5033feaf` |
| assets/index-3V_NOpC4.css     | `f29a8e1e8bce35dc3d3c594a1f4d6f6d8fc71f440bbf8750dee65b866c8daccb` |
| assets/graph-BZV40eAE.css     | `77eb229e70c7949e1d9e4f542afdf7b38d85eccc656a7c3ee9b8429a339872be` |
| index.html (Windows checkout) | `99c49c55f48f9ac238894ac568aab64c094cddb8c140ea1d79e4de5e3c074ea9` |
| index.html (public export)    | `2486c95361812003f3bb5c18b04de988807e3675047c377cd29145800cdb0e0c` |
| Full functions (11)           | `9d00d9963e232fe3c3e6a18a6da7c460493a225259f2c00eb77c58863cac558c` |
| Voice-only functions (6)      | `056f7d036b5070a0c4d0661d384bc2b22aaa15f418d59f3c5377a169d65b1818` |

Both builds produced identical executable and stylesheet bytes and the same bundle package-version sets. The two HTML hashes reflect CRLF in the Windows checkout and LF in the export.

## Production declarations

The direct external declarations are Fastify, pg, Twilio, ws, Zod and zod-to-json-schema in API, React, React DOM, XYFlow, Tailwind CSS and its Vite plugin in Studio, LangChain Core, LangGraph and Zod in Discovery, and Zod in Contracts. See the workspace manifests for the corresponding local workspace dependencies. The full inventory below also covers their installed production transitives.

| Component                               | Version  | Declared license | Observed output                            |
| --------------------------------------- | -------- | ---------------- | ------------------------------------------ |
| `@cfworker/json-schema`                 | 4.1.8    | MIT              | Full server, Voice-only server             |
| `@esbuild/win32-x64`                    | 0.25.12  | MIT              | Installed only                             |
| `@fastify/ajv-compiler`                 | 4.0.9    | MIT              | Full server, Voice-only server             |
| `@fastify/deepmerge`                    | 3.2.4    | MIT              | Full server, Voice-only server             |
| `@fastify/error`                        | 4.3.0    | MIT              | Full server, Voice-only server             |
| `@fastify/fast-json-stringify-compiler` | 5.2.0    | MIT              | Full server, Voice-only server             |
| `@fastify/forwarded`                    | 3.1.2    | MIT              | Full server, Voice-only server             |
| `@fastify/merge-json-schemas`           | 0.2.2    | MIT              | Full server, Voice-only server             |
| `@fastify/proxy-addr`                   | 5.1.3    | MIT              | Full server, Voice-only server             |
| `@langchain/core`                       | 1.5.3    | MIT              | Full server, Voice-only server             |
| `@langchain/langgraph-checkpoint`       | 1.2.3    | MIT              | Full server, Voice-only server             |
| `@langchain/langgraph-sdk`              | 1.17.0   | MIT              | Installed only                             |
| `@langchain/langgraph`                  | 1.7.7    | MIT              | Full server, Voice-only server             |
| `@langchain/protocol`                   | 0.0.21   | MIT              | Installed only                             |
| `@pinojs/redact`                        | 0.4.0    | MIT              | Full server, Voice-only server             |
| `@rollup/rollup-win32-x64-gnu`          | 4.70.0   | MIT              | Installed only                             |
| `@rollup/rollup-win32-x64-msvc`         | 4.70.0   | MIT              | Installed only                             |
| `@standard-schema/spec`                 | 1.1.0    | MIT              | Installed only                             |
| `@tailwindcss/node`                     | 4.0.14   | MIT              | Installed only                             |
| `@tailwindcss/oxide-win32-x64-msvc`     | 4.0.14   | MIT              | Installed only                             |
| `@tailwindcss/oxide`                    | 4.0.14   | MIT              | Installed only                             |
| `@tailwindcss/vite`                     | 4.0.14   | MIT              | Installed only                             |
| `@types/d3-color`                       | 3.1.3    | MIT              | Installed only                             |
| `@types/d3-drag`                        | 3.0.7    | MIT              | Installed only                             |
| `@types/d3-interpolate`                 | 3.0.4    | MIT              | Installed only                             |
| `@types/d3-selection`                   | 3.0.14   | MIT              | Installed only                             |
| `@types/d3-transition`                  | 3.0.9    | MIT              | Installed only                             |
| `@types/d3-zoom`                        | 3.0.9    | MIT              | Installed only                             |
| `@types/estree`                         | 1.0.11   | MIT              | Installed only                             |
| `@types/json-schema`                    | 7.0.15   | MIT              | Installed only                             |
| `@types/node`                           | 22.13.10 | MIT              | Installed only                             |
| `@types/react`                          | 19.0.10  | MIT              | Installed only                             |
| `@xyflow/react`                         | 12.10.1  | MIT              | Browser JS, Browser CSS                    |
| `@xyflow/system`                        | 0.0.75   | MIT              | Browser JS                                 |
| `abstract-logging`                      | 2.0.1    | MIT              | Full server, Voice-only server             |
| `agent-base`                            | 6.0.2    | MIT              | Full server, Voice-only server             |
| `ajv-formats`                           | 3.0.1    | MIT              | Full server, Voice-only server             |
| `ajv`                                   | 8.20.0   | MIT              | Full server, Voice-only server             |
| `asynckit`                              | 0.4.0    | MIT              | Full server, Voice-only server             |
| `atomic-sleep`                          | 1.0.0    | MIT              | Full server, Voice-only server             |
| `avvio`                                 | 9.3.1    | MIT              | Full server, Voice-only server             |
| `axios`                                 | 1.22.0   | MIT              | Full server, Voice-only server             |
| `base64-js`                             | 1.5.1    | MIT              | Full server, Voice-only server             |
| `buffer-equal-constant-time`            | 1.0.1    | BSD-3-Clause     | Full server, Voice-only server             |
| `call-bind-apply-helpers`               | 1.0.2    | MIT              | Full server, Voice-only server             |
| `call-bound`                            | 1.0.4    | MIT              | Full server, Voice-only server             |
| `classcat`                              | 5.0.5    | MIT              | Browser JS                                 |
| `combined-stream`                       | 1.0.8    | MIT              | Full server, Voice-only server             |
| `cookie`                                | 2.0.2    | MIT              | Full server, Voice-only server             |
| `csstype`                               | 3.2.4    | MIT              | Installed only                             |
| `d3-color`                              | 3.1.1    | ISC              | Browser JS                                 |
| `d3-dispatch`                           | 3.0.2    | ISC              | Browser JS                                 |
| `d3-drag`                               | 3.0.1    | ISC              | Browser JS                                 |
| `d3-ease`                               | 3.0.2    | BSD-3-Clause     | Browser JS                                 |
| `d3-interpolate`                        | 3.0.2    | ISC              | Browser JS                                 |
| `d3-selection`                          | 3.0.1    | ISC              | Browser JS                                 |
| `d3-timer`                              | 3.0.2    | ISC              | Browser JS                                 |
| `d3-transition`                         | 3.0.2    | ISC              | Browser JS                                 |
| `d3-zoom`                               | 3.0.1    | ISC              | Browser JS                                 |
| `dayjs`                                 | 1.11.23  | MIT              | Full server, Voice-only server             |
| `debug`                                 | 4.4.3    | MIT              | Full server, Voice-only server             |
| `delayed-stream`                        | 1.0.0    | MIT              | Full server, Voice-only server             |
| `dequal`                                | 2.0.3    | MIT              | Full server, Voice-only server             |
| `detect-libc`                           | 2.1.2    | Apache-2.0       | Installed only                             |
| `dunder-proto`                          | 1.0.1    | MIT              | Full server, Voice-only server             |
| `ecdsa-sig-formatter`                   | 1.0.11   | Apache-2.0       | Full server, Voice-only server             |
| `enhanced-resolve`                      | 5.27.2   | MIT              | Installed only                             |
| `es-define-property`                    | 1.0.1    | MIT              | Full server, Voice-only server             |
| `es-errors`                             | 1.3.0    | MIT              | Full server, Voice-only server             |
| `es-object-atoms`                       | 1.1.2    | MIT              | Full server, Voice-only server             |
| `es-set-tostringtag`                    | 2.1.0    | MIT              | Full server, Voice-only server             |
| `esbuild`                               | 0.25.12  | MIT              | Installed only                             |
| `eventemitter3`                         | 4.0.7    | MIT              | Full server, Voice-only server             |
| `eventemitter3`                         | 5.0.4    | MIT              | Installed only                             |
| `fast-decode-uri-component`             | 1.0.1    | MIT              | Full server, Voice-only server             |
| `fast-deep-equal`                       | 3.1.3    | MIT              | Full server, Voice-only server             |
| `fast-json-stringify`                   | 6.4.0    | MIT              | Full server, Voice-only server             |
| `fast-json-stringify`                   | 7.4.1    | MIT              | Full server, Voice-only server             |
| `fast-querystring`                      | 1.1.2    | MIT              | Full server, Voice-only server             |
| `fast-uri`                              | 3.1.9    | BSD-3-Clause     | Full server, Voice-only server             |
| `fast-uri`                              | 4.2.4    | BSD-3-Clause     | Full server, Voice-only server             |
| `fastify`                               | 5.2.1    | MIT              | Full server, Voice-only server             |
| `fastq`                                 | 1.20.3   | ISC              | Full server, Voice-only server             |
| `find-my-way`                           | 9.10.2   | MIT              | Full server, Voice-only server             |
| `follow-redirects`                      | 1.16.3   | MIT              | Full server, Voice-only server             |
| `form-data`                             | 4.0.7    | MIT              | Full server, Voice-only server             |
| `function-bind`                         | 1.1.2    | MIT              | Full server, Voice-only server             |
| `get-intrinsic`                         | 1.3.0    | MIT              | Full server, Voice-only server             |
| `get-proto`                             | 1.0.1    | MIT              | Full server, Voice-only server             |
| `get-tsconfig`                          | 4.14.7   | MIT              | Installed only                             |
| `gopd`                                  | 1.2.0    | MIT              | Full server, Voice-only server             |
| `graceful-fs`                           | 4.2.12   | BlueOak-1.0.0    | Installed only                             |
| `has-symbols`                           | 1.1.0    | MIT              | Full server, Voice-only server             |
| `has-tostringtag`                       | 1.0.2    | MIT              | Full server, Voice-only server             |
| `hasown`                                | 2.0.4    | MIT              | Full server, Voice-only server             |
| `https-proxy-agent`                     | 5.0.1    | MIT              | Full server, Voice-only server             |
| `ipaddr.js`                             | 2.5.0    | MIT              | Full server, Voice-only server             |
| `is-network-error`                      | 1.3.2    | MIT              | Installed only                             |
| `jiti`                                  | 2.7.0    | MIT              | Installed only                             |
| `js-tiktoken`                           | 1.0.21   | MIT              | Full server, Voice-only server             |
| `json-schema-ref-resolver`              | 3.0.1    | MIT              | Full server, Voice-only server             |
| `json-schema-traverse`                  | 1.0.0    | MIT              | Full server, Voice-only server             |
| `jsonwebtoken`                          | 9.0.3    | MIT              | Full server, Voice-only server             |
| `jwa`                                   | 2.0.1    | MIT              | Full server, Voice-only server             |
| `jws`                                   | 4.0.1    | MIT              | Full server, Voice-only server             |
| `langsmith`                             | 0.14.6   | MIT              | Full server, Voice-only server             |
| `light-my-request`                      | 6.8.1    | BSD-3-Clause     | Full server, Voice-only server             |
| `lightningcss-win32-x64-msvc`           | 1.29.2   | MPL-2.0          | Installed only                             |
| `lightningcss`                          | 1.29.2   | MPL-2.0          | Installed only                             |
| `lodash.includes`                       | 4.3.0    | MIT              | Full server, Voice-only server             |
| `lodash.isboolean`                      | 3.0.3    | MIT              | Full server, Voice-only server             |
| `lodash.isinteger`                      | 4.0.4    | MIT              | Full server, Voice-only server             |
| `lodash.isnumber`                       | 3.0.3    | MIT              | Full server, Voice-only server             |
| `lodash.isplainobject`                  | 4.0.6    | MIT              | Full server, Voice-only server             |
| `lodash.isstring`                       | 4.0.1    | MIT              | Full server, Voice-only server             |
| `lodash.once`                           | 4.1.1    | MIT              | Full server, Voice-only server             |
| `math-intrinsics`                       | 1.1.0    | MIT              | Full server, Voice-only server             |
| `mime-db`                               | 1.52.0   | MIT              | Full server, Voice-only server             |
| `mime-types`                            | 2.1.35   | MIT              | Full server, Voice-only server             |
| `ms`                                    | 2.1.3    | MIT              | Full server, Voice-only server             |
| `mustache`                              | 4.2.0    | MIT              | Full server, Voice-only server             |
| `nanoid`                                | 3.3.20   | MIT              | Installed only                             |
| `object-inspect`                        | 1.14.0   | MIT              | Full server, Voice-only server             |
| `on-exit-leak-free`                     | 2.1.2    | MIT              | Full server, Voice-only server             |
| `p-finally`                             | 1.0.0    | MIT              | Full server, Voice-only server             |
| `p-queue`                               | 6.6.2    | MIT              | Full server, Voice-only server             |
| `p-queue`                               | 9.3.5    | MIT              | Installed only                             |
| `p-retry`                               | 7.1.1    | MIT              | Installed only                             |
| `p-timeout`                             | 3.2.0    | MIT              | Full server, Voice-only server             |
| `p-timeout`                             | 7.0.2    | MIT              | Installed only                             |
| `pg-cloudflare`                         | 1.4.1    | MIT              | Full server, Voice-only server             |
| `pg-connection-string`                  | 2.14.1   | MIT              | Full server, Voice-only server             |
| `pg-int8`                               | 1.0.1    | ISC              | Full server, Voice-only server             |
| `pg-pool`                               | 3.14.0   | MIT              | Full server, Voice-only server             |
| `pg-protocol`                           | 1.16.1   | MIT              | Full server, Voice-only server             |
| `pg-types`                              | 2.2.0    | MIT              | Full server, Voice-only server             |
| `pg`                                    | 8.23.1   | MIT              | Full server, Voice-only server             |
| `pgpass`                                | 1.0.5    | MIT              | Full server, Voice-only server             |
| `picocolors`                            | 1.1.1    | ISC              | Installed only                             |
| `pino-abstract-transport`               | 2.0.0    | MIT              | Installed only                             |
| `pino-std-serializers`                  | 7.1.0    | MIT              | Full server, Voice-only server             |
| `pino`                                  | 9.14.0   | MIT              | Full server, Voice-only server             |
| `postcss`                               | 8.5.34   | MIT              | Installed only                             |
| `postgres-array`                        | 2.0.0    | MIT              | Full server, Voice-only server             |
| `postgres-bytea`                        | 1.0.1    | MIT              | Full server, Voice-only server             |
| `postgres-date`                         | 1.0.7    | MIT              | Full server, Voice-only server             |
| `postgres-interval`                     | 1.2.0    | MIT              | Full server, Voice-only server             |
| `process-warning`                       | 4.0.1    | MIT              | Full server, Voice-only server             |
| `process-warning`                       | 5.1.1    | MIT              | Full server, Voice-only server             |
| `qs`                                    | 6.17.1   | BSD-3-Clause     | Full server, Voice-only server             |
| `quick-format-unescaped`                | 4.0.4    | MIT              | Full server, Voice-only server             |
| `react-dom`                             | 19.0.0   | MIT              | Browser JS                                 |
| `react`                                 | 19.0.0   | MIT              | Browser JS                                 |
| `real-require`                          | 0.2.0    | MIT              | Installed only                             |
| `require-from-string`                   | 2.0.2    | MIT              | Installed only                             |
| `resolve-pkg-maps`                      | 1.0.0    | MIT              | Installed only                             |
| `ret`                                   | 0.5.1    | MIT              | Full server, Voice-only server             |
| `reusify`                               | 1.1.0    | MIT              | Full server, Voice-only server             |
| `rfdc`                                  | 1.4.1    | MIT              | Full server, Voice-only server             |
| `rollup`                                | 4.70.0   | MIT              | Installed only                             |
| `safe-buffer`                           | 5.2.1    | MIT              | Full server, Voice-only server             |
| `safe-regex2`                           | 5.1.2    | MIT              | Full server, Voice-only server             |
| `safe-stable-stringify`                 | 2.5.0    | MIT              | Full server, Voice-only server             |
| `scheduler`                             | 0.25.0   | MIT              | Browser JS                                 |
| `secure-json-parse`                     | 3.0.2    | BSD-3-Clause     | Full server, Voice-only server             |
| `semver`                                | 7.8.6    | ISC              | Full server, Voice-only server             |
| `set-cookie-parser`                     | 3.2.3    | MIT              | Full server, Voice-only server             |
| `side-channel-list`                     | 1.0.1    | MIT              | Full server, Voice-only server             |
| `side-channel-map`                      | 1.0.1    | MIT              | Full server, Voice-only server             |
| `side-channel-weakmap`                  | 1.0.2    | MIT              | Full server, Voice-only server             |
| `side-channel`                          | 1.1.1    | MIT              | Full server, Voice-only server             |
| `sonic-boom`                            | 4.2.1    | MIT              | Full server, Voice-only server             |
| `source-map-js`                         | 1.3.0    | BSD-3-Clause     | Installed only                             |
| `split2`                                | 4.2.0    | ISC              | Full server, Voice-only server             |
| `tailwindcss`                           | 4.0.14   | MIT              | Browser CSS                                |
| `tapable`                               | 2.3.6    | MIT              | Installed only                             |
| `thread-stream`                         | 3.2.0    | MIT              | Full server, Voice-only server             |
| `toad-cache`                            | 3.7.4    | MIT              | Full server, Voice-only server             |
| `tsx`                                   | 4.19.3   | MIT              | Installed only                             |
| `twilio`                                | 6.4.0    | MIT              | Full server, Voice-only server             |
| `undici-types`                          | 6.20.0   | MIT              | Installed only                             |
| `use-sync-external-store`               | 1.7.0    | MIT              | Browser JS                                 |
| `vite`                                  | 6.2.2    | MIT              | Installed only                             |
| `ws`                                    | 8.23.1   | MIT              | Full server, Voice-only server             |
| `xmlbuilder`                            | 13.0.2   | MIT              | Full server, Voice-only server             |
| `xtend`                                 | 4.0.2    | MIT              | Full server, Voice-only server             |
| `zod-to-json-schema`                    | 3.25.2   | ISC              | Full server, Voice-only server             |
| `zod`                                   | 3.25.76  | MIT              | Browser JS, Full server, Voice-only server |
| `zod`                                   | 4.6.7    | MIT              | Full server, Voice-only server             |
| `zustand`                               | 4.5.7    | MIT              | Browser JS                                 |

## Additional bundled packages

The standard build installs development tools before packaging. Esbuild resolved the debug logger's optional supports-color import and the resulting has-flag dependency from the installed graph. Both contributed server bytes even though the production-only report omitted these versions. Both are included in the public notices.

| Component        | Version | Declared license | Observed output                |
| ---------------- | ------- | ---------------- | ------------------------------ |
| `has-flag`       | 4.0.0   | MIT              | Full server, Voice-only server |
| `supports-color` | 7.2.0   | MIT              | Full server, Voice-only server |

## Attribution evidence

The [export notice template](../../../release/public-candidate/notices.md) and [license texts](../../../release/public-candidate/third-party-license-texts.md) include the exact package license files. Four package README license sections replace missing standalone license files. The cfworker and js-tiktoken notices use the published npm revisions recorded in their links. The abstract-logging README links to its author's license page. The reproduced text uses the displayed holder, year and MIT terms as retrieved in this review. Upstream attributions may contain author contact strings already published in those notices. No private Handovr author metadata is necessary for attribution.

The bundled Apache-2.0 ecdsa-sig-formatter package's distributed license was collected and no standalone upstream NOTICE was present in the installed release. The scoped source export and package audit do not clear repository ownership, public attribution, provider terms or other assets outside these files.
