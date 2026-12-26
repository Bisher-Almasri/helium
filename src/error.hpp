#pragma once

#include <stdexcept>
#include <string>

// A position in a source file. Line and column start at 1.
struct Loc
{
    const std::string* file = nullptr;
    int line = 1;
    int col = 1;
};

inline std::string locToString(const Loc& loc)
{
    return *loc.file + ":" + std::to_string(loc.line) + ":" + std::to_string(loc.col);
}

// Thrown by every stage of the compiler; main() prints it as `file:line:col: error: message`.
struct CompileError : std::runtime_error
{
    CompileError(const Loc loc, const std::string& message) : std::runtime_error(message), loc(loc)
    {
    }

    Loc loc;
};
