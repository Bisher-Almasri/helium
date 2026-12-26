# Helium for VS Code

Language support for `.he` files.

- **Errors and warnings** from the compiler as you type, including unsaved changes and files loaded with `use`
- **Highlighting**, also in Markdown code blocks marked `he`
- **Completion** for names in scope, what other files offer, members, methods, types, and the missing cases of a `match`
- **Hover, parameter hints and inferred types**
- **Go to definition, find references, rename and symbol search**, across files
- **Quick fixes** for a missing `match` case, a missing return type and a missing `math.`
- **Formatting** of indentation and stray whitespace
- **Run File**, **Build File** and **Show LLVM IR**, from the ▷ button or the command palette

## Installing

You need Node.js and the `code` command (in VS Code: *Shell Command: Install 'code' command in PATH*).

```bash
cd editors/vscode
npm run install-local
```

Then reload VS Code.

## Finding the compiler

The extension uses `build/helium` in the workspace, then `helium` on the `PATH`.
Without it everything works except errors and the three commands.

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

- After `if (p.next)`, `let q = p.next` shows no type: the extension doesn't follow which pointers were checked. The compiler does.
- Other errors only show once there are no syntax errors left.
- Checking doesn't link, so a missing C function only shows up when building.
- Run File builds in a temporary directory. Build File writes the program and its `.ll` file next to
  the source file.

## Working on it

There is no build step and there are no dependencies. Open this folder in VS Code and press F5.

- `src/analyzer.js` reads code that may be half-typed. It follows the compiler's tokenizer, parser and
  checker, so **change it when the language changes**, along with `syntaxes/helium.tmLanguage.json`.
- `src/project.js` follows `use` between files
- `src/formatter.js` formats
- `src/compiler.js` finds and runs the compiler
- `src/extension.js` connects them to VS Code

```bash
npm test    # or: node spec/run.js <repository> <compiler>
```

The tests run over every `.he` file in the repository. For each program that the compiler accepts, the
analyzer must resolve every name and know every type, so a language change that it doesn't follow
makes them fail.
