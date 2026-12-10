# Dependency license and proposed notices review

**License selection and legal clearance pending.** Inventory was read from installed production graph metadata with `pnpm -r licenses list --prod --json` after a frozen-lockfile install of the accepted candidate. Counts are package-name records, each of which can include more than one version. The graph includes build-time dependencies declared under `dependencies` and installed platform optionals for Windows. Review the per-platform package closure and built output separately before redistribution.

## Direct production declarations

| Workspace                | External dependencies and declared licenses                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| API                      | Fastify 5.2.1, pg 8.23.1, Twilio 6.4.0, ws 8.23.1, Zod 3.25.76 (MIT). zod-to-json-schema 3.25.2 (ISC).  |
| Web                      | React 19.0.0, React DOM 19.0.0, @xyflow/react 12.10.1, Tailwind CSS and @tailwindcss/vite 4.0.14 (MIT). |
| Discovery                | @langchain/core 1.5.3, @langchain/langgraph 1.7.7 and Zod 3.25.76 (MIT).                                |
| Contracts                | Zod 3.25.76 (MIT).                                                                                      |
| Fixtures and persistence | Handovr workspace dependencies. Internal project code is subject to the owner decision below.           |

## Transitives and notice candidates

| Declared license | Package-name records | Noteworthy cases and notice review                                                                                                                                                                                                                           |
| ---------------- | -------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MIT              |                  157 | Most API, client and orchestration packages and their supporting modules. Preserve copyright and license for bundled code as applicable.                                                                                                                     |
| BSD-3-Clause     |                    7 | Includes fast-uri, qs, d3-ease, secure-json-parse and source-map-js. Review distributed notices and non-endorsement terms.                                                                                                                                   |
| ISC              |                   14 | D3 utilities, fastq, semver, picocolors, pg-int8, split2 and direct zod-to-json-schema. Retain applicable license notices.                                                                                                                                   |
| Apache-2.0       |                    2 | detect-libc and ecdsa-sig-formatter. Review license and any bundled upstream NOTICE obligations.                                                                                                                                                             |
| BlueOak-1.0.0    |                    1 | graceful-fs. Review the included license or URL notice for the actual distribution.                                                                                                                                                                          |
| MPL-2.0          |                    2 | lightningcss and lightningcss-win32-x64-msvc 1.29.2. These arise through web build tooling. Check deployment-platform binaries, actual distribution, notices and applicable file-level source obligations. [MPL 2.0](https://www.mozilla.org/en-US/MPL/2.0/) |
| Unclassified     |           0 reported | The installed report has no unknown group. Check distributed file/license coverage separately, including target platform optional modules and dependencies vendored upstream.                                                                                |

For proposed notices, gather exact component/version, upstream copyright, license text, any NOTICE file, shipped file/bundle and source offer or link where applicable. The standard Studio package includes bundled browser code, and server bundles can include runtime dependencies. Build dependencies, external SaaS, provider marks, and system font references have separate treatment. The repository has no tracked bundled font, third-party logo/asset manifest, or demo audio/video. CSS uses local/system fallback fonts including Inter, Segoe UI and Consolas. Confirm rights for any icon, screenshot, brand reference or media added to the final package. Keep provider service terms and attribution obligations in the release review.

## Project license proposal

The competition requires a public repository with a recognizable open-source license. The owner can choose [MIT](https://opensource.org/license/mit) for a short permissive grant with notice conditions, or [Apache-2.0](https://opensource.org/license/apache-2-0) for an explicit patent grant with license and notice terms. Proposed default is MIT after ownership and distribution review. Keep the project private until the owner confirms authority, selects the license, approves any notices and independently verifies platform detection. No final project license has been selected. [Competition requirements](competition-requirements.md) · [Owner decisions](owner-decision-register.md)
