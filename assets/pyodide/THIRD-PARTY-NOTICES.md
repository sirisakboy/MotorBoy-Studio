# Pyodide runtime licensing and third-party notices

MotorBoy Studio bundles the unmodified browser runtime assets from the npm
package `pyodide@0.26.4`, served from this same origin. The package metadata
identifies that JavaScript package as Apache-2.0, while the Pyodide 0.26.4
project documentation and repository identify the overall Pyodide project as
MPL-2.0. Both complete upstream license texts are included here; this notice
keeps the distinction rather than treating one identifier as overriding the
other.

## Included license texts

- `LICENSE-APACHE-2.0` — Apache License 2.0, declared by the Pyodide npm package
  metadata for `pyodide@0.26.4`.
- `LICENSE-MPL-2.0` — Mozilla Public License 2.0, used by the Pyodide project.
- `LICENSE-STACKFRAME-MIT` — StackFrame code bundled in `pyodide.js` from
  Pyodide's vendored JavaScript source.
- `LICENSE-EMSCRIPTEN` — Emscripten 3.1.58 runtime license for the generated
  WebAssembly JavaScript loader/runtime.
- `LICENSE-PYTHON-PSF-2.0` — CPython 3.12.1 license for the bundled Python
  standard library; the upstream license file also carries notices for Python
  components and third-party code.

Upstream source references:

- Pyodide 0.26.4 project and runtime: <https://github.com/pyodide/pyodide/tree/0.26.4>
- Pyodide JavaScript package metadata: <https://github.com/pyodide/pyodide/blob/0.26.4/src/js/package.json>
- StackFrame vendor source: <https://github.com/pyodide/pyodide/tree/0.26.4/src/js/vendor/stackframe>
- Emscripten 3.1.58: <https://github.com/emscripten-core/emscripten/tree/3.1.58>
- CPython 3.12.1: <https://github.com/python/cpython/tree/v3.12.1>
- Pyodide 0.26.4 license documentation: <https://pyodide.org/en/0.26.4/project/about.html#license>

The runtime is pinned to the local files below; no CDN, package installer, or
user-code network access is enabled. These hashes verify the copied runtime
artifacts, not the license texts:

| File | SHA-256 |
| --- | --- |
| `pyodide.js` | `c0069107621d5b942a659e737a12e774cc0451feaa2256f475d72e071d844ec7` |
| `pyodide.js.map` | `a3c287f36c7b01132a6baa2f0a74a86fcc143b0b5318c8abb92bfa376598f2fc` |
| `pyodide.asm.js` | `919560652ed3dad3707cb3a394785da1e046fb13dc0defa162058ff230cb7eed` |
| `pyodide.asm.wasm` | `b7e66a19427a55010ac3367c1b6c64b893f9826f783412945fdf0c3337f3bc94` |
| `pyodide-lock.json` | `cd50b49de944c579045e122fe8628b31f9ce446379f032f36c05e273d38766e0` |
| `python_stdlib.zip` | `72894522b791858b9d613ac786b951d8b5094035dcf376313ea24a466810f336` |

The Pyodide lock file reports Python 3.12.1 and Emscripten 3.1.58. Optional
Pyodide packages and package installation are not enabled. Preserve these
notices when redistributing the bundled runtime. This is a provenance summary,
not a legal opinion or a substitute for reviewing the full upstream release
and any additional third-party notices applicable to a downstream build.
