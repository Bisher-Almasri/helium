#pragma once

#include "parser.hpp"

#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

// Runs between the parser and the generator. It links every name to its declaration, labels every
// expression with its type, and rejects invalid programs, so the generator can assume its input is
// correct.
class Checker
{
  public:
    Checker(NodeProg& prog, ArenaAllocator& allocator) : m_prog(prog), m_allocator(allocator)
    {
    }

    void check()
    {
        checkTypes();

        // Collect every function first, so that they can be called before they are declared.
        for (const NodeFn* fn : m_prog.fns)
        {
            checkSignature(fn);
            const auto [it, inserted] = m_fns.emplace(fn->ident.value, fn);
            if (!inserted && !isSameExtern(it->second, fn))
                errDeclaredTwice("function", fn->ident, it->second->ident);
        }

        m_scopes.emplace_back();
        for (NodeStmt* stmt : m_prog.stmts)
            checkStatement(stmt);
        for (const auto& [name, var] : m_scopes.back())
            m_top_level_names.insert(name);
        m_scopes.pop_back();

        for (NodeFn* fn : m_prog.fns)
            checkFn(fn);
    }

  private:
    // --- Declarations ---

    [[noreturn]] static void errDeclaredTwice(const std::string& what, const Token& ident,
                                              const Token& first)
    {
        throw CompileError(ident.loc, what + " `" + ident.value + "` is already declared at " +
                                          locToString(first.loc));
    }

    void checkTypes()
    {
        std::unordered_map<std::string, const Token*> names;
        const auto add_name = [&](const Token& ident)
        {
            const auto [it, inserted] = names.emplace(ident.value, &ident);
            if (!inserted)
                errDeclaredTwice("type", ident, *it->second);
        };
        for (const NodeStruct* decl : m_prog.structs)
        {
            add_name(decl->ident);
            m_structs[decl->ident.value] = decl;
            checkUniqueFields(decl->fields);
        }
        for (const NodeEnum* decl : m_prog.enums)
        {
            add_name(decl->ident);
            m_enums[decl->ident.value] = decl;
            std::unordered_map<std::string, const Token*> variants;
            for (const NodeVariant* variant : decl->variants)
            {
                const auto [it, inserted] = variants.emplace(variant->ident.value, &variant->ident);
                if (!inserted)
                    errDeclaredTwice("variant", variant->ident, *it->second);
                checkUniqueFields(variant->fields);
            }
        }

        for (Type* type : m_prog.named_types)
        {
            if (const auto it = m_structs.find(type->name); it != m_structs.end())
            {
                type->kind = Type::Kind::STRUCT;
                type->struct_decl = it->second;
            }
            else if (const auto it = m_enums.find(type->name); it != m_enums.end())
            {
                type->kind = Type::Kind::ENUM;
                type->enum_decl = it->second;
            }
            else
            {
                throw CompileError(type->loc, "there is no type named `" + type->name + "`");
            }
        }

        for (const NodeStruct* decl : m_prog.structs)
            checkFiniteSize(decl, decl->ident);
        for (const NodeEnum* decl : m_prog.enums)
            checkFiniteSize(decl, decl->ident);
    }

    static void checkUniqueFields(const std::vector<NodeStructField>& fields)
    {
        std::unordered_map<std::string, const Token*> names;
        for (const NodeStructField& field : fields)
        {
            const auto [it, inserted] = names.emplace(field.ident.value, &field.ident);
            if (!inserted)
                errDeclaredTwice("field", field.ident, *it->second);
        }
    }

    // Rejects types that contain themselves. Going through a pointer or a list is fine.
    void checkFiniteSize(const void* decl, const Token& ident)
    {
        if (m_finite.contains(decl))
            return;
        if (!m_in_progress.insert(decl).second)
        {
            throw CompileError(ident.loc, "`" + ident.value +
                                              "` contains itself, so it would be infinitely large; "
                                              "use a pointer (`*" +
                                              ident.value + "`)");
        }

        const auto check_fields = [&](const std::vector<NodeStructField>& fields)
        {
            for (const NodeStructField& field : fields)
            {
                if (field.type->is(Type::Kind::STRUCT))
                    checkFiniteSize(field.type->struct_decl, field.type->struct_decl->ident);
                else if (field.type->is(Type::Kind::ENUM))
                    checkFiniteSize(field.type->enum_decl, field.type->enum_decl->ident);
            }
        };
        if (const auto it = m_structs.find(ident.value); it != m_structs.end())
        {
            check_fields(it->second->fields);
        }
        else
        {
            for (const NodeVariant* variant : m_enums.at(ident.value)->variants)
                check_fields(variant->fields);
        }

        m_in_progress.erase(decl);
        m_finite.insert(decl);
    }

    static void checkSignature(const NodeFn* fn)
    {
        if (!fn->is_extern)
            return;

        const auto check = [&](const Loc loc, const Type* type)
        {
            if (type->is(Type::Kind::STRUCT) || type->is(Type::Kind::ENUM) ||
                type->is(Type::Kind::LIST))
            {
                throw CompileError(loc, "C functions can't take or return a " + typeToString(type) +
                                            "; use a pointer");
            }
        };
        for (const NodeParam& param : fn->params)
            check(param.ident.loc, param.type);
        check(fn->ident.loc, fn->ret);
    }

    // Several files may declare the same C function, as long as they agree on it.
    static bool isSameExtern(const NodeFn* a, const NodeFn* b)
    {
        if (!a->is_extern || !b->is_extern || !sameType(a->ret, b->ret) ||
            a->params.size() != b->params.size())
            return false;
        for (size_t i = 0; i < a->params.size(); i++)
        {
            if (!sameType(a->params[i].type, b->params[i].type))
                return false;
        }
        return true;
    }

    void checkFn(NodeFn* fn)
    {
        m_fn = fn;
        m_scopes.emplace_back();
        for (NodeParam& param : fn->params)
        {
            const Type* type = param.type->is(Type::Kind::C_INT) ? &INT_T : param.type;
            param.var = declare(param.ident, type);
        }

        if (fn->body_expr)
        {
            checkReturnValue(fn->body_expr);
        }
        else if (fn->body)
        {
            // The body shares a scope with the parameters.
            const bool falls_through = checkStatements(fn->body);
            if (falls_through && !fn->ret->is(Type::Kind::VOID))
            {
                throw CompileError(fn->ident.loc, "not every path through `" + fn->ident.value +
                                                      "` returns a value");
            }
        }

        m_scopes.pop_back();
        m_fn = nullptr;
    }

    // --- Names ---

    const Var* declare(const Token& ident, const Type* type)
    {
        const Var* var = m_allocator.emplace<Var>(ident.value, type);
        if (!m_scopes.back().emplace(ident.value, var).second)
        {
            throw CompileError(ident.loc,
                               "`" + ident.value + "` is already declared in this scope");
        }
        return var;
    }

    [[nodiscard]] const Var* findVar(const std::string& name) const
    {
        for (auto scope = m_scopes.rbegin(); scope != m_scopes.rend(); ++scope)
        {
            if (const auto it = scope->find(name); it != scope->end())
                return it->second;
        }
        return nullptr;
    }

    [[noreturn]] void errUndeclared(const Loc loc, const std::string& name) const
    {
        if (m_fn && m_top_level_names.contains(name))
        {
            throw CompileError(loc, "`" + name +
                                        "` is a top-level variable, which functions can't use; "
                                        "pass it as a parameter");
        }
        throw CompileError(loc, "`" + name + "` is not declared");
    }

    // --- Statements ---
    // These return whether execution can continue past the end of the statement.

    bool checkStatements(const NodeScope* scope)
    {
        bool falls_through = true;
        for (NodeStmt* stmt : scope->stmts)
            falls_through &= checkStatement(stmt);
        return falls_through;
    }

    bool checkScope(const NodeScope* scope)
    {
        m_scopes.emplace_back();
        const bool falls_through = checkStatements(scope);
        m_scopes.pop_back();
        return falls_through;
    }

    bool checkStatement(NodeStmt* stmt)
    {
        return std::visit(
            overloaded{
                [&](NodeStmtLet* let)
                {
                    // Check the value first: in `let x = x + 1`, it refers to an outer `x`.
                    const Type* type = checkExpression(let->expr, let->type);
                    if (let->type)
                        expectType(let->expr, let->type);
                    else if (type->is(Type::Kind::VOID))
                        throw CompileError(let->expr->loc, "this has no value to store");
                    let->var = declare(let->ident, type);
                    return true;
                },
                [&](const NodeStmtAssign* assign)
                {
                    checkTarget(assign->target);
                    checkExpecting(assign->expr, assign->target->type);
                    return true;
                },
                [&](const NodeStmtExpr* stmt_expr)
                {
                    checkExpression(stmt_expr->expr);
                    if (const auto* builtin = std::get_if<NodeBuiltinCall*>(&stmt_expr->expr->var))
                        return (*builtin)->builtin != TokenType::EXIT;
                    if (!std::holds_alternative<NodeCall*>(stmt_expr->expr->var))
                        throw CompileError(stmt->loc, "the value of this expression is not used");
                    return true;
                },
                [&](const NodeStmtReturn* ret)
                {
                    if (!m_fn)
                        throw CompileError(stmt->loc, "`->` can only be used in a function");
                    if (ret->expr)
                    {
                        checkReturnValue(ret->expr);
                    }
                    else if (!m_fn->ret->is(Type::Kind::VOID))
                    {
                        throw CompileError(stmt->loc, "expected a value of type " +
                                                          typeToString(m_fn->ret) + " after `->`");
                    }
                    return false;
                },
                [&](NodeStmtBreak*)
                {
                    if (m_loop_has_break.empty())
                        throw CompileError(stmt->loc, "`break` can only be used in a loop");
                    m_loop_has_break.back() = true;
                    return false;
                },
                [&](NodeStmtContinue*)
                {
                    if (m_loop_has_break.empty())
                        throw CompileError(stmt->loc, "`continue` can only be used in a loop");
                    return false;
                },
                [&](const NodeScope* scope) { return checkScope(scope); },
                [&](const NodeStmtIf* stmt_if)
                {
                    checkCondition(stmt_if->cond);
                    const bool then_falls = checkScope(stmt_if->scope);
                    const bool else_falls =
                        stmt_if->else_stmt ? checkStatement(stmt_if->else_stmt) : true;
                    return then_falls || else_falls;
                },
                [&](const NodeStmtWhile* stmt_while)
                {
                    checkCondition(stmt_while->cond);
                    m_loop_has_break.push_back(false);
                    checkScope(stmt_while->scope);
                    const bool has_break = m_loop_has_break.back();
                    m_loop_has_break.pop_back();

                    // `while (true)` only ends through a break.
                    const auto* literal = std::get_if<NodeBoolLit*>(&stmt_while->cond->var);
                    return has_break || !literal || !(*literal)->value;
                },
                [&](NodeStmtMatch* match) { return checkMatch(stmt->loc, match); },
            },
            stmt->var);
    }

    bool checkMatch(const Loc loc, NodeStmtMatch* match)
    {
        const Type* type = checkExpression(match->value);
        if (type->is(Type::Kind::POINTER))
            type = type->elem;
        if (!type->is(Type::Kind::ENUM))
            throw CompileError(match->value->loc, "can't match on " + typeToString(type));

        bool falls_through = false;
        std::unordered_set<const NodeVariant*> covered;
        for (NodeMatchArm& arm : match->arms)
        {
            arm.variant = findVariant(type->enum_decl, arm.ident);
            if (!covered.insert(arm.variant).second)
            {
                throw CompileError(arm.ident.loc,
                                   "`" + arm.ident.value + "` is already handled above");
            }

            const std::vector<NodeStructField>& fields = arm.variant->fields;
            if (!arm.bindings.empty() && arm.bindings.size() != fields.size())
            {
                throw CompileError(arm.ident.loc, "`" + arm.ident.value + "` has " +
                                                      countOf(fields.size(), "value") + ", not " +
                                                      std::to_string(arm.bindings.size()));
            }

            // The body shares a scope with the bindings.
            m_scopes.emplace_back();
            for (size_t i = 0; i < arm.bindings.size(); i++)
            {
                const Token& binding = arm.bindings[i];
                arm.vars.push_back(binding.value == "_" ? nullptr
                                                        : declare(binding, fields[i].type));
            }
            falls_through |= checkStatements(arm.scope);
            m_scopes.pop_back();
        }

        if (match->else_scope)
            return checkScope(match->else_scope) || falls_through;

        std::string missing;
        for (const NodeVariant* variant : type->enum_decl->variants)
        {
            if (!covered.contains(variant))
                missing += (missing.empty() ? "`" : ", `") + variant->ident.value + "`";
        }
        if (!missing.empty())
            throw CompileError(loc, "this match doesn't handle " + missing);
        return falls_through;
    }

    // The left side of an assignment
    void checkTarget(NodeExpr* target)
    {
        if (const auto* ident = std::get_if<NodeIdent*>(&target->var);
            ident && !findVar((*ident)->name) && m_fns.contains((*ident)->name))
        {
            throw CompileError(target->loc,
                               "can't assign to the function `" + (*ident)->name + "`");
        }

        checkExpression(target);
        if (const auto* index = std::get_if<NodeIndex*>(&target->var);
            index && (*index)->base->type->is(Type::Kind::STRING))
        {
            throw CompileError(target->loc, "strings can't be changed; build a new one, or use a "
                                            "list<byte>");
        }
        if (!isAddressable(target))
            throw CompileError(target->loc, "can't assign to this");
    }

    void checkReturnValue(NodeExpr* expr)
    {
        checkExpression(expr, m_fn->ret);
        if (m_fn->ret->is(Type::Kind::VOID) && !expr->type->is(Type::Kind::VOID))
        {
            throw CompileError(expr->loc, "`" + m_fn->ident.value +
                                              "` has no return type, but this is " +
                                              typeToString(expr->type) + "; add `-> " +
                                              typeToString(expr->type) + "` to its signature");
        }
        expectType(expr, m_fn->ret);
    }

    // --- Expressions ---

    static void expectType(const NodeExpr* expr, const Type* expected)
    {
        if (!sameType(expr->type, expected))
        {
            throw CompileError(expr->loc, "expected " + typeToString(expected) + ", found " +
                                              typeToString(expr->type));
        }
    }

    void checkExpecting(NodeExpr* expr, const Type* expected)
    {
        checkExpression(expr, expected);
        expectType(expr, expected);
    }

    // Anything that can be true or false: a bool, an int or byte (true if not 0), a string (true if
    // not empty), or a pointer (true if not null).
    void checkCondition(NodeExpr* expr)
    {
        const Type* type = checkExpression(expr);
        if (!type->is(Type::Kind::BOOL) && !isNumber(type) && !type->is(Type::Kind::STRING) &&
            !type->is(Type::Kind::POINTER))
            throw CompileError(expr->loc, typeToString(type) + " can't be used as a condition");
    }

    static bool isNumber(const Type* type)
    {
        return type->is(Type::Kind::INT) || type->is(Type::Kind::BYTE);
    }

    static std::string countOf(const size_t count, const std::string& what)
    {
        return std::to_string(count) + " " + what + (count == 1 ? "" : "s");
    }

    // `expected` is the type that the context asks for, if any. It is only a hint, for expressions
    // like `null` and `[]` that have no type of their own; the caller still has to compare types.
    const Type* checkExpression(NodeExpr* expr, const Type* expected = nullptr)
    {
        expr->type = std::visit(
            overloaded{
                [](NodeIntLit*) { return &INT_T; },
                [](NodeByteLit*) { return &BYTE_T; },
                [](NodeBoolLit*) { return &BOOL_T; },
                [](NodeStringLit*) { return &STRING_T; },
                [&](NodeNull*)
                {
                    if (!expected)
                    {
                        throw CompileError(expr->loc, "can't tell what type this `null` has; "
                                                      "write it out, as in `let p: *int = null`");
                    }
                    if (!expected->is(Type::Kind::POINTER))
                    {
                        throw CompileError(expr->loc,
                                           "expected " + typeToString(expected) + ", found null");
                    }
                    return expected;
                },
                [&](NodeField* field) { return checkField(expr->loc, field, false); },
                [&](const NodeIndex* index)
                {
                    const Type* base = checkExpression(index->base);
                    if (!base->is(Type::Kind::STRING) && !base->is(Type::Kind::LIST))
                        throw CompileError(expr->loc, "can't index " + typeToString(base));
                    checkExpecting(index->index, &INT_T);
                    return base->is(Type::Kind::STRING) ? &BYTE_T : base->elem;
                },
                [&](const NodeSlice* slice)
                {
                    const Type* base = checkExpression(slice->base);
                    if (!base->is(Type::Kind::STRING))
                        throw CompileError(expr->loc, "can't slice " + typeToString(base));
                    if (slice->from)
                        checkExpecting(slice->from, &INT_T);
                    if (slice->to)
                        checkExpecting(slice->to, &INT_T);
                    return &STRING_T;
                },
                [&](const NodeCast* cast) { return checkCast(expr->loc, cast); },
                [&](const NodeListLit* list) { return checkListLit(expr->loc, list, expected); },
                [&](NodeStructLit* lit) { return checkStructLit(expr->loc, lit); },
                [&](const NodeNew* node)
                {
                    const bool hint = expected && expected->is(Type::Kind::POINTER);
                    const Type* type =
                        checkExpression(node->value, hint ? expected->elem : nullptr);
                    if (type->is(Type::Kind::VOID))
                        throw CompileError(node->value->loc, "this has no value to store");
                    return makeType(Type::Kind::POINTER, type);
                },
                [&](NodeIdent* ident)
                {
                    if ((ident->var = findVar(ident->name)))
                        return ident->var->type;
                    const auto fn = m_fns.find(ident->name);
                    if (fn == m_fns.end())
                        errUndeclared(expr->loc, ident->name);
                    ident->fn = fn->second;
                    return ident->fn->type;
                },
                [&](NodeCall* call) { return checkCall(expr->loc, call); },
                [&](const NodeBuiltinCall* call)
                {
                    const Type* type = checkExpression(call->arg);
                    if (call->builtin == TokenType::EXIT)
                        expectType(call->arg, &INT_T);
                    else if (!isNumber(type) && !type->is(Type::Kind::BOOL) &&
                             !type->is(Type::Kind::STRING))
                        throw CompileError(call->arg->loc, "can't print " + typeToString(type));
                    return &VOID_T;
                },
                [&](const NodeUnExpr* unary)
                {
                    if (unary->op == TokenType::NOT)
                    {
                        checkCondition(unary->operand);
                        return &BOOL_T;
                    }
                    const Type* type = checkExpression(unary->operand);
                    if (unary->op == TokenType::STAR)
                    {
                        if (!type->is(Type::Kind::POINTER))
                        {
                            throw CompileError(expr->loc, "can't follow a " + typeToString(type) +
                                                              "; it isn't a pointer");
                        }
                        return type->elem;
                    }
                    expectType(unary->operand, &INT_T);
                    return &INT_T;
                },
                [&](const NodeBinExpr* binary) { return checkBinExpr(binary); },
            },
            expr->var);
        return expr->type;
    }

    const Type* makeType(const Type::Kind kind, const Type* elem)
    {
        auto* type = m_allocator.emplace<Type>(kind);
        type->elem = elem;
        return type;
    }

    static const NodeVariant* findVariant(const NodeEnum* decl, const Token& name)
    {
        for (const NodeVariant* variant : decl->variants)
        {
            if (variant->ident.value == name.value)
                return variant;
        }
        throw CompileError(name.loc,
                           "`" + decl->ident.value + "` has no variant `" + name.value + "`");
    }

    // `is_called` is set for the callee of a call: a variant with values must be called, and one
    // without them can't be.
    const Type* checkField(const Loc loc, NodeField* field, const bool is_called)
    {
        const std::string& name = field->name.value;
        if (const auto* ident = std::get_if<NodeIdent*>(&field->base->var);
            ident && !findVar((*ident)->name) && m_enums.contains((*ident)->name))
        {
            const NodeEnum* decl = m_enums.at((*ident)->name);
            field->kind = NodeField::Kind::VARIANT;
            field->variant = findVariant(decl, field->name);
            if (is_called == field->variant->fields.empty())
            {
                throw CompileError(loc, "`" + name + "` " +
                                            (is_called ? "has no values; remove the parentheses"
                                                       : "needs " +
                                                             countOf(field->variant->fields.size(),
                                                                     "value")));
            }
            auto* type = m_allocator.emplace<Type>(Type::Kind::ENUM);
            type->name = decl->ident.value;
            type->enum_decl = decl;
            return type;
        }

        const Type* base = checkExpression(field->base);
        const bool is_string = base->is(Type::Kind::STRING);
        if (name == "len" && (is_string || base->is(Type::Kind::LIST)))
        {
            field->kind = NodeField::Kind::LENGTH;
            return &INT_T;
        }
        if (name == "ptr" && is_string)
        {
            field->kind = NodeField::Kind::DATA;
            return &BYTE_POINTER_T;
        }

        const Type* target = base->is(Type::Kind::POINTER) ? base->elem : base;
        if (target->is(Type::Kind::STRUCT))
        {
            const std::vector<NodeStructField>& fields = target->struct_decl->fields;
            for (size_t i = 0; i < fields.size(); i++)
            {
                if (fields[i].ident.value == name)
                {
                    field->index = i;
                    return fields[i].type;
                }
            }
        }
        throw CompileError(field->name.loc, typeToString(base) + " has no field `" + name + "`");
    }

    const Type* checkCall(const Loc loc, NodeCall* call)
    {
        if (const auto* callee = std::get_if<NodeField*>(&call->callee->var))
        {
            NodeField* field = *callee;
            const std::string& name = field->name.value;
            // Only look at the base if it is a value: the `Expr` in `Expr.Num(1)` has no type.
            const auto* ident = std::get_if<NodeIdent*>(&field->base->var);
            const bool is_variant =
                ident && !findVar((*ident)->name) && m_enums.contains((*ident)->name);

            if (is_variant)
            {
                call->callee->type = checkField(loc, field, true);
                call->kind = NodeCall::Kind::VARIANT;
                std::vector<const Type*> types;
                for (const NodeStructField& value : field->variant->fields)
                    types.push_back(value.type);
                checkArgs(loc, call->args, types);
                return call->callee->type;
            }
            if (name == "push" || name == "pop")
            {
                const Type* list = checkExpression(field->base);
                if (list->is(Type::Kind::LIST))
                {
                    const bool is_push = name == "push";
                    call->kind = is_push ? NodeCall::Kind::PUSH : NodeCall::Kind::POP;
                    checkArgs(loc, call->args,
                              is_push ? std::vector{list->elem} : std::vector<const Type*>{});
                    return is_push ? &VOID_T : list->elem;
                }
            }
        }

        const Type* fn = checkExpression(call->callee);
        if (!fn->is(Type::Kind::FUNC))
            throw CompileError(loc, "can't call a value of type " + typeToString(fn));
        checkArgs(loc, call->args, fn->params);
        return fn->ret;
    }

    void checkArgs(const Loc loc, const std::vector<NodeExpr*>& args,
                   const std::vector<const Type*>& types)
    {
        if (args.size() != types.size())
        {
            throw CompileError(loc, "expected " + countOf(types.size(), "argument") + ", found " +
                                        std::to_string(args.size()));
        }
        for (size_t i = 0; i < args.size(); i++)
            checkExpecting(args[i], types[i]);
    }

    const Type* checkListLit(const Loc loc, const NodeListLit* list, const Type* expected)
    {
        const Type* elem = expected && expected->is(Type::Kind::LIST) ? expected->elem : nullptr;
        size_t checked = 0;
        if (!elem)
        {
            if (list->items.empty())
            {
                throw CompileError(loc, "can't tell what type this list has; write it out, as in "
                                        "`let xs: list<int> = []`");
            }
            elem = checkExpression(list->items[0]);
            if (elem->is(Type::Kind::VOID))
                throw CompileError(list->items[0]->loc, "this has no value to store");
            checked = 1;
        }
        for (size_t i = checked; i < list->items.size(); i++)
            checkExpecting(list->items[i], elem);
        return makeType(Type::Kind::LIST, elem);
    }

    const Type* checkStructLit(const Loc loc, NodeStructLit* lit)
    {
        if (!lit->type->is(Type::Kind::STRUCT))
            throw CompileError(loc, "`" + lit->type->name + "` is not a struct");

        const std::vector<NodeStructField>& fields = lit->type->struct_decl->fields;
        std::vector<bool> is_set(fields.size());
        for (NodeStructLit::Field& field : lit->fields)
        {
            while (field.index < fields.size() &&
                   fields[field.index].ident.value != field.name.value)
                field.index++;
            if (field.index == fields.size())
            {
                throw CompileError(field.name.loc,
                                   lit->type->name + " has no field `" + field.name.value + "`");
            }
            if (is_set[field.index])
                throw CompileError(field.name.loc, "`" + field.name.value + "` is already set");
            is_set[field.index] = true;
            checkExpecting(field.value, fields[field.index].type);
        }
        for (size_t i = 0; i < fields.size(); i++)
        {
            if (!is_set[i])
                throw CompileError(loc, "missing the field `" + fields[i].ident.value + "`");
        }
        return lit->type;
    }

    const Type* checkCast(const Loc loc, const NodeCast* cast)
    {
        const bool to_string = cast->type->is(Type::Kind::STRING);

        // string(pointer, length)
        if (to_string && cast->args.size() == 2)
        {
            checkArgs(loc, cast->args, {&BYTE_POINTER_T, &INT_T});
            return cast->type;
        }

        if (cast->args.size() != 1)
        {
            throw CompileError(loc,
                               "expected 1 argument, found " + std::to_string(cast->args.size()));
        }
        const Type* from = checkExpression(cast->args[0]);
        const bool ok =
            to_string
                ? isNumber(from) || from->is(Type::Kind::BOOL) ||
                      (from->is(Type::Kind::LIST) && from->elem->is(Type::Kind::BYTE))
                : isNumber(from) || (cast->type->is(Type::Kind::INT) && from->is(Type::Kind::BOOL));
        if (!ok)
        {
            throw CompileError(loc, "can't convert " + typeToString(from) + " to " +
                                        typeToString(cast->type));
        }
        return cast->type;
    }

    const Type* checkBinExpr(const NodeBinExpr* binary)
    {
        const TokenType op = binary->op.type;
        if (op == TokenType::AND_AND || op == TokenType::OR_OR)
        {
            checkCondition(binary->lhs);
            checkCondition(binary->rhs);
            return &BOOL_T;
        }

        // Check a `null` last, since it gets its type from the other side.
        const bool null_first = std::holds_alternative<NodeNull*>(binary->lhs->var);
        NodeExpr* first = null_first ? binary->rhs : binary->lhs;
        NodeExpr* second = null_first ? binary->lhs : binary->rhs;
        checkExpression(second, checkExpression(first));

        const Type* lhs = binary->lhs->type;
        const Type* rhs = binary->rhs->type;
        const bool numbers = isNumber(lhs) && isNumber(rhs);
        bool ok = numbers;
        const Type* result = &INT_T;
        switch (op)
        {
        case TokenType::EQ_EQ:
        case TokenType::NOT_EQ:
            ok = numbers || (sameType(lhs, rhs) && hasEquality(lhs));
            result = &BOOL_T;
            break;
        case TokenType::LESS:
        case TokenType::GREATER:
        case TokenType::LESS_EQ:
        case TokenType::GREATER_EQ:
            result = &BOOL_T;
            break;
        case TokenType::PLUS:
            if (lhs->is(Type::Kind::STRING) && rhs->is(Type::Kind::STRING))
            {
                ok = true;
                result = &STRING_T;
            }
            break;
        default:
            break;
        }

        if (!ok)
        {
            throw CompileError(binary->op.loc, tokenTypeToString(op) + " doesn't work on " +
                                                   typeToString(lhs) + " and " + typeToString(rhs));
        }
        return result;
    }

    // Enums can only be compared if none of their variants have values.
    static bool hasEquality(const Type* type)
    {
        if (type->is(Type::Kind::ENUM))
        {
            for (const NodeVariant* variant : type->enum_decl->variants)
            {
                if (!variant->fields.empty())
                    return false;
            }
            return true;
        }
        return type->is(Type::Kind::BOOL) || type->is(Type::Kind::STRING) ||
               type->is(Type::Kind::POINTER);
    }

    NodeProg& m_prog;
    ArenaAllocator& m_allocator;

    std::unordered_map<std::string, const NodeStruct*> m_structs;
    std::unordered_map<std::string, const NodeEnum*> m_enums;
    std::unordered_set<const void*> m_finite;      // structs and enums with a finite size
    std::unordered_set<const void*> m_in_progress; // ones that checkFiniteSize is looking at

    std::unordered_map<std::string, const NodeFn*> m_fns;
    std::unordered_set<std::string> m_top_level_names;
    std::vector<std::unordered_map<std::string, const Var*>> m_scopes; // innermost last

    const NodeFn* m_fn = nullptr;       // null in top-level code
    std::vector<bool> m_loop_has_break; // one entry per enclosing loop
};
