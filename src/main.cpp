//
// Created by Bisher Almasri on 2025-06-10.
//

#include "arena.hpp"
#include "checker.hpp"
#include "dump.hpp"
#include "error.hpp"
#include "generation.hpp"
#include "loader.hpp"

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>

// On macOS, go through xcrun: it picks Apple's clang, which knows where the system libraries are.
// The first clang on the PATH may be another one that doesn't, such as Homebrew's.
#ifdef __APPLE__
constexpr auto CLANG = "xcrun clang";
#else
constexpr auto CLANG = "clang";
#endif

static std::string compileToIR(const std::string& path, const std::string& triple,
                               ArenaAllocator& allocator)
{
    Loader loader(allocator);
    NodeProg prog = loader.load(path);

    Checker checker(prog, allocator);
    checker.check();

    Generator generator(prog, triple);
    return generator.genProgram();
}

// What a stage makes of the program, as text
static std::string dumpStage(const std::string& path, const std::string& stage,
                             ArenaAllocator& allocator)
{
    Loader loader(allocator);
    if (stage == "tokens")
        return dumpTokens(loader.readTokens(path, {}));

    NodeProg prog = loader.load(path);
    if (stage == "types")
        Checker(prog, allocator).check();
    return TreeDumper(stage == "types").dump(prog);
}

int main(int argc, char* argv[])
{
    const std::string dump = argc == 4 && std::string(argv[1]) == "--dump" ? argv[2] : "";
    if (argc != 2 && dump != "tokens" && dump != "tree" && dump != "types")
    {
        std::cerr << "Usage: " << argv[0] << " [--dump tokens|tree|types] <filename>" << std::endl;
        return EXIT_FAILURE;
    }

    const std::string path = argv[argc - 1];
    const std::string exe_filename = std::filesystem::path(path).stem().string();
    const std::string ir_filename = exe_filename + ".ll";

    if (std::error_code error; !std::filesystem::is_regular_file(path, error))
    {
        std::cerr << "Error: Could not open file " << path << std::endl;
        return EXIT_FAILURE;
    }

    const std::string triple = targetTriple();
    // Owns the tree and the file names in error locations, so it has to outlive the errors too.
    ArenaAllocator allocator;
    std::string ir;
    try
    {
        if (!dump.empty())
        {
            std::cout << dumpStage(path, dump, allocator);
            return EXIT_SUCCESS;
        }
        ir = compileToIR(path, triple, allocator);
    }
    catch (const CompileError& error)
    {
        std::cerr << locToString(error.loc) << ": error: " << error.what() << std::endl;
        return EXIT_FAILURE;
    }
    catch (const std::logic_error& error)
    {
        std::cerr << "Internal compiler error: " << error.what() << std::endl;
        return EXIT_FAILURE;
    }

    {
        std::ofstream file(ir_filename);
        if (!file.is_open())
        {
            std::cerr << "Error: Could not create " << ir_filename << std::endl;
            return EXIT_FAILURE;
        }
        file << ir;
    }

    const std::string clang_cmd =
        std::string(CLANG) + " --target=" + triple + " -o " + exe_filename + " " + ir_filename;

    std::cout << "Executing: " << clang_cmd << std::endl;
    if (const int clang_result = system(clang_cmd.c_str()); clang_result != 0)
    {
        std::cerr << "clang failed with error " << clang_result << std::endl;
        return EXIT_FAILURE;
    }
    return EXIT_SUCCESS;
}
