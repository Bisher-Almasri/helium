# Helium for VS Code

Language support for `.he` files.

- **Errors and warnings** from the compiler as you type, including unsaved changes and files loaded with `use`
- **Highlighting**, also in Markdown code blocks marked `he`
- **Completion** for names in scope, what other files offer, members, methods, types, and the missing cases of a `match`
- **Hover, parameter hints and inferred types**
- **Go to definition, find references, rename and symbol search**, across files
- **Quick fixes** for a missing `match` case, a missing return type and a missing `math.`
- **Formatting**, the same as `helium fmt`
- **Run File**, **Run Tests in File**, **Build File** and **Show LLVM IR**, from the ▷ button or the command palette

## Installing

You need Node.js and the `code` command (in VS Code: *Shell Command: Install 'code' command in PATH*).

```bash
cd editors/vscode
npm run install-local
```

Then reload VS Code.

## Finding the compiler

The extension uses `build/helium` in the workspace, then `helium` on the `PATH`.
Without one, there is only highlighting. It has to know `helium lsp`, so it can't be older than the extension.
After building a new one, use **Restart Language Server**.

Until you trust a workspace, its own `build/helium` isn't used.

`use <...>` is resolved from `HELIUM_HOME` if it is set, and otherwise from the directory above the
compiler that contains `std`.

## Settings

| Setting | Default | |
|---|---|---|
| `helium.compilerPath` | empty | Path to the compiler |
| `helium.check` | `onType` | When to check for errors: `onType`, `onSave` or `off` |
| `helium.inlayHints.types` | `true` | Show inferred types after `let`, and for the parameters of functions without a name |

To see errors from your own tasks, use the problem matcher `$helium`.

## Limits

- After a syntax error, the statement that it is in is left out until it is fixed.
- Checking doesn't link, so a missing C function only shows up when building.
- Build File writes the program and its `.ll` file next to the source file.

## Working on it

There is no build step and there are no dependencies. Open this folder in VS Code and press F5.

- The language server is [`compiler/server/`](../../compiler/server), in Helium. Everything about the language is there
- `src/client.js` starts it, and passes messages on
- `src/extension.js` connects that to VS Code
- `src/compiler.js` finds the compiler, and builds programs
- `syntaxes/helium.tmLanguage.json` is the highlighting before the server answers. **Change it with the language**

```bash
npm test    # or: node spec/run.js <repository> <compiler>
```

The tests ask the real server. They also open every `.he` file in the repository: it must find the same errors as the
command line, and know what every name in a valid program is.
