#pragma once

#include "error.hpp"

#include <string>
#include <vector>

struct NodeStruct;
struct NodeEnum;

struct Type
{
    enum class Kind
    {
        VOID,
        INT,
        BYTE,
        BOOL,
        STRING,
        FUNC,
        POINTER,
        LIST,
        STRUCT,
        ENUM,
        // The name of a struct or enum. The checker turns these into STRUCT or ENUM before it does
        // anything else.
        NAMED,
        // C's 32-bit int. Only allowed in `extern fn` signatures, where it converts to and from
        // INT, so no expression ever has this type.
        C_INT,
    };

    Kind kind;

    // Only used by FUNC
    std::vector<const Type*> params{};
    const Type* ret = nullptr;

    // What a POINTER points to, or what a LIST contains
    const Type* elem = nullptr;

    // Only used by NAMED, STRUCT and ENUM
    std::string name{};
    Loc loc{};
    const NodeStruct* struct_decl = nullptr;
    const NodeEnum* enum_decl = nullptr;

    [[nodiscard]] bool is(const Kind k) const
    {
        return kind == k;
    }
};

inline const Type VOID_T{Type::Kind::VOID};
inline const Type INT_T{Type::Kind::INT};
inline const Type BYTE_T{Type::Kind::BYTE};
inline const Type BOOL_T{Type::Kind::BOOL};
inline const Type STRING_T{Type::Kind::STRING};
inline const Type C_INT_T{Type::Kind::C_INT};
inline const Type BYTE_POINTER_T{.kind = Type::Kind::POINTER, .elem = &BYTE_T};

inline bool sameType(const Type* a, const Type* b)
{
    if (a->kind != b->kind)
        return false;

    switch (a->kind)
    {
    case Type::Kind::POINTER:
    case Type::Kind::LIST:
        return sameType(a->elem, b->elem);
    case Type::Kind::STRUCT:
        return a->struct_decl == b->struct_decl;
    case Type::Kind::ENUM:
        return a->enum_decl == b->enum_decl;
    case Type::Kind::FUNC:
        break;
    default:
        return true;
    }

    if (a->params.size() != b->params.size() || !sameType(a->ret, b->ret))
        return false;
    for (size_t i = 0; i < a->params.size(); i++)
    {
        if (!sameType(a->params[i], b->params[i]))
            return false;
    }
    return true;
}

inline std::string typeToString(const Type* type)
{
    switch (type->kind)
    {
    case Type::Kind::VOID:
        return "void";
    case Type::Kind::INT:
        return "int";
    case Type::Kind::BYTE:
        return "byte";
    case Type::Kind::BOOL:
        return "bool";
    case Type::Kind::STRING:
        return "string";
    case Type::Kind::C_INT:
        return "c_int";
    case Type::Kind::POINTER:
        return "*" + typeToString(type->elem);
    case Type::Kind::LIST:
        return "list<" + typeToString(type->elem) + ">";
    case Type::Kind::STRUCT:
    case Type::Kind::ENUM:
    case Type::Kind::NAMED:
        return type->name;
    case Type::Kind::FUNC:
        break;
    }

    std::string result = "func(";
    for (size_t i = 0; i < type->params.size(); i++)
    {
        if (i > 0)
            result += ", ";
        result += typeToString(type->params[i]);
    }
    return result + ") -> " + typeToString(type->ret);
}
