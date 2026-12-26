#pragma once

#include "parser.hpp"

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <optional>
#include <set>
#include <sstream>

// Where `use <...>` looks for files. HELIUM_HOME in the environment overrides the directory that
// hlc was built from.
inline std::filesystem::path libraryDir()
{
    const char* home = std::getenv("HELIUM_HOME");
    return home ? home : HELIUM_HOME;
}

// Parses the main file and every file it uses, directly or not. All of them share one namespace.
class Loader
{
  public:
    explicit Loader(ArenaAllocator& allocator) : m_allocator(allocator)
    {
    }

    // `path` has to exist.
    NodeProg load(const std::filesystem::path& path)
    {
        loadFile(path, {}, true);
        return std::move(m_prog);
    }

    // The result points at the arena for its file name.
    std::vector<Token> readTokens(const std::filesystem::path& path, const Loc used_at)
    {
        std::ifstream input(path, std::ios::binary);
        if (!input.is_open())
            throw CompileError(used_at, "can't open `" + path.string() + "`");
        std::stringstream source;
        source << input.rdbuf();

        const std::string* name = m_allocator.emplace<std::string>(path.string());
        return Tokenizer(source.str(), name).tokenize();
    }

  private:
    void loadFile(const std::filesystem::path& path, const Loc used_at, const bool is_main)
    {
        std::error_code error;
        const std::filesystem::path canonical = std::filesystem::canonical(path, error);
        if (error || !std::filesystem::is_regular_file(canonical, error))
            throw CompileError(used_at, "can't find `" + path.string() + "`");

        // Load each file once, even if two files use each other.
        if (!m_loaded.insert(canonical).second)
            return;

        Parser parser(readTokens(path, used_at), m_allocator, m_prog);
        for (const NodeUse& use : parser.parseFile(is_main))
        {
            const std::filesystem::path base = use.is_library ? libraryDir() : path.parent_path();
            loadFile((base / use.path).lexically_normal(), use.loc, false);
        }
    }

    ArenaAllocator& m_allocator;
    NodeProg m_prog;
    std::set<std::filesystem::path> m_loaded;
};
