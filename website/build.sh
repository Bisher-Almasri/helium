#!/bin/sh
# Makes the website: the front page, and the documentation from docs/, which a Helium program turns into pages.
#
#     website/build.sh [output directory]     build/website if left out
#
# To look at it: python3 -m http.server --directory build/website

set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
out=${1:-$root/build/website}
github=https://github.com/Bisher-Almasri/helium
mkdir -p "$out" "$root/build"
out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

HELIUM_HOME=$root "$root/build/helium" build --release -o "$work/site" "$root/examples/site/site.he"

# page <file> <title> <order>
# GitHub shows such settings as a table, so they aren't in the files themselves.
page() {
    { printf -- '---\ntitle: %s\norder: %s\n---\n' "$2" "$3"; sed \
        -e "s|(\.\./README\.MD#installing)|($github#installing)|g" \
        -e "s|(\.\./\(examples\))|($github/tree/main/\1)|g" \
        -e "s|(\.\./\(editors/vscode\))|($github/tree/main/\1)|g" "$root/docs/$1"; } > "$work/docs/$1"
}
mkdir "$work/docs"
cp -R "$root/docs/std" "$work/docs"
page tutorial.md Tutorial 1
page reference.md Reference 2
page compatibility.md Compatibility 3
page std/README.md Overview 4

"$work/site" --title Helium --header "$root/website/header.html" "$work/docs" "$out/docs"
cp "$root/website/index.html" "$root/website/logo.svg" "$root/website/base.css" "$root/website/search.js" "$out"
# In place of the plain one that the program comes with
sed 's|url("base.css")|url("../base.css")|' "$root/website/docs.css" > "$out/docs/style.css"
echo "$out"
