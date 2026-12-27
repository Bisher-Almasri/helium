#!/bin/sh
# Makes a directory with everything that Helium needs to run, apart from `clang`.
#
#     ./package.sh <new directory>
#
# It can be moved anywhere: the compiler finds `std` in the directory above its own.

set -eu

if [ $# -ne 1 ] || [ -e "$1" ]; then
    echo "usage: ./package.sh <new directory>" >&2
    exit 1
fi
root=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1/bin"
package=$(cd "$1" && pwd)

"$root/bootstrap.sh"

echo "== package"
# The bootstrap makes a compiler that shows where its own errors come from. This one is faster.
HELIUM_HOME=$root "$root/build/helium" build --release -o "$package/bin/helium" "$root/compiler/helium.he"
rm "$package/bin/helium.ll"
cp -R "$root/std" "$root/LICENSE" "$package"
echo "$package"
