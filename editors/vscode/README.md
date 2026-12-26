# Helium for VS Code

Language support for `.he` files.

- **Errors** from `hlc` as you type, including unsaved changes and files loaded with `use`
- **Highlighting**, also in Markdown code blocks marked `he`
- **Completion** for names in scope, members, types, and the missing cases of a `match`
- **Hover, parameter hints and inferred types**
- **Go to definition, find references, rename and symbol search**, across files
- **Quick fixes** for a missing `match` case and a missing return type
- **Formatting** of indentation and stray whitespace
- **Run File**, **Build File** and **Show LLVM IR**, from the ▷ button or the command palette

## Installing

You need Node.js and the `code` command (in VS Code: *Shell Command: Install 'code' command in PATH*).

```bash
cd editors/vscode
npm run install-local
```

Then reload VS Code.

## Finding hlc

The extension uses `build/hlc` or `cmake-build-*/hlc` in the workspace, then `hlc` on the `PATH`.
Without `hlc` everything works except errors and the three commands.

`use <...>` is resolved from `HELIUM_HOME` if it is set, and otherwise from the directory above `hlc`
that contains `std`.

## Settings

| Setting | Default | |
|---|---|---|
| `helium.compilerPath` | empty | Path to `hlc` |
| `helium.check` | `onType` | When to check for errors: `onType`, `onSave` or `off` |
| `helium.inlayHints.types` | `true` | Show inferred types after `let` |

To see `hlc`'s errors from your own tasks, use the problem matcher `$hlc`.

## Limits

- `hlc` stops at the first error, so only one shows at a time.
- Checking doesn't link, so a missing C function only shows up when building.
- Run File builds in a temporary directory. Build File writes the program and its `.ll` file next to
  the source file.

## Working on it

There is no build step and there are no dependencies. Open this folder in VS Code and press F5.

- `src/analyzer.js` reads code that may be half-typed. It follows the compiler's tokenizer, parser and
  checker, so **change it when the language changes**, along with `syntaxes/helium.tmLanguage.json`.
- `src/project.js` follows `use` between files
- `src/formatter.js` formats
- `src/compiler.js` finds and runs `hlc`
- `src/extension.js` connects them to VS Code

```bash
npm test    # or: node spec/run.js <repository> <hlc>
```

The tests run over every `.he` file in the repository. For each program that `hlc` accepts, the
analyzer must resolve every name and know every type, so a language change that it doesn't follow
makes them fail.
