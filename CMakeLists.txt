cmake_minimum_required(VERSION 3.20)
project(helium)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Homebrew's llvm is keg-only, so CMake doesn't look there by default.
find_package(LLVM REQUIRED CONFIG PATHS /opt/homebrew/opt/llvm /usr/local/opt/llvm)

message(STATUS "Found LLVM ${LLVM_PACKAGE_VERSION}")
message(STATUS "LLVM include dir: ${LLVM_INCLUDE_DIRS}")
message(STATUS "LLVM library dir: ${LLVM_LIBRARY_DIRS}")
message(STATUS "LLVM used config from: ${LLVM_DIR}")

include_directories(${LLVM_INCLUDE_DIRS})
add_definitions(${LLVM_DEFINITIONS})

set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} ${LLVM_CXXFLAGS}")

# Define your sources
add_executable(hlc
        src/main.cpp
        src/error.hpp
        src/types.hpp
        src/tokenization.hpp
        src/parser.hpp
        src/loader.hpp
        src/checker.hpp
        src/dump.hpp
        src/generation.hpp
        src/arena.hpp
)

# `use <std.io>` loads std/io.he from here, unless HELIUM_HOME is set when hlc runs.
target_compile_definitions(hlc PRIVATE HELIUM_HOME="${CMAKE_SOURCE_DIR}")

# Link whichever LLVM find_package located, instead of a hardcoded path/version.
# The imported targets bring in their own system libraries (zlib, zstd, ...).
if (LLVM_LINK_LLVM_DYLIB)
    target_link_libraries(hlc PRIVATE LLVM)
else ()
    llvm_map_components_to_libnames(LLVM_LIBS core support targetparser)
    target_link_libraries(hlc PRIVATE ${LLVM_LIBS})
endif ()

# The same compiler, written in Helium and built by hlc
file(GLOB_RECURSE HELIUM_SOURCES CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/compiler/*.he ${CMAKE_SOURCE_DIR}/std/*.he)
add_custom_command(OUTPUT ${CMAKE_BINARY_DIR}/helium
        COMMAND hlc ${CMAKE_SOURCE_DIR}/compiler/helium.he
        DEPENDS hlc ${HELIUM_SOURCES}
        WORKING_DIRECTORY ${CMAKE_BINARY_DIR}
        COMMENT "Building the Helium compiler with hlc"
        VERBATIM)
add_custom_target(helium_compiler ALL DEPENDS ${CMAKE_BINARY_DIR}/helium)

# Run with `ctest`, or directly: python3 tests/run.py build/hlc
enable_testing()
find_package(Python3 COMPONENTS Interpreter)
if (Python3_FOUND)
    set(HELIUM ${CMAKE_BINARY_DIR}/helium)
    add_test(NAME hlc
            COMMAND ${Python3_EXECUTABLE} ${CMAKE_SOURCE_DIR}/tests/run.py $<TARGET_FILE:hlc>)
    add_test(NAME helium
            COMMAND ${Python3_EXECUTABLE} ${CMAKE_SOURCE_DIR}/tests/run.py ${HELIUM})
    add_test(NAME compare
            COMMAND ${Python3_EXECUTABLE} ${CMAKE_SOURCE_DIR}/tests/compare.py $<TARGET_FILE:hlc> ${HELIUM})
endif ()
