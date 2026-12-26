#pragma once

#include "parser.hpp"

#include <string>
#include <vector>

// Text versions of what each stage produces, for `hlc --dump`. compiler/dump.he writes exactly the
// same, which is how the tests compare the two compilers. If you change one, change the other.

inline std::string quote(const std::string& text)
{
    constexpr auto HEX = "0123456789abcdef";
    std::string result = "\"";
    for (const char c : text)
    {
        const auto byte = static_cast<unsigned char>(c);
        if (byte < 32 || byte > 126 || c == '"' || c == '\\')
        {
            result += "\\";
            result += HEX[byte / 16];
            result += HEX[byte % 16];
        }
        else
        {
            result += c;
        }
    }
    return result + "\"";
}

inline std::string dumpTokens(const std::vector<Token>& tokens)
{
    std::string out;
    for (const Token& token : tokens)
    {
        out += locToString(token.loc) + " " + tokenTypeToString(token.type);
        if (token.type == TokenType::IDENT || token.type == TokenType::INT_LIT ||
            token.type == TokenType::STRING_LIT || token.type == TokenType::CHAR_LIT)
            out += " " + quote(token.value);
        out += token.newline_before ? " newline\n" : "\n";
    }
    return out;
}

// Writes one line for each node, indented by how deep it is in the tree.
class TreeDumper
{
  public:
    // With `types`, also writes everything that the checker filled in.
    explicit TreeDumper(const bool types) : m_types(types)
    {
    }

    std::string dump(const NodeProg& prog)
    {
        for (const NodeStruct* decl : prog.structs)
        {
            line(0, decl->ident.loc, "struct " + decl->ident.value);
            dumpFields(1, decl->fields);
        }
        for (const NodeEnum* decl : prog.enums)
        {
            line(0, decl->ident.loc, "enum " + decl->ident.value);
            for (const NodeVariant* variant : decl->variants)
            {
                line(1, variant->ident.loc, "variant " + variant->ident.value);
                dumpFields(2, variant->fields);
            }
        }
        for (const NodeFn* fn : prog.fns)
        {
            line(0, fn->ident.loc, (fn->is_extern ? "extern fn " : "fn ") + fn->ident.value);
            for (const NodeParam& param : fn->params)
            {
                line(1, param.ident.loc,
                     "param " + param.ident.value + ": " + typeToString(param.type));
            }
            line(1, fn->ident.loc, "returns " + typeToString(fn->ret));
            if (fn->body)
                dumpScope(1, fn->body);
            if (fn->body_expr)
                dumpExpr(1, fn->body_expr);
        }
        for (const NodeStmt* stmt : prog.stmts)
            dumpStmt(0, stmt);
        return m_out;
    }

  private:
    void line(const int depth, const Loc& loc, const std::string& text)
    {
        m_out += std::string(depth * 2, ' ') + locToString(loc) + " " + text + "\n";
    }

    // Something that the checker filled in
    [[nodiscard]] std::string note(const std::string& text) const
    {
        return m_types ? " (" + text + ")" : "";
    }

    void dumpFields(const int depth, const std::vector<NodeStructField>& fields)
    {
        for (const NodeStructField& field : fields)
        {
            line(depth, field.ident.loc,
                 "field " + field.ident.value + ": " + typeToString(field.type));
        }
    }

    void dumpScope(const int depth, const NodeScope* scope)
    {
        for (const NodeStmt* stmt : scope->stmts)
            dumpStmt(depth, stmt);
    }

    void dumpStmt(const int depth, const NodeStmt* stmt)
    {
        const Loc& loc = stmt->loc;
        std::visit(
            overloaded{
                [&](const NodeStmtLet* let)
                {
                    line(depth, let->ident.loc,
                         "let " + let->ident.value + ": " +
                             (let->type ? typeToString(let->type) : "auto"));
                    dumpExpr(depth + 1, let->expr);
                },
                [&](const NodeStmtAssign* assign)
                {
                    line(depth, loc, "assign");
                    dumpExpr(depth + 1, assign->target);
                    dumpExpr(depth + 1, assign->expr);
                },
                [&](const NodeStmtExpr* stmt_expr)
                {
                    line(depth, loc, "expression");
                    dumpExpr(depth + 1, stmt_expr->expr);
                },
                [&](const NodeStmtReturn* ret)
                {
                    line(depth, loc, "return");
                    if (ret->expr)
                        dumpExpr(depth + 1, ret->expr);
                },
                [&](const NodeStmtBreak*) { line(depth, loc, "break"); },
                [&](const NodeStmtContinue*) { line(depth, loc, "continue"); },
                [&](const NodeScope* scope)
                {
                    line(depth, loc, "scope");
                    dumpScope(depth + 1, scope);
                },
                [&](const NodeStmtIf* stmt_if)
                {
                    line(depth, loc, "if");
                    dumpExpr(depth + 1, stmt_if->cond);
                    line(depth, loc, "then");
                    dumpScope(depth + 1, stmt_if->scope);
                    if (stmt_if->else_stmt)
                    {
                        line(depth, loc, "else");
                        dumpStmt(depth + 1, stmt_if->else_stmt);
                    }
                },
                [&](const NodeStmtWhile* stmt_while)
                {
                    line(depth, loc, "while");
                    dumpExpr(depth + 1, stmt_while->cond);
                    line(depth, loc, "do");
                    dumpScope(depth + 1, stmt_while->scope);
                },
                [&](const NodeStmtMatch* match)
                {
                    line(depth, loc, "match");
                    dumpExpr(depth + 1, match->value);
                    for (const NodeMatchArm& arm : match->arms)
                    {
                        std::string text = "arm " + arm.ident.value;
                        for (const Token& binding : arm.bindings)
                            text += " " + binding.value;
                        if (m_types)
                            text += note("variant " + std::to_string(arm.variant->index));
                        line(depth, arm.ident.loc, text);
                        dumpScope(depth + 1, arm.scope);
                    }
                    if (match->else_scope)
                    {
                        line(depth, loc, "else");
                        dumpScope(depth + 1, match->else_scope);
                    }
                },
            },
            stmt->var);
    }

    void dumpExpr(const int depth, const NodeExpr* expr)
    {
        const auto children = [&](const std::vector<NodeExpr*>& exprs)
        {
            for (const NodeExpr* child : exprs)
                dumpExpr(depth + 1, child);
        };
        const auto add = [&](const std::string& text)
        {
            const std::string type = expr->type ? typeToString(expr->type) : "none";
            line(depth, expr->loc, text + (m_types ? " : " + type : ""));
        };

        std::visit(
            overloaded{
                [&](const NodeIntLit* lit) { add("int " + std::to_string(lit->value)); },
                [&](const NodeByteLit* lit) { add("byte " + std::to_string(lit->value)); },
                [&](const NodeBoolLit* lit) { add(lit->value ? "bool true" : "bool false"); },
                [&](const NodeStringLit* lit) { add("string " + quote(lit->value)); },
                [&](const NodeNull*) { add("null"); },
                [&](const NodeIdent* ident)
                {
                    add("name " + ident->name +
                        note(ident->var ? "variable" : ident->fn ? "function" : "type"));
                },
                [&](const NodeField* field)
                {
                    std::string kind;
                    switch (field->kind)
                    {
                    case NodeField::Kind::STRUCT_FIELD:
                        kind = "field " + std::to_string(field->index);
                        break;
                    case NodeField::Kind::LENGTH:
                        kind = "length";
                        break;
                    case NodeField::Kind::DATA:
                        kind = "data";
                        break;
                    case NodeField::Kind::VARIANT:
                        kind = "variant " + std::to_string(field->variant->index);
                        break;
                    }
                    add("field " + field->name.value + note(kind));
                    children({field->base});
                },
                [&](const NodeIndex* index)
                {
                    add("index");
                    children({index->base, index->index});
                },
                [&](const NodeSlice* slice)
                {
                    add(std::string("slice") + (slice->from ? " from" : "") +
                        (slice->to ? " to" : ""));
                    children({slice->base});
                    if (slice->from)
                        children({slice->from});
                    if (slice->to)
                        children({slice->to});
                },
                [&](const NodeCall* call)
                {
                    std::string kind;
                    switch (call->kind)
                    {
                    case NodeCall::Kind::FUNCTION:
                        kind = "function";
                        break;
                    case NodeCall::Kind::VARIANT:
                        kind = "variant";
                        break;
                    case NodeCall::Kind::PUSH:
                        kind = "push";
                        break;
                    case NodeCall::Kind::POP:
                        kind = "pop";
                        break;
                    }
                    add("call" + note(kind));
                    children({call->callee});
                    children(call->args);
                },
                [&](const NodeBuiltinCall* call)
                {
                    add("builtin " + tokenTypeToString(call->builtin));
                    children({call->arg});
                },
                [&](const NodeCast* cast)
                {
                    add("cast " + typeToString(cast->type));
                    children(cast->args);
                },
                [&](const NodeListLit* list)
                {
                    add("list");
                    children(list->items);
                },
                [&](const NodeStructLit* lit)
                {
                    add("struct " + lit->type->name);
                    for (const NodeStructLit::Field& field : lit->fields)
                    {
                        line(depth + 1, field.name.loc,
                             "set " + field.name.value + note(std::to_string(field.index)));
                        dumpExpr(depth + 2, field.value);
                    }
                },
                [&](const NodeNew* node)
                {
                    add("new");
                    children({node->value});
                },
                [&](const NodeUnExpr* unary)
                {
                    add("unary " + tokenTypeToString(unary->op));
                    children({unary->operand});
                },
                [&](const NodeBinExpr* binary)
                {
                    add("binary " + tokenTypeToString(binary->op.type) + " at " +
                        locToString(binary->op.loc));
                    children({binary->lhs, binary->rhs});
                },
            },
            expr->var);
    }

    const bool m_types;
    std::string m_out;
};
