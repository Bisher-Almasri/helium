//
// Created by balma on 6/11/25.
//
#pragma once

#include "arena.hpp"
#include "tokenization.hpp"
#include "types.hpp"

#include <cstdint>
#include <limits>
#include <optional>
#include <string>
#include <utility>
#include <variant>
#include <vector>

// Lets std::visit take one lambda per alternative.
template <class... Ts> struct overloaded : Ts...
{
    using Ts::operator()...;
};
template <class... Ts> overloaded(Ts...) -> overloaded<Ts...>;

struct NodeExpr;
struct NodeStmt;
struct NodeFn;
struct NodeVariant;

// One declared variable or parameter. The checker links every use of a name to its Var, so the
// generator never has to look names up.
struct Var
{
    std::string name;
    const Type* type;
};

struct NodeIntLit
{
    int64_t value;
};

struct NodeBoolLit
{
    bool value;
};

struct NodeStringLit
{
    std::string value;
};

struct NodeByteLit
{
    uint8_t value;
};

struct NodeNull
{
};

struct NodeIdent
{
    std::string name;

    // Filled in by the checker; exactly one is set.
    const Var* var = nullptr;
    const NodeFn* fn = nullptr;
};

// base.name
struct NodeField
{
    NodeExpr* base;
    Token name;

    // Filled in by the checker
    enum class Kind
    {
        STRUCT_FIELD, // through a pointer, if that is what the base is
        LENGTH,       // of a string or list
        DATA,         // the `ptr` of a string
        VARIANT,      // Enum.Variant; the base is a type, not a value
    };
    Kind kind = Kind::STRUCT_FIELD;
    size_t index = 0;
    const NodeVariant* variant = nullptr;
};

struct NodeIndex
{
    NodeExpr* base;
    NodeExpr* index;
};

// base[from:to]
struct NodeSlice
{
    NodeExpr* base;
    NodeExpr* from; // null for the start
    NodeExpr* to;   // null for the end
};

struct NodeCall
{
    NodeExpr* callee;
    std::vector<NodeExpr*> args;

    // Filled in by the checker. Everything but FUNCTION has a NodeField as its callee.
    enum class Kind
    {
        FUNCTION,
        VARIANT, // Enum.Variant(...)
        PUSH,    // list.push(...)
        POP,     // list.pop()
    };
    Kind kind = Kind::FUNCTION;
};

// int(...), byte(...) or string(...)
struct NodeCast
{
    const Type* type;
    std::vector<NodeExpr*> args;
};

// [a, b, c]
struct NodeListLit
{
    std::vector<NodeExpr*> items;
};

// Name { field: value }
struct NodeStructLit
{
    struct Field
    {
        Token name;
        NodeExpr* value;
        size_t index = 0; // filled in by the checker
    };

    Type* type;
    std::vector<Field> fields;
};

// Copies a value to the heap and returns a pointer to it
struct NodeNew
{
    NodeExpr* value;
};

// exit, print or println
struct NodeBuiltinCall
{
    TokenType builtin;
    NodeExpr* arg;
};

// `-`, `!` or `*`
struct NodeUnExpr
{
    TokenType op;
    NodeExpr* operand;
};

struct NodeBinExpr
{
    Token op;
    NodeExpr* lhs;
    NodeExpr* rhs;
};

struct NodeExpr
{
    Loc loc;
    std::variant<NodeIntLit*, NodeByteLit*, NodeBoolLit*, NodeStringLit*, NodeNull*, NodeIdent*,
                 NodeField*, NodeIndex*, NodeSlice*, NodeCall*, NodeBuiltinCall*, NodeCast*,
                 NodeListLit*, NodeStructLit*, NodeNew*, NodeUnExpr*, NodeBinExpr*>
        var;
    const Type* type = nullptr; // filled in by the checker
};

struct NodeStmtLet
{
    Token ident;
    const Type* type; // null if it should be inferred
    NodeExpr* expr;
    const Var* var = nullptr; // filled in by the checker
};

struct NodeStmtAssign
{
    NodeExpr* target; // a variable, a field, a list element or a `*pointer`
    NodeExpr* expr;
};

struct NodeStmtExpr
{
    NodeExpr* expr;
};

struct NodeStmtReturn
{
    NodeExpr* expr; // null for a bare `->`
};

struct NodeStmtBreak
{
};

struct NodeStmtContinue
{
};

struct NodeScope
{
    std::vector<NodeStmt*> stmts;
};

struct NodeStmtIf
{
    NodeExpr* cond;
    NodeScope* scope;
    NodeStmt* else_stmt; // a NodeScope for `else`, a NodeStmtIf for `elif`, or null
};

struct NodeStmtWhile
{
    NodeExpr* cond;
    NodeScope* scope;
};

struct NodeMatchArm
{
    Token ident;
    std::vector<Token> bindings; // empty if the variant's values are ignored
    NodeScope* scope;

    // Filled in by the checker
    const NodeVariant* variant = nullptr;
    std::vector<const Var*> vars{}; // one for each binding; null for `_`
};

struct NodeStmtMatch
{
    NodeExpr* value; // an enum, or a pointer to one
    std::vector<NodeMatchArm> arms;
    NodeScope* else_scope; // or null
};

struct NodeStmt
{
    Loc loc;
    std::variant<NodeStmtLet*, NodeStmtAssign*, NodeStmtExpr*, NodeStmtReturn*, NodeStmtBreak*,
                 NodeStmtContinue*, NodeScope*, NodeStmtIf*, NodeStmtWhile*,
                 NodeStmtMatch*>
        var;
};

struct NodeParam
{
    Token ident;
    const Type* type;
    const Var* var = nullptr; // filled in by the checker
};

struct NodeFn
{
    Token ident;
    std::vector<NodeParam> params;
    const Type* ret;

    // The FUNC type that callers see. In an extern function, params and ret may say `c_int` where
    // this says `int`.
    const Type* type;

    bool is_extern;

    // Exactly one is set, or neither for an extern function.
    NodeScope* body = nullptr;
    NodeExpr* body_expr = nullptr; // fn f() -> int = expr
};

struct NodeStructField
{
    Token ident;
    const Type* type;
};

struct NodeStruct
{
    Token ident;
    std::vector<NodeStructField> fields;
};

struct NodeVariant
{
    Token ident;
    std::vector<NodeStructField> fields;
    size_t index;
};

struct NodeEnum
{
    Token ident;
    std::vector<NodeVariant*> variants;
};

// use <std.io> or use "file.he"
struct NodeUse
{
    Loc loc;
    std::string path; // `std/io.he` or `file.he`
    bool is_library;
};

// The whole program: the declarations of every file, and the statements of the main one.
struct NodeProg
{
    std::vector<NodeStruct*> structs;
    std::vector<NodeEnum*> enums;
    std::vector<Type*> named_types; // every NAMED type, for the checker to resolve
    std::vector<NodeFn*> fns;
    std::vector<NodeStmt*> stmts;
};

// Whether an expression refers to a place in memory, and so can be assigned to. Only
// works once the checker has seen it.
inline bool isAddressable(const NodeExpr* expr)
{
    if (const auto* ident = std::get_if<NodeIdent*>(&expr->var))
        return (*ident)->var != nullptr;
    if (const auto* unary = std::get_if<NodeUnExpr*>(&expr->var))
        return (*unary)->op == TokenType::STAR;
    if (const auto* index = std::get_if<NodeIndex*>(&expr->var))
        return (*index)->base->type->is(Type::Kind::LIST);
    if (const auto* field = std::get_if<NodeField*>(&expr->var))
    {
        return (*field)->kind == NodeField::Kind::STRUCT_FIELD &&
               ((*field)->base->type->is(Type::Kind::POINTER) ||
                isAddressable((*field)->base));
    }
    return false;
}

class Parser
{
  public:
    // Adds everything it parses to `prog`.
    Parser(std::vector<Token> tokens, ArenaAllocator& allocator, NodeProg& prog)
        : m_tokens(std::move(tokens)), m_allocator(allocator), m_prog(prog)
    {
    }

    // Returns the files that this one uses.
    std::vector<NodeUse> parseFile(const bool is_main)
    {
        std::vector<NodeUse> uses;
        while (peek().type != TokenType::END_OF_FILE)
        {
            switch (peek().type)
            {
            case TokenType::FN:
            case TokenType::EXTERN:
                m_prog.fns.push_back(parseFn());
                break;
            case TokenType::STRUCT:
                m_prog.structs.push_back(parseStruct());
                break;
            case TokenType::ENUM:
                m_prog.enums.push_back(parseEnum());
                break;
            case TokenType::USE:
                uses.push_back(parseUse());
                break;
            default:
                if (!is_main)
                {
                    throw CompileError(peek().loc, "a file that is loaded with `use` can only "
                                                   "contain declarations, not statements");
                }
                m_prog.stmts.push_back(parseStatement());
            }
        }
        return uses;
    }

  private:
    // --- Declarations and types ---

    NodeUse parseUse()
    {
        const Token use = expect(TokenType::USE);
        if (peek().type == TokenType::STRING_LIT)
            return {use.loc, consume().value, false};

        if (!tryConsume(TokenType::LESS))
            errExpected("`<` or a file name in quotes");
        std::string path = parsePathPart();
        while (tryConsume(TokenType::DOT))
            path += "/" + parsePathPart();
        expect(TokenType::GREATER);
        return {use.loc, path + ".he", true};
    }

    // A name in `use <...>`, which may be a keyword, as in <std.string>
    std::string parsePathPart()
    {
        for (const auto& [text, keyword] : KEYWORDS)
        {
            if (tryConsume(keyword))
                return text;
        }
        return expect(TokenType::IDENT).value;
    }

    // Parses `name: type` until `close`. The commas are optional, so that each can have its own line.
    std::vector<NodeStructField> parseFields(const TokenType close)
    {
        std::vector<NodeStructField> fields;
        while (peek().type != close)
        {
            const Token ident = expect(TokenType::IDENT);
            expect(TokenType::COLON);
            fields.push_back({ident, parseType()});
            tryConsume(TokenType::COMMA);
        }
        consume();
        return fields;
    }

    NodeStruct* parseStruct()
    {
        expect(TokenType::STRUCT);
        const Token ident = expect(TokenType::IDENT);
        expect(TokenType::OPEN_BRACKET);
        return m_allocator.emplace<NodeStruct>(ident, parseFields(TokenType::CLOSE_BRACKET));
    }

    NodeEnum* parseEnum()
    {
        expect(TokenType::ENUM);
        const Token ident = expect(TokenType::IDENT);
        expect(TokenType::OPEN_BRACKET);
        std::vector<NodeVariant*> variants;
        do
        {
            const Token variant = expect(TokenType::IDENT);
            std::vector<NodeStructField> fields;
            if (tryConsume(TokenType::OPEN_PAREN))
                fields = parseFields(TokenType::CLOSE_PAREN);
            variants.push_back(
                m_allocator.emplace<NodeVariant>(variant, std::move(fields), variants.size()));
            tryConsume(TokenType::COMMA);
        } while (peek().type != TokenType::CLOSE_BRACKET);
        consume();
        return m_allocator.emplace<NodeEnum>(ident, std::move(variants));
    }

    Type* makeNamedType(const Token& ident)
    {
        auto* type = m_allocator.emplace<Type>(Type::Kind::NAMED);
        type->name = ident.value;
        type->loc = ident.loc;
        m_prog.named_types.push_back(type);
        return type;
    }

    NodeFn* parseFn()
    {
        const bool is_extern = tryConsume(TokenType::EXTERN).has_value();
        expect(TokenType::FN);
        const Token ident = expect(TokenType::IDENT);

        std::vector<NodeParam> params;
        expect(TokenType::OPEN_PAREN);
        while (peek().type != TokenType::CLOSE_PAREN)
        {
            const Token param = expect(TokenType::IDENT);
            expect(TokenType::COLON);
            params.push_back({param, parseType(is_extern)});
            if (!tryConsume(TokenType::COMMA))
                break;
        }
        expect(TokenType::CLOSE_PAREN);

        const Type* ret = &VOID_T;
        if (tryConsume(TokenType::ARROW))
            ret = parseReturnType(is_extern);

        const auto visible = [](const Type* type)
        { return type->is(Type::Kind::C_INT) ? &INT_T : type; };
        auto* type = m_allocator.emplace<Type>(Type::Kind::FUNC);
        for (const NodeParam& param : params)
            type->params.push_back(visible(param.type));
        type->ret = visible(ret);

        auto* fn = m_allocator.emplace<NodeFn>(ident, std::move(params), ret, type, is_extern);
        if (is_extern)
            return fn;

        if (tryConsume(TokenType::EQ))
            fn->body_expr = parseExpression();
        else if (peek().type == TokenType::OPEN_BRACKET)
            fn->body = parseScope();
        else
            errExpected("`{` or `=`");
        return fn;
    }

    const Type* parseType(const bool in_extern = false)
    {
        const Token token = peek();
        switch (token.type)
        {
        case TokenType::INT_TYPE:
            consume();
            return &INT_T;
        case TokenType::BYTE_TYPE:
            consume();
            return &BYTE_T;
        case TokenType::STRING_TYPE:
            consume();
            return &STRING_T;
        case TokenType::STAR:
        {
            consume();
            auto* type = m_allocator.emplace<Type>(Type::Kind::POINTER);
            type->elem = parseType();
            return type;
        }
        case TokenType::IDENT:
        {
            consume();
            if (token.value != "list" || peek().type != TokenType::LESS)
                return makeNamedType(token);

            consume();
            auto* type = m_allocator.emplace<Type>(Type::Kind::LIST);
            type->elem = parseType();
            // In `let x: list<int>= y`, the tokenizer reads `>=`. Leave the `=` for our caller.
            if (peek().type == TokenType::GREATER_EQ)
                m_tokens[m_idx].type = TokenType::EQ;
            else
                expect(TokenType::GREATER);
            return type;
        }
        case TokenType::BOOL_TYPE:
            consume();
            return &BOOL_T;
        case TokenType::C_INT_TYPE:
            if (!in_extern)
                throw CompileError(token.loc, "`c_int` is only allowed in an `extern fn`");
            consume();
            return &C_INT_T;
        case TokenType::FUNC_TYPE:
        {
            consume();
            auto* type = m_allocator.emplace<Type>(Type::Kind::FUNC);
            expect(TokenType::OPEN_PAREN);
            while (peek().type != TokenType::CLOSE_PAREN)
            {
                type->params.push_back(parseType());
                if (!tryConsume(TokenType::COMMA))
                    break;
            }
            expect(TokenType::CLOSE_PAREN);
            type->ret = tryConsume(TokenType::ARROW) ? parseReturnType() : &VOID_T;
            return type;
        }
        default:
            errExpected("a type");
        }
    }

    const Type* parseReturnType(const bool in_extern = false)
    {
        if (tryConsume(TokenType::VOID_TYPE))
            return &VOID_T;
        return parseType(in_extern);
    }

    // --- Expressions ---

    template <typename T> NodeExpr* makeExpr(const Loc loc, T node)
    {
        return m_allocator.emplace<NodeExpr>(loc, m_allocator.emplace<T>(std::move(node)));
    }

    // A newline ends the statement, so an operator or `(` on the next line doesn't continue the
    // expression, unless we are inside parentheses or square brackets.
    [[nodiscard]] bool atExpressionEnd() const
    {
        return peek().newline_before && m_bracket_depth == 0;
    }

    NodeExpr* parseExpression(const int min_prec = 0)
    {
        NodeExpr* lhs = parseUnary();
        while (!atExpressionEnd())
        {
            const std::optional<int> prec = BinPrec(peek().type);
            if (!prec.has_value() || prec.value() < min_prec)
                break;

            const Token op = consume();
            NodeExpr* rhs = parseExpression(prec.value() + 1);
            lhs = makeExpr(lhs->loc, NodeBinExpr{op, lhs, rhs});
        }
        return lhs;
    }

    NodeExpr* parseUnary()
    {
        const Token token = peek();
        if (token.type == TokenType::NEW)
        {
            consume();
            return makeExpr(token.loc, NodeNew{parseUnary()});
        }
        if (token.type == TokenType::NOT || token.type == TokenType::STAR)
        {
            consume();
            return makeExpr(token.loc, NodeUnExpr{token.type, parseUnary()});
        }
        if (token.type == TokenType::MINUS)
        {
            consume();
            // Read `-` and its literal together: the smallest int has no positive counterpart.
            if (peek().type == TokenType::INT_LIT)
                return makeExpr(token.loc, NodeIntLit{parseInt(consume(), true)});
            return makeExpr(token.loc, NodeUnExpr{token.type, parseUnary()});
        }

        NodeExpr* expr = parseTerm();
        while (!atExpressionEnd())
        {
            if (peek().type == TokenType::OPEN_PAREN)
            {
                expr = makeExpr(expr->loc, NodeCall{expr, parseArgs()});
            }
            else if (peek().type == TokenType::OPEN_SQUARE)
            {
                expr = parseIndex(expr);
            }
            else if (tryConsume(TokenType::DOT))
            {
                expr = makeExpr(expr->loc, NodeField{expr, expect(TokenType::IDENT)});
            }
            else
            {
                break;
            }
        }
        return expr;
    }

    // base[index] or base[from:to]
    NodeExpr* parseIndex(NodeExpr* base)
    {
        expect(TokenType::OPEN_SQUARE);
        m_bracket_depth++;
        NodeExpr* from = peek().type == TokenType::COLON ? nullptr : parseExpression();
        NodeExpr* result;
        if (tryConsume(TokenType::COLON))
        {
            NodeExpr* to = peek().type == TokenType::CLOSE_SQUARE ? nullptr : parseExpression();
            result = makeExpr(base->loc, NodeSlice{base, from, to});
        }
        else
        {
            result = makeExpr(base->loc, NodeIndex{base, from});
        }
        m_bracket_depth--;
        expect(TokenType::CLOSE_SQUARE);
        return result;
    }

    std::vector<NodeExpr*> parseArgs()
    {
        expect(TokenType::OPEN_PAREN);
        return parseList(TokenType::CLOSE_PAREN);
    }

    // Parses expressions separated by commas, up to and including `close`.
    std::vector<NodeExpr*> parseList(const TokenType close)
    {
        std::vector<NodeExpr*> items;
        m_bracket_depth++;
        while (peek().type != close)
        {
            items.push_back(parseExpression());
            if (!tryConsume(TokenType::COMMA))
                break;
        }
        m_bracket_depth--;
        expect(close);
        return items;
    }

    // The name was already read.
    NodeExpr* parseStructLit(const Token& name)
    {
        std::vector<NodeStructLit::Field> fields;
        expect(TokenType::OPEN_BRACKET);
        // Newlines count again in here, even if the literal itself is inside parentheses.
        const int outer_depth = std::exchange(m_bracket_depth, 0);
        while (peek().type != TokenType::CLOSE_BRACKET)
        {
            const Token field = expect(TokenType::IDENT);
            expect(TokenType::COLON);
            fields.push_back({field, parseExpression()});
            tryConsume(TokenType::COMMA);
        }
        consume();
        m_bracket_depth = outer_depth;
        return makeExpr(name.loc, NodeStructLit{makeNamedType(name), std::move(fields)});
    }

    NodeExpr* parseParenthesized()
    {
        expect(TokenType::OPEN_PAREN);
        m_bracket_depth++;
        NodeExpr* expr = parseExpression();
        m_bracket_depth--;
        expect(TokenType::CLOSE_PAREN);
        return expr;
    }

    NodeExpr* parseTerm()
    {
        const Token token = peek();
        switch (token.type)
        {
        case TokenType::INT_LIT:
            return makeExpr(token.loc, NodeIntLit{parseInt(consume(), false)});
        case TokenType::TRUE:
        case TokenType::FALSE:
            consume();
            return makeExpr(token.loc, NodeBoolLit{token.type == TokenType::TRUE});
        case TokenType::STRING_LIT:
            return makeExpr(token.loc, NodeStringLit{consume().value});
        case TokenType::CHAR_LIT:
            return makeExpr(token.loc, NodeByteLit{static_cast<uint8_t>(consume().value[0])});
        case TokenType::NULL_:
            consume();
            return makeExpr(token.loc, NodeNull{});
        case TokenType::IDENT:
            consume();
            if (atStructBody())
                return parseStructLit(token);
            return makeExpr(token.loc, NodeIdent{token.value});
        case TokenType::OPEN_SQUARE:
            consume();
            return makeExpr(token.loc, NodeListLit{parseList(TokenType::CLOSE_SQUARE)});
        case TokenType::INT_TYPE:
        case TokenType::BYTE_TYPE:
        case TokenType::STRING_TYPE:
        {
            const Type* type = parseType();
            return makeExpr(token.loc, NodeCast{type, parseArgs()});
        }
        case TokenType::OPEN_PAREN:
            return parseParenthesized();
        case TokenType::EXIT:
        case TokenType::PRINT:
        case TokenType::PRINTLN:
            consume();
            return makeExpr(token.loc, NodeBuiltinCall{token.type, parseParenthesized()});
        default:
            errExpected("an expression");
        }
    }

    // Whether a `{` after a name starts a struct literal, rather than a new scope.
    [[nodiscard]] bool atStructBody() const
    {
        return peek().type == TokenType::OPEN_BRACKET && !atExpressionEnd() &&
               (peek(1).type == TokenType::CLOSE_BRACKET ||
                (peek(1).type == TokenType::IDENT && peek(2).type == TokenType::COLON));
    }

    static int64_t parseInt(const Token& token, const bool negative)
    {
        // The smallest int is one further from zero than the largest.
        const uint64_t limit =
            static_cast<uint64_t>(std::numeric_limits<int64_t>::max()) + (negative ? 1 : 0);

        uint64_t value = 0;
        for (const char c : token.value)
        {
            const uint64_t digit = c - '0';
            if (value > (limit - digit) / 10)
                throw CompileError(token.loc, "number doesn't fit in an int (64 bits)");
            value = value * 10 + digit;
        }
        return static_cast<int64_t>(negative ? 0 - value : value);
    }

    // --- Statements ---

    template <typename T> NodeStmt* makeStmt(const Loc loc, T node)
    {
        return m_allocator.emplace<NodeStmt>(loc, m_allocator.emplace<T>(std::move(node)));
    }

    NodeScope* parseScope()
    {
        const Token open = expect(TokenType::OPEN_BRACKET);
        auto* scope = m_allocator.emplace<NodeScope>();
        while (peek().type != TokenType::CLOSE_BRACKET)
        {
            if (peek().type == TokenType::END_OF_FILE)
            {
                errExpected("`}` to close the `{` at " + std::to_string(open.loc.line) + ":" +
                            std::to_string(open.loc.col));
            }
            scope->stmts.push_back(parseStatement());
        }
        consume();
        return scope;
    }

    NodeStmt* parseStatement()
    {
        const Token token = peek();
        switch (token.type)
        {
        case TokenType::LET:
            return parseLet();
        case TokenType::IF:
            return parseIf();
        case TokenType::WHILE:
        {
            consume();
            NodeExpr* cond = parseParenthesized();
            return makeStmt(token.loc, NodeStmtWhile{cond, parseScope()});
        }
        case TokenType::BREAK:
            consume();
            return makeStmt(token.loc, NodeStmtBreak{});
        case TokenType::CONTINUE:
            consume();
            return makeStmt(token.loc, NodeStmtContinue{});
        case TokenType::OPEN_BRACKET:
            return m_allocator.emplace<NodeStmt>(token.loc, parseScope());
        case TokenType::ARROW:
        {
            consume();
            // The value has to start on the same line; otherwise this is a bare `->`.
            const bool bare = peek().newline_before || peek().type == TokenType::CLOSE_BRACKET ||
                              peek().type == TokenType::END_OF_FILE;
            return makeStmt(token.loc, NodeStmtReturn{bare ? nullptr : parseExpression()});
        }
        case TokenType::FN:
        case TokenType::EXTERN:
            throw CompileError(token.loc, "functions can only be declared at the top level");
        case TokenType::STRUCT:
        case TokenType::ENUM:
            throw CompileError(token.loc, "types can only be declared at the top level");
        case TokenType::USE:
            throw CompileError(token.loc, "`use` is only allowed at the top level");
        case TokenType::MATCH:
            return parseMatch();
        default:
            break;
        }

        if (!startsExpression(token.type))
            errExpected("a statement");
        NodeExpr* expr = parseExpression();
        if (tryConsume(TokenType::EQ))
            return makeStmt(token.loc, NodeStmtAssign{expr, parseExpression()});
        return makeStmt(token.loc, NodeStmtExpr{expr});
    }

    static bool startsExpression(const TokenType type)
    {
        switch (type)
        {
        case TokenType::IDENT:
        case TokenType::INT_LIT:
        case TokenType::STRING_LIT:
        case TokenType::CHAR_LIT:
        case TokenType::TRUE:
        case TokenType::FALSE:
        case TokenType::NULL_:
        case TokenType::NEW:
        case TokenType::OPEN_PAREN:
        case TokenType::OPEN_SQUARE:
        case TokenType::MINUS:
        case TokenType::STAR:
        case TokenType::NOT:
        case TokenType::INT_TYPE:
        case TokenType::BYTE_TYPE:
        case TokenType::STRING_TYPE:
        case TokenType::EXIT:
        case TokenType::PRINT:
        case TokenType::PRINTLN:
            return true;
        default:
            return false;
        }
    }

    NodeStmt* parseMatch()
    {
        const Token match = expect(TokenType::MATCH);
        NodeStmtMatch node{parseParenthesized(), {}, nullptr};
        expect(TokenType::OPEN_BRACKET);
        while (!tryConsume(TokenType::CLOSE_BRACKET))
        {
            if (tryConsume(TokenType::ELSE))
            {
                node.else_scope = parseScope();
                expect(TokenType::CLOSE_BRACKET); // `else` comes last
                break;
            }

            if (peek().type != TokenType::IDENT)
                errExpected("a variant, `else` or `}`");
            NodeMatchArm arm{consume(), {}, nullptr};
            if (tryConsume(TokenType::OPEN_PAREN))
            {
                do
                {
                    arm.bindings.push_back(expect(TokenType::IDENT));
                } while (tryConsume(TokenType::COMMA));
                expect(TokenType::CLOSE_PAREN);
            }
            arm.scope = parseScope();
            node.arms.push_back(std::move(arm));
        }
        return makeStmt(match.loc, std::move(node));
    }

    NodeStmt* parseLet()
    {
        const Token let = expect(TokenType::LET);
        const Token ident = expect(TokenType::IDENT);

        const Type* type = nullptr;
        if (tryConsume(TokenType::COLON) && !tryConsume(TokenType::AUTO_TYPE))
            type = parseType();

        expect(TokenType::EQ);
        return makeStmt(let.loc, NodeStmtLet{ident, type, parseExpression()});
    }

    // Handles both `if` and `elif`
    NodeStmt* parseIf()
    {
        const Token token = consume();
        NodeExpr* cond = parseParenthesized();
        NodeScope* scope = parseScope();

        NodeStmt* else_stmt = nullptr;
        if (peek().type == TokenType::ELIF)
        {
            else_stmt = parseIf();
        }
        else if (const auto else_token = tryConsume(TokenType::ELSE))
        {
            else_stmt = m_allocator.emplace<NodeStmt>(else_token->loc, parseScope());
        }
        return makeStmt(token.loc, NodeStmtIf{cond, scope, else_stmt});
    }

    // --- Tokens ---

    [[noreturn]] void errExpected(const std::string& what) const
    {
        throw CompileError(peek().loc,
                           "expected " + what + ", found " + tokenTypeToString(peek().type));
    }

    [[nodiscard]] const Token& peek(const size_t offset = 0) const
    {
        // The last token is always END_OF_FILE.
        return m_tokens[std::min(m_idx + offset, m_tokens.size() - 1)];
    }

    Token consume()
    {
        Token token = peek();
        m_idx++;
        return token;
    }

    std::optional<Token> tryConsume(const TokenType type)
    {
        if (peek().type != type)
            return {};
        return consume();
    }

    Token expect(const TokenType type)
    {
        if (peek().type != type)
            errExpected(tokenTypeToString(type));
        return consume();
    }

    std::vector<Token> m_tokens;
    size_t m_idx = 0;
    int m_bracket_depth = 0; // of parentheses and square brackets
    ArenaAllocator& m_allocator;
    NodeProg& m_prog;
};
