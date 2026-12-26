//
// Created by balma on 6/11/25.
//

#pragma once
#include "parser.hpp"

#include <llvm/Config/llvm-config.h>
#include <llvm/IR/BasicBlock.h>
#include <llvm/IR/Constants.h>
#include <llvm/IR/Function.h>
#include <llvm/IR/IRBuilder.h>
#include <llvm/IR/LLVMContext.h>
#include <llvm/IR/Module.h>
#include <llvm/IR/Type.h>
#include <llvm/IR/Value.h>
#include <llvm/IR/Verifier.h>
#include <llvm/Support/raw_ostream.h>
#include <llvm/TargetParser/Host.h>
#include <llvm/TargetParser/Triple.h>
#include <algorithm>
#include <map>
#include <stdexcept>
#include <unordered_map>

// The triple to compile for: this machine.
inline std::string targetTriple()
{
    llvm::Triple triple(llvm::sys::getDefaultTargetTriple());
    // Clang calls macOS `macosx26.0.0` where LLVM says `darwin25.0.0`, and warns if they differ.
    if (llvm::VersionTuple version; triple.isMacOSX() && triple.getMacOSXVersion(version))
    {
        // Spell out all three parts, as clang does: `26.0.0`, not `26`.
        triple.setOSName("macosx" + std::to_string(version.getMajor()) + "." +
                         std::to_string(version.getMinor().value_or(0)) + "." +
                         std::to_string(version.getSubminor().value_or(0)));
    }
    return triple.str();
}

// YOU SHOULD NOT USE MY CODE FOR REFERENCE, I HAVE NO IDEA WHAT IM DOING
// I'M LEARNING LLVM WHILE DOING THIS, USING MY CODE IS EQUIVALENT TO DE OPTIMIZATION

// Expects a program that has been through the Checker.
class Generator
{
  public:
    Generator(const NodeProg& prog, const std::string& triple)
        : m_prog(prog), m_module("helium", m_context), m_builder(m_context)
    {
#if LLVM_VERSION_MAJOR >= 21
        m_module.setTargetTriple(llvm::Triple(triple));
#else
        m_module.setTargetTriple(triple);
#endif
    }

    std::string genProgram()
    {
        // Create every function before generating any code, since calls can come first.
        for (const NodeFn* fn : m_prog.fns)
        {
            // The prefix keeps Helium functions from clashing with C ones, such as `main`.
            m_fns[fn] = llvm::Function::Create(fnType(fn->type), llvm::Function::InternalLinkage,
                                               "he." + fn->ident.value, m_module);
        }

        genArgFns();
        for (const NodeFn* fn : m_prog.fns)
        {
            if (fn->is_extern)
                genExternFn(fn);
            else
                genFn(fn);
        }

        llvm::Function* main = llvm::Function::Create(
            llvm::FunctionType::get(m_builder.getInt32Ty(),
                                    {m_builder.getInt32Ty(), m_builder.getPtrTy()}, false),
            llvm::Function::ExternalLinkage, "main", m_module);
        startBlock(newBlock("entry", main));
        m_builder.CreateStore(m_builder.CreateSExt(main->getArg(0), m_builder.getInt64Ty()),
                              m_argc);
        m_builder.CreateStore(main->getArg(1), m_argv);
        genStatements(m_prog.stmts);
        if (!isTerminated())
            m_builder.CreateRet(m_builder.getInt32(0));

        std::string errors;
        llvm::raw_string_ostream error_stream(errors);
        if (llvm::verifyModule(m_module, &error_stream))
            throw std::logic_error("generated invalid LLVM IR:\n" + error_stream.str());

        std::string ir;
        llvm::raw_string_ostream os(ir);
        m_module.print(os, nullptr);
        return os.str();
    }

  private:
    // --- Types ---

    llvm::Type* llvmType(const Type* type)
    {
        switch (type->kind)
        {
        case Type::Kind::VOID:
            return m_builder.getVoidTy();
        case Type::Kind::INT:
            return m_builder.getInt64Ty();
        case Type::Kind::BOOL:
            return m_builder.getInt1Ty();
        case Type::Kind::C_INT:
            return m_builder.getInt32Ty();
        case Type::Kind::BYTE:
            return m_builder.getInt8Ty();
        case Type::Kind::STRING:
            return stringType();
        case Type::Kind::FUNC:
        case Type::Kind::POINTER:
        case Type::Kind::LIST: // a pointer to a listType(), so that copies share their contents
            return m_builder.getPtrTy();
        case Type::Kind::STRUCT:
            return structType(type->struct_decl);
        case Type::Kind::ENUM:
            return enumType(type->enum_decl);
        case Type::Kind::NAMED:
            break;
        }
        throw std::logic_error("unknown type " + typeToString(type));
    }

    // A string is a pointer to its bytes and its length. It may contain NULs, and doesn't end with
    // one.
    llvm::StructType* stringType()
    {
        return llvm::StructType::get(m_builder.getPtrTy(), m_builder.getInt64Ty());
    }

    // The items, the length, and how many items there is space for
    llvm::StructType* listType()
    {
        return llvm::StructType::get(m_builder.getPtrTy(), m_builder.getInt64Ty(),
                                     m_builder.getInt64Ty());
    }

    llvm::StructType* fieldsType(const std::vector<NodeStructField>& fields)
    {
        std::vector<llvm::Type*> types;
        for (const NodeStructField& field : fields)
            types.push_back(llvmType(field.type));
        return llvm::StructType::get(m_context, types);
    }

    llvm::StructType* structType(const NodeStruct* decl)
    {
        llvm::StructType*& type = m_types[decl];
        if (!type)
            type = fieldsType(decl->fields);
        return type;
    }

    // The index of the variant, then enough space for the values of the largest one
    llvm::StructType* enumType(const NodeEnum* decl)
    {
        if (const auto it = m_types.find(decl); it != m_types.end())
            return it->second;

        size_t words = 0;
        for (const NodeVariant* variant : decl->variants)
            words = std::max(words, sizeInWords(variant->fields));
        llvm::StructType* type = llvm::StructType::get(
            m_builder.getInt64Ty(), llvm::ArrayType::get(m_builder.getInt64Ty(), words));
        m_types[decl] = type;
        return type;
    }

    // At least the size of the fields, in units of 8 bytes. Counting each field as whole words
    // means we don't have to know how the target lays them out.
    size_t sizeInWords(const std::vector<NodeStructField>& fields)
    {
        size_t words = 0;
        for (const NodeStructField& field : fields)
        {
            if (field.type->is(Type::Kind::STRING))
                words += 2;
            else if (field.type->is(Type::Kind::STRUCT))
                words += sizeInWords(field.type->struct_decl->fields);
            else if (field.type->is(Type::Kind::ENUM))
                words += 1 + enumType(field.type->enum_decl)->getElementType(1)->getArrayNumElements();
            else
                words += 1;
        }
        return words;
    }

    llvm::FunctionType* fnType(const Type* type)
    {
        std::vector<llvm::Type*> params;
        for (const Type* param : type->params)
            params.push_back(llvmType(param));
        return llvm::FunctionType::get(llvmType(type->ret), params, false);
    }

    // --- Blocks and variables ---

    llvm::BasicBlock* newBlock(const std::string& name, llvm::Function* function = nullptr)
    {
        if (!function)
            function = m_builder.GetInsertBlock()->getParent();
        return llvm::BasicBlock::Create(m_context, name, function);
    }

    void startBlock(llvm::BasicBlock* block)
    {
        m_builder.SetInsertPoint(block);
    }

    // Whether the current block already ended, e.g. with a return. Nothing may be added after that.
    [[nodiscard]] bool isTerminated() const
    {
        return m_builder.GetInsertBlock()->getTerminator() != nullptr;
    }

    void branchTo(llvm::BasicBlock* block)
    {
        if (!isTerminated())
            m_builder.CreateBr(block);
    }

    void createVar(const Var* var, llvm::Value* value)
    {
        llvm::AllocaInst* alloca = createAlloca(llvmType(var->type), var->name);
        m_builder.CreateStore(value, alloca);
        m_vars[var] = alloca;
    }

    llvm::AllocaInst* createAlloca(llvm::Type* type, const std::string& name)
    {
        // Allocate in the entry block: an alloca in a loop would grow the stack on every iteration.
        llvm::BasicBlock& entry = m_builder.GetInsertBlock()->getParent()->getEntryBlock();
        llvm::IRBuilder<> entry_builder(&entry, entry.begin());
        return entry_builder.CreateAlloca(type, nullptr, name);
    }

    // --- Functions ---

    void genFn(const NodeFn* fn)
    {
        llvm::Function* function = m_fns.at(fn);
        startBlock(newBlock("entry", function));
        for (size_t i = 0; i < fn->params.size(); i++)
        {
            llvm::Argument* arg = function->getArg(i);
            arg->setName(fn->params[i].ident.value);
            createVar(fn->params[i].var, arg);
        }

        if (fn->body_expr)
            genReturn(fn->body_expr);
        else
            genStatements(fn->body->stmts);

        if (isTerminated())
            return;
        if (fn->ret->is(Type::Kind::VOID))
            m_builder.CreateRetVoid();
        else
            m_builder.CreateUnreachable(); // the checker made sure we can't get here
    }

    // Generates a Helium function that calls the C one, so that the rest of the generator can treat
    // both kinds the same.
    void genExternFn(const NodeFn* fn)
    {
        const auto c_type = [&](const Type* type)
        { return type->is(Type::Kind::STRING) ? m_builder.getPtrTy() : llvmType(type); };
        std::vector<llvm::Type*> params;
        for (const NodeParam& param : fn->params)
            params.push_back(c_type(param.type));
        const llvm::FunctionCallee c_fn = m_module.getOrInsertFunction(
            fn->ident.value, llvm::FunctionType::get(c_type(fn->ret), params, false));

        llvm::Function* function = m_fns.at(fn);
        startBlock(newBlock("entry", function));

        std::vector<llvm::Value*> args;
        for (size_t i = 0; i < fn->params.size(); i++)
        {
            llvm::Value* arg = function->getArg(i);
            if (fn->params[i].type->is(Type::Kind::C_INT))
                arg = m_builder.CreateTrunc(arg, m_builder.getInt32Ty());
            else if (fn->params[i].type->is(Type::Kind::STRING))
                arg = genCString(arg);
            args.push_back(arg);
        }

        llvm::CallInst* call = m_builder.CreateCall(c_fn, args);

        // C expects whoever passes a small integer to extend it to a full register.
        const auto extension = [](const Type* type)
        {
            if (type->is(Type::Kind::C_INT))
                return llvm::Attribute::SExt;
            return type->is(Type::Kind::BOOL) || type->is(Type::Kind::BYTE)
                       ? llvm::Attribute::ZExt
                       : llvm::Attribute::None;
        };
        for (size_t i = 0; i < fn->params.size(); i++)
        {
            if (const auto attribute = extension(fn->params[i].type))
                call->addParamAttr(i, attribute);
        }
        if (const auto attribute = extension(fn->ret))
            call->addRetAttr(attribute);

        if (fn->ret->is(Type::Kind::VOID))
            m_builder.CreateRetVoid();
        else if (fn->ret->is(Type::Kind::C_INT))
            m_builder.CreateRet(m_builder.CreateSExt(call, m_builder.getInt64Ty()));
        else if (fn->ret->is(Type::Kind::STRING))
            m_builder.CreateRet(genStringFromC(call));
        else
            m_builder.CreateRet(call);
    }

    // --- Statements ---

    void genStatements(const std::vector<NodeStmt*>& stmts)
    {
        for (const NodeStmt* stmt : stmts)
        {
            // Skip code after a return, break, continue or exit.
            if (isTerminated())
                return;
            genStatement(stmt);
        }
    }

    void genStatement(const NodeStmt* stmt)
    {
        std::visit(overloaded{
                       [&](const NodeStmtLet* let)
                       { createVar(let->var, genExpression(let->expr)); },
                       [&](const NodeStmtAssign* assign)
                       {
                           // The value comes first: it may push to the list that the target is in,
                           // which can move its items.
                           llvm::Value* value = genExpression(assign->expr);
                           m_builder.CreateStore(value, genAddress(assign->target));
                       },
                       [&](const NodeStmtExpr* stmt_expr) { genExpression(stmt_expr->expr); },
                       [&](const NodeStmtReturn* ret) { genReturn(ret->expr); },
                       [&](const NodeStmtBreak*) { m_builder.CreateBr(m_loops.back().end); },
                       [&](const NodeStmtContinue*) { m_builder.CreateBr(m_loops.back().cond); },
                       [&](const NodeScope* scope) { genStatements(scope->stmts); },
                       [&](const NodeStmtIf* stmt_if) { genIf(stmt_if); },
                       [&](const NodeStmtWhile* stmt_while) { genWhile(stmt_while); },
                       [&](const NodeStmtMatch* match) { genMatch(match); },
                   },
                   stmt->var);
    }

    void genReturn(const NodeExpr* expr)
    {
        llvm::Value* value = expr ? genExpression(expr) : nullptr;
        if (isTerminated())
            return; // the expression was a call to exit
        if (!expr || expr->type->is(Type::Kind::VOID))
            m_builder.CreateRetVoid();
        else
            m_builder.CreateRet(value);
    }

    void genIf(const NodeStmtIf* stmt_if)
    {
        llvm::Value* cond = genCondition(stmt_if->cond);
        llvm::BasicBlock* then_block = newBlock("if.then");
        llvm::BasicBlock* else_block = stmt_if->else_stmt ? newBlock("if.else") : nullptr;
        llvm::BasicBlock* end_block = newBlock("if.end");
        m_builder.CreateCondBr(cond, then_block, else_block ? else_block : end_block);

        startBlock(then_block);
        genStatements(stmt_if->scope->stmts);
        branchTo(end_block);

        if (else_block)
        {
            startBlock(else_block);
            genStatement(stmt_if->else_stmt);
            branchTo(end_block);
        }

        // If neither branch gets here, drop the block. The current one is then terminated, which
        // tells our caller to skip whatever follows.
        if (end_block->use_empty())
            end_block->eraseFromParent();
        else
            startBlock(end_block);
    }

    void genWhile(const NodeStmtWhile* stmt_while)
    {
        llvm::BasicBlock* cond_block = newBlock("while.cond");
        llvm::BasicBlock* body_block = newBlock("while.body");
        llvm::BasicBlock* end_block = newBlock("while.end");
        m_builder.CreateBr(cond_block);

        startBlock(cond_block);
        m_builder.CreateCondBr(genCondition(stmt_while->cond), body_block, end_block);

        startBlock(body_block);
        m_loops.push_back({cond_block, end_block});
        genStatements(stmt_while->scope->stmts);
        m_loops.pop_back();
        branchTo(cond_block);

        startBlock(end_block);
    }

    void genMatch(const NodeStmtMatch* match)
    {
        // Work on a copy, so that the arms can change the original.
        const Type* type = match->value->type;
        llvm::Value* value = genExpression(match->value);
        if (type->is(Type::Kind::POINTER))
        {
            type = type->elem;
            checkNotNull(value, match->value->loc);
            value = m_builder.CreateLoad(llvmType(type), value);
        }
        llvm::AllocaInst* copy = createAlloca(llvmType(type), "match");
        m_builder.CreateStore(value, copy);

        llvm::BasicBlock* else_block = newBlock("match.else");
        llvm::BasicBlock* end_block = newBlock("match.end");
        llvm::SwitchInst* branch =
            m_builder.CreateSwitch(m_builder.CreateExtractValue(value, 0), else_block);

        for (const NodeMatchArm& arm : match->arms)
        {
            llvm::BasicBlock* block = newBlock("match." + arm.ident.value);
            branch->addCase(m_builder.getInt64(arm.variant->index), block);
            startBlock(block);

            llvm::StructType* values_type = fieldsType(arm.variant->fields);
            llvm::Value* values = m_builder.CreateStructGEP(llvmType(type), copy, 1);
            for (size_t i = 0; i < arm.vars.size(); i++)
            {
                if (arm.vars[i])
                {
                    createVar(arm.vars[i], m_builder.CreateLoad(
                                               values_type->getElementType(i),
                                               m_builder.CreateStructGEP(values_type, values, i)));
                }
            }
            genStatements(arm.scope->stmts);
            branchTo(end_block);
        }

        startBlock(else_block);
        if (match->else_scope)
        {
            genStatements(match->else_scope->stmts);
            branchTo(end_block);
        }
        else
        {
            m_builder.CreateUnreachable(); // the checker made sure that every variant has an arm
        }

        // As in genIf
        if (end_block->use_empty())
            end_block->eraseFromParent();
        else
            startBlock(end_block);
    }

    // --- Expressions ---

    // Returns null for expressions of type void.
    llvm::Value* genExpression(const NodeExpr* expr)
    {
        return std::visit(
            overloaded{
                [&](const NodeIntLit* lit) -> llvm::Value*
                { return m_builder.getInt64(static_cast<uint64_t>(lit->value)); },
                [&](const NodeByteLit* lit) -> llvm::Value*
                { return m_builder.getInt8(lit->value); },
                [&](const NodeNull*) -> llvm::Value*
                { return llvm::ConstantPointerNull::get(m_builder.getPtrTy()); },
                [&](const NodeField* field) { return genField(expr, field); },
                [&](const NodeIndex* index) { return genIndex(expr, index); },
                [&](const NodeSlice* slice) { return genSlice(expr->loc, slice); },
                [&](const NodeCast* cast) { return genCast(cast); },
                [&](const NodeListLit* lit) -> llvm::Value*
                {
                    llvm::Value* list = genAlloc(sizeOf(listType()));
                    m_builder.CreateStore(llvm::Constant::getNullValue(listType()), list);
                    for (const NodeExpr* item : lit->items)
                        genPush(list, genExpression(item));
                    return list;
                },
                [&](const NodeStructLit* lit) -> llvm::Value*
                {
                    llvm::Value* value = llvm::PoisonValue::get(llvmType(expr->type));
                    for (const NodeStructLit::Field& field : lit->fields)
                    {
                        value = m_builder.CreateInsertValue(value, genExpression(field.value),
                                                            field.index);
                    }
                    return value;
                },
                [&](const NodeNew* node) -> llvm::Value*
                {
                    llvm::Value* value = genExpression(node->value);
                    llvm::Value* pointer = genAlloc(sizeOf(value->getType()));
                    m_builder.CreateStore(value, pointer);
                    return pointer;
                },
                [&](const NodeBoolLit* lit) -> llvm::Value*
                { return m_builder.getInt1(lit->value); },
                [&](const NodeStringLit* lit) { return genString(lit->value); },
                [&](const NodeIdent* ident) -> llvm::Value*
                {
                    if (ident->fn)
                        return m_fns.at(ident->fn);
                    return m_builder.CreateLoad(llvmType(ident->var->type), m_vars.at(ident->var),
                                                ident->name);
                },
                [&](const NodeCall* call) -> llvm::Value*
                {
                    if (call->kind != NodeCall::Kind::FUNCTION)
                        return genFieldCall(expr, call);

                    llvm::Value* callee = genExpression(call->callee);
                    std::vector<llvm::Value*> args;
                    for (const NodeExpr* arg : call->args)
                        args.push_back(genExpression(arg));
                    llvm::Value* result =
                        m_builder.CreateCall(fnType(call->callee->type), callee, args);
                    return expr->type->is(Type::Kind::VOID) ? nullptr : result;
                },
                [&](const NodeBuiltinCall* call) -> llvm::Value*
                {
                    if (call->builtin == TokenType::EXIT)
                        genExit(genExpression(call->arg));
                    else
                        genPrint(call->arg, call->builtin == TokenType::PRINTLN);
                    return nullptr;
                },
                [&](const NodeUnExpr* unary) -> llvm::Value*
                {
                    if (unary->op == TokenType::NOT)
                        return m_builder.CreateNot(genCondition(unary->operand), "nottmp");
                    if (unary->op == TokenType::STAR)
                        return m_builder.CreateLoad(llvmType(expr->type), genAddress(expr));
                    return m_builder.CreateNeg(genExpression(unary->operand), "negtmp");
                },
                [&](const NodeBinExpr* binary) { return genBinExpr(binary); },
            },
            expr->var);
    }

    llvm::Value* genBinExpr(const NodeBinExpr* binary)
    {
        const TokenType op = binary->op.type;
        if (op == TokenType::AND_AND || op == TokenType::OR_OR)
            return genLogical(binary);

        llvm::Value* lhs = genExpression(binary->lhs);
        llvm::Value* rhs = genExpression(binary->rhs);
        const Type* type = binary->lhs->type;
        if (type->is(Type::Kind::STRING))
        {
            if (op == TokenType::PLUS)
                return genConcat(lhs, rhs);
            llvm::Value* equal = genStringsEqual(lhs, rhs);
            return op == TokenType::EQ_EQ ? equal : m_builder.CreateNot(equal, "netmp");
        }
        if (type->is(Type::Kind::ENUM))
        {
            lhs = m_builder.CreateExtractValue(lhs, 0);
            rhs = m_builder.CreateExtractValue(rhs, 0);
        }
        // In arithmetic and comparisons, a byte counts as an int.
        lhs = widen(lhs);
        rhs = widen(rhs);

        if (op == TokenType::F_SLASH || op == TokenType::PERCENT)
        {
            check(m_builder.CreateICmpNE(rhs, m_builder.getInt64(0)), binary->op.loc,
                  "division by zero");
        }
        switch (op)
        {
        case TokenType::PLUS:
            return m_builder.CreateAdd(lhs, rhs, "addtmp");
        case TokenType::MINUS:
            return m_builder.CreateSub(lhs, rhs, "subtmp");
        case TokenType::STAR:
            return m_builder.CreateMul(lhs, rhs, "multmp");
        case TokenType::F_SLASH:
            return m_builder.CreateSDiv(lhs, rhs, "divtmp");
        case TokenType::PERCENT:
            return m_builder.CreateSRem(lhs, rhs, "remtmp");
        case TokenType::EQ_EQ:
            return m_builder.CreateICmpEQ(lhs, rhs, "eqtmp");
        case TokenType::NOT_EQ:
            return m_builder.CreateICmpNE(lhs, rhs, "netmp");
        case TokenType::LESS:
            return m_builder.CreateICmpSLT(lhs, rhs, "lttmp");
        case TokenType::GREATER:
            return m_builder.CreateICmpSGT(lhs, rhs, "gttmp");
        case TokenType::LESS_EQ:
            return m_builder.CreateICmpSLE(lhs, rhs, "letmp");
        case TokenType::GREATER_EQ:
            return m_builder.CreateICmpSGE(lhs, rhs, "getmp");
        default:
            throw std::logic_error("unknown binary operator " + tokenTypeToString(op));
        }
    }

    // `&&` and `||`, which only evaluate the right side if the left one doesn't decide the result.
    llvm::Value* genLogical(const NodeBinExpr* binary)
    {
        const bool is_and = binary->op.type == TokenType::AND_AND;

        llvm::Value* lhs = genCondition(binary->lhs);
        llvm::BasicBlock* lhs_block = m_builder.GetInsertBlock();
        llvm::BasicBlock* rhs_block = newBlock(is_and ? "and.rhs" : "or.rhs");
        llvm::BasicBlock* end_block = newBlock(is_and ? "and.end" : "or.end");
        m_builder.CreateCondBr(lhs, is_and ? rhs_block : end_block, is_and ? end_block : rhs_block);

        startBlock(rhs_block);
        llvm::Value* rhs = genCondition(binary->rhs);
        rhs_block = m_builder.GetInsertBlock(); // the right side may have added blocks
        m_builder.CreateBr(end_block);

        startBlock(end_block);
        llvm::PHINode* result = m_builder.CreatePHI(m_builder.getInt1Ty(), 2);
        result->addIncoming(m_builder.getInt1(!is_and), lhs_block);
        result->addIncoming(rhs, rhs_block);
        return result;
    }

    // Generates an expression and converts it to an i1.
    llvm::Value* genCondition(const NodeExpr* expr)
    {
        llvm::Value* value = genExpression(expr);
        switch (expr->type->kind)
        {
        case Type::Kind::BOOL:
            return value;
        case Type::Kind::INT:
        case Type::Kind::BYTE:
        case Type::Kind::POINTER:
            return m_builder.CreateIsNotNull(value, "cond");
        case Type::Kind::STRING:
            return m_builder.CreateIsNotNull(m_builder.CreateExtractValue(value, 1), "cond");
        default:
            throw std::logic_error("condition of type " + typeToString(expr->type));
        }
    }

    llvm::Value* widen(llvm::Value* value)
    {
        if (value->getType() != m_builder.getInt8Ty())
            return value;
        return m_builder.CreateZExt(value, m_builder.getInt64Ty());
    }

    llvm::Value* genAddress(const NodeExpr* expr)
    {
        if (const auto* ident = std::get_if<NodeIdent*>(&expr->var))
            return m_vars.at((*ident)->var);

        if (const auto* unary = std::get_if<NodeUnExpr*>(&expr->var))
        {
            llvm::Value* pointer = genExpression((*unary)->operand);
            checkNotNull(pointer, expr->loc);
            return pointer;
        }

        if (const auto* index = std::get_if<NodeIndex*>(&expr->var))
        {
            llvm::Value* list = genExpression((*index)->base);
            llvm::Value* i = genExpression((*index)->index);
            llvm::Value* header = m_builder.CreateLoad(listType(), list);
            checkIndex(i, m_builder.CreateExtractValue(header, 1), (*index)->index->loc);
            return m_builder.CreateGEP(llvmType(expr->type),
                                       m_builder.CreateExtractValue(header, 0), i);
        }

        const NodeField* field = std::get<NodeField*>(expr->var);
        const Type* base_type = field->base->type;
        llvm::Value* base;
        if (base_type->is(Type::Kind::POINTER))
        {
            base = genExpression(field->base);
            base_type = base_type->elem;
            checkNotNull(base, field->name.loc);
        }
        else
        {
            base = genAddress(field->base);
        }
        return m_builder.CreateStructGEP(llvmType(base_type), base, field->index);
    }

    llvm::Value* genField(const NodeExpr* expr, const NodeField* field)
    {
        switch (field->kind)
        {
        case NodeField::Kind::VARIANT:
            return genVariant(expr->type, field->variant, {});
        case NodeField::Kind::DATA:
            return m_builder.CreateExtractValue(genExpression(field->base), 0);
        case NodeField::Kind::LENGTH:
        {
            llvm::Value* base = genExpression(field->base);
            if (field->base->type->is(Type::Kind::LIST))
                base = m_builder.CreateLoad(listType(), base);
            return m_builder.CreateExtractValue(base, 1);
        }
        case NodeField::Kind::STRUCT_FIELD:
            break;
        }

        if (isAddressable(expr))
            return m_builder.CreateLoad(llvmType(expr->type), genAddress(expr), field->name.value);
        return m_builder.CreateExtractValue(genExpression(field->base), field->index);
    }

    llvm::Value* genIndex(const NodeExpr* expr, const NodeIndex* index)
    {
        if (index->base->type->is(Type::Kind::LIST))
            return m_builder.CreateLoad(llvmType(expr->type), genAddress(expr));

        llvm::Value* string = genExpression(index->base);
        llvm::Value* i = genExpression(index->index);
        checkIndex(i, m_builder.CreateExtractValue(string, 1), index->index->loc);
        return m_builder.CreateLoad(
            m_builder.getInt8Ty(),
            m_builder.CreateGEP(m_builder.getInt8Ty(), m_builder.CreateExtractValue(string, 0), i));
    }

    // The result shares its bytes with the original, which is safe since strings can't change.
    llvm::Value* genSlice(const Loc loc, const NodeSlice* slice)
    {
        llvm::Value* string = genExpression(slice->base);
        llvm::Value* length = m_builder.CreateExtractValue(string, 1);
        llvm::Value* from = slice->from ? genExpression(slice->from) : m_builder.getInt64(0);
        llvm::Value* to = slice->to ? genExpression(slice->to) : length;

        // As unsigned numbers, negative ones are larger than any length.
        check(m_builder.CreateAnd(m_builder.CreateICmpULE(from, to),
                                  m_builder.CreateICmpULE(to, length)),
              loc, "slice %lld:%lld is out of range (the length is %lld)", {from, to, length});
        return makeString(m_builder.CreateGEP(m_builder.getInt8Ty(),
                                              m_builder.CreateExtractValue(string, 0), from),
                          m_builder.CreateSub(to, from));
    }

    // Enum.Variant(...), list.push(...) or list.pop()
    llvm::Value* genFieldCall(const NodeExpr* expr, const NodeCall* call)
    {
        const NodeField* field = std::get<NodeField*>(call->callee->var);
        if (call->kind == NodeCall::Kind::VARIANT)
        {
            std::vector<llvm::Value*> values;
            for (const NodeExpr* arg : call->args)
                values.push_back(genExpression(arg));
            return genVariant(expr->type, field->variant, values);
        }

        llvm::Value* list = genExpression(field->base);
        if (call->kind == NodeCall::Kind::PUSH)
        {
            genPush(list, genExpression(call->args[0]));
            return nullptr;
        }

        llvm::Value* length_address = m_builder.CreateStructGEP(listType(), list, 1);
        llvm::Value* length = m_builder.CreateLoad(m_builder.getInt64Ty(), length_address);
        check(m_builder.CreateIsNotNull(length), field->name.loc, "pop from an empty list");
        llvm::Value* last = m_builder.CreateSub(length, m_builder.getInt64(1));
        m_builder.CreateStore(last, length_address);
        llvm::Value* items = m_builder.CreateLoad(m_builder.getPtrTy(), list);
        llvm::Type* type = llvmType(expr->type);
        return m_builder.CreateLoad(type, m_builder.CreateGEP(type, items, last));
    }

    llvm::Value* genVariant(const Type* type, const NodeVariant* variant,
                            const std::vector<llvm::Value*>& values)
    {
        llvm::Type* enum_type = llvmType(type);
        llvm::Value* tag = m_builder.getInt64(variant->index);
        if (values.empty())
            return m_builder.CreateInsertValue(llvm::Constant::getNullValue(enum_type), tag, 0);

        // Build it in memory, where the values can be written over the untyped space. Clear that
        // first, so that no part of it is uninitialized.
        llvm::AllocaInst* memory = createAlloca(enum_type, variant->ident.value);
        m_builder.CreateStore(llvm::Constant::getNullValue(enum_type), memory);
        m_builder.CreateStore(tag, memory);
        llvm::StructType* values_type = fieldsType(variant->fields);
        llvm::Value* space = m_builder.CreateStructGEP(enum_type, memory, 1);
        for (size_t i = 0; i < values.size(); i++)
            m_builder.CreateStore(values[i], m_builder.CreateStructGEP(values_type, space, i));
        return m_builder.CreateLoad(enum_type, memory);
    }

    llvm::Value* genCast(const NodeCast* cast)
    {
        llvm::Value* value = genExpression(cast->args[0]);
        const Type* from = cast->args[0]->type;

        if (cast->type->is(Type::Kind::INT))
            return m_builder.CreateZExt(value, m_builder.getInt64Ty());
        if (cast->type->is(Type::Kind::BYTE))
            return m_builder.CreateTrunc(value, m_builder.getInt8Ty());

        // The rest convert to a string.
        if (cast->args.size() == 2)
            return makeString(value, genExpression(cast->args[1]));
        if (from->is(Type::Kind::BOOL))
            return m_builder.CreateSelect(value, genString("true"), genString("false"));
        if (from->is(Type::Kind::BYTE))
        {
            llvm::Value* data = genAlloc(m_builder.getInt64(1));
            m_builder.CreateStore(value, data);
            return makeString(data, m_builder.getInt64(1));
        }
        if (from->is(Type::Kind::LIST))
        {
            // Copy the bytes, since the list can still change.
            llvm::Value* header = m_builder.CreateLoad(listType(), value);
            llvm::Value* length = m_builder.CreateExtractValue(header, 1);
            llvm::Value* data = genAlloc(length);
            genCopy(data, m_builder.CreateExtractValue(header, 0), length);
            return makeString(data, length);
        }

        constexpr int MAX_SIZE = 21; // "-9223372036854775808" and a NUL
        llvm::Value* data = genAlloc(m_builder.getInt64(MAX_SIZE));
        const llvm::FunctionCallee snprintf_fn = m_module.getOrInsertFunction(
            "snprintf",
            llvm::FunctionType::get(
                m_builder.getInt32Ty(),
                {m_builder.getPtrTy(), m_builder.getInt64Ty(), m_builder.getPtrTy()}, true));
        llvm::Value* length = m_builder.CreateCall(
            snprintf_fn, {data, m_builder.getInt64(MAX_SIZE), genCLiteral("%lld"), value});
        return makeString(data, m_builder.CreateSExt(length, m_builder.getInt64Ty()));
    }

    // --- Runtime checks ---

    // Stops the program with an error if `ok` is false. `message` is a printf format for `args`.
    void check(llvm::Value* ok, const Loc loc, const std::string& message,
               const std::vector<llvm::Value*>& args = {})
    {
        llvm::BasicBlock* fail_block = newBlock("fail");
        llvm::BasicBlock* ok_block = newBlock("ok");
        m_builder.CreateCondBr(ok, ok_block, fail_block);

        startBlock(fail_block);
        const llvm::FunctionCallee dprintf_fn = m_module.getOrInsertFunction(
            "dprintf",
            llvm::FunctionType::get(m_builder.getInt32Ty(),
                                    {m_builder.getInt32Ty(), m_builder.getPtrTy()}, true));
        std::vector<llvm::Value*> all_args{m_builder.getInt32(2), // stderr
                                           genCLiteral("%s: runtime error: " + message + "\n"),
                                           genCLiteral(locToString(loc))};
        all_args.insert(all_args.end(), args.begin(), args.end());
        m_builder.CreateCall(dprintf_fn, all_args);
        genExit(m_builder.getInt64(1));

        startBlock(ok_block);
    }

    void checkNotNull(llvm::Value* pointer, const Loc loc)
    {
        check(m_builder.CreateIsNotNull(pointer), loc, "null pointer");
    }

    void checkIndex(llvm::Value* index, llvm::Value* length, const Loc loc)
    {
        // As an unsigned number, a negative index is larger than any length.
        check(m_builder.CreateICmpULT(index, length), loc,
              "index %lld is out of range (the length is %lld)", {index, length});
    }

    // --- Memory, strings and lists ---

    llvm::Value* sizeOf(llvm::Type* type)
    {
        return llvm::ConstantExpr::getSizeOf(type);
    }

    // Nothing is ever freed: compilers don't run for long, and it keeps the language simple.
    llvm::Value* genAlloc(llvm::Value* size)
    {
        return m_builder.CreateCall(allocFn(), {size});
    }

    // Starts generating a function that the compiler itself needs. Generate its body, then restore
    // the insert point.
    llvm::Function* newRuntimeFn(const std::string& name, llvm::Type* ret,
                                 const std::vector<llvm::Type*>& params)
    {
        llvm::Function* function =
            llvm::Function::Create(llvm::FunctionType::get(ret, params, false),
                                   llvm::Function::InternalLinkage, name, m_module);
        startBlock(newBlock("entry", function));
        return function;
    }

    llvm::Function* allocFn()
    {
        if (m_alloc_fn)
            return m_alloc_fn;

        const llvm::IRBuilderBase::InsertPointGuard guard(m_builder);
        m_alloc_fn = newRuntimeFn("helium.alloc", m_builder.getPtrTy(), {m_builder.getInt64Ty()});

        // One byte extra, since malloc(0) may return null
        const llvm::FunctionCallee malloc_fn = m_module.getOrInsertFunction(
            "malloc", m_builder.getPtrTy(), m_builder.getInt64Ty());
        llvm::Value* memory = m_builder.CreateCall(
            malloc_fn, {m_builder.CreateAdd(m_alloc_fn->getArg(0), m_builder.getInt64(1))});

        llvm::BasicBlock* fail_block = newBlock("fail");
        llvm::BasicBlock* ok_block = newBlock("ok");
        m_builder.CreateCondBr(m_builder.CreateIsNull(memory), fail_block, ok_block);
        startBlock(fail_block);
        const llvm::FunctionCallee perror_fn =
            m_module.getOrInsertFunction("perror", m_builder.getVoidTy(), m_builder.getPtrTy());
        m_builder.CreateCall(perror_fn, {genCLiteral("runtime error")});
        genExit(m_builder.getInt64(1));
        startBlock(ok_block);
        m_builder.CreateRet(memory);
        return m_alloc_fn;
    }

    // Makes sure that a list has space for one more item.
    llvm::Function* reserveFn()
    {
        if (m_reserve_fn)
            return m_reserve_fn;

        const llvm::IRBuilderBase::InsertPointGuard guard(m_builder);
        m_reserve_fn = newRuntimeFn("helium.list_reserve", m_builder.getVoidTy(),
                                    {m_builder.getPtrTy(), m_builder.getInt64Ty()});
        llvm::Value* list = m_reserve_fn->getArg(0);
        llvm::Value* item_size = m_reserve_fn->getArg(1);

        llvm::Value* header = m_builder.CreateLoad(listType(), list);
        llvm::Value* length = m_builder.CreateExtractValue(header, 1);
        llvm::Value* capacity = m_builder.CreateExtractValue(header, 2);
        llvm::BasicBlock* grow_block = newBlock("grow");
        llvm::BasicBlock* end_block = newBlock("end");
        m_builder.CreateCondBr(m_builder.CreateICmpEQ(length, capacity), grow_block, end_block);

        startBlock(grow_block);
        llvm::Value* new_capacity =
            m_builder.CreateSelect(m_builder.CreateIsNull(capacity), m_builder.getInt64(4),
                                   m_builder.CreateMul(capacity, m_builder.getInt64(2)));
        llvm::Value* items = genAlloc(m_builder.CreateMul(new_capacity, item_size));
        genCopy(items, m_builder.CreateExtractValue(header, 0),
                m_builder.CreateMul(length, item_size));
        m_builder.CreateStore(items, list);
        m_builder.CreateStore(new_capacity, m_builder.CreateStructGEP(listType(), list, 2));
        m_builder.CreateBr(end_block);

        startBlock(end_block);
        m_builder.CreateRetVoid();
        return m_reserve_fn;
    }

    void genPush(llvm::Value* list, llvm::Value* value)
    {
        m_builder.CreateCall(reserveFn(), {list, sizeOf(value->getType())});
        llvm::Value* items = m_builder.CreateLoad(m_builder.getPtrTy(), list);
        llvm::Value* length_address = m_builder.CreateStructGEP(listType(), list, 1);
        llvm::Value* length = m_builder.CreateLoad(m_builder.getInt64Ty(), length_address);
        m_builder.CreateStore(value, m_builder.CreateGEP(value->getType(), items, length));
        m_builder.CreateStore(m_builder.CreateAdd(length, m_builder.getInt64(1)), length_address);
    }

    void genCopy(llvm::Value* to, llvm::Value* from, llvm::Value* size)
    {
        m_builder.CreateMemCpy(to, llvm::MaybeAlign(), from, llvm::MaybeAlign(), size);
    }

    llvm::Value* makeString(llvm::Value* data, llvm::Value* length)
    {
        llvm::Value* string = llvm::PoisonValue::get(stringType());
        string = m_builder.CreateInsertValue(string, data, 0);
        return m_builder.CreateInsertValue(string, length, 1);
    }

    llvm::Value* genConcat(llvm::Value* a, llvm::Value* b)
    {
        llvm::Value* a_length = m_builder.CreateExtractValue(a, 1);
        llvm::Value* b_length = m_builder.CreateExtractValue(b, 1);
        llvm::Value* length = m_builder.CreateAdd(a_length, b_length);
        llvm::Value* data = genAlloc(length);
        genCopy(data, m_builder.CreateExtractValue(a, 0), a_length);
        genCopy(m_builder.CreateGEP(m_builder.getInt8Ty(), data, a_length),
                m_builder.CreateExtractValue(b, 0), b_length);
        return makeString(data, length);
    }

    llvm::Value* genStringsEqual(llvm::Value* a, llvm::Value* b)
    {
        llvm::Value* length = m_builder.CreateExtractValue(a, 1);
        llvm::Value* same_length =
            m_builder.CreateICmpEQ(length, m_builder.CreateExtractValue(b, 1));
        llvm::BasicBlock* start_block = m_builder.GetInsertBlock();
        llvm::BasicBlock* compare_block = newBlock("str.compare");
        llvm::BasicBlock* end_block = newBlock("str.end");
        m_builder.CreateCondBr(same_length, compare_block, end_block);

        startBlock(compare_block);
        const llvm::FunctionCallee memcmp_fn =
            m_module.getOrInsertFunction("memcmp", m_builder.getInt32Ty(), m_builder.getPtrTy(),
                                         m_builder.getPtrTy(), m_builder.getInt64Ty());
        llvm::Value* difference =
            m_builder.CreateCall(memcmp_fn, {m_builder.CreateExtractValue(a, 0),
                                             m_builder.CreateExtractValue(b, 0), length});
        llvm::Value* same_bytes = m_builder.CreateIsNull(difference);
        m_builder.CreateBr(end_block);

        startBlock(end_block);
        llvm::PHINode* result = m_builder.CreatePHI(m_builder.getInt1Ty(), 2);
        result->addIncoming(m_builder.getFalse(), start_block);
        result->addIncoming(same_bytes, compare_block);
        return result;
    }

    // Copies a string to add the NUL that C expects.
    llvm::Value* genCString(llvm::Value* string)
    {
        llvm::Value* length = m_builder.CreateExtractValue(string, 1);
        llvm::Value* data = genAlloc(m_builder.CreateAdd(length, m_builder.getInt64(1)));
        genCopy(data, m_builder.CreateExtractValue(string, 0), length);
        m_builder.CreateStore(m_builder.getInt8(0),
                              m_builder.CreateGEP(m_builder.getInt8Ty(), data, length));
        return data;
    }

    // Null becomes an empty string.
    llvm::Value* genStringFromC(llvm::Value* data)
    {
        data = m_builder.CreateSelect(m_builder.CreateIsNull(data), genCLiteral(""), data);
        const llvm::FunctionCallee strlen_fn =
            m_module.getOrInsertFunction("strlen", m_builder.getInt64Ty(), m_builder.getPtrTy());
        return makeString(data, m_builder.CreateCall(strlen_fn, {data}));
    }

    llvm::Value* genString(const std::string& value)
    {
        return makeString(genCLiteral(value), m_builder.getInt64(value.size()));
    }

    // A pointer to a constant, NUL-terminated string
    llvm::Value* genCLiteral(const std::string& value)
    {
        llvm::Value*& string = m_strings[value];
        if (!string)
            string = m_builder.CreateGlobalString(value, "str", 0, &m_module);
        return string;
    }

    // --- Built-in functions ---

    void genExit(llvm::Value* code)
    {
        const llvm::FunctionCallee exit_fn =
            m_module.getOrInsertFunction("exit", m_builder.getVoidTy(), m_builder.getInt32Ty());
        llvm::CallInst* call =
            m_builder.CreateCall(exit_fn, {m_builder.CreateTrunc(code, m_builder.getInt32Ty())});
        call->setDoesNotReturn();
        m_builder.CreateUnreachable();
    }

    void genPrint(const NodeExpr* expr, const bool newline)
    {
        llvm::Value* value = genExpression(expr);
        const std::string end = newline ? "\n" : "";
        if (expr->type->is(Type::Kind::INT))
            return genPrintf("%lld" + end, {value});
        if (expr->type->is(Type::Kind::BYTE))
            return genPrintf("%c" + end, {m_builder.CreateZExt(value, m_builder.getInt32Ty())});
        if (expr->type->is(Type::Kind::BOOL))
        {
            return genPrintf("%s" + end, {m_builder.CreateSelect(value, genCLiteral("true"),
                                                                 genCLiteral("false"))});
        }

        // printf would stop at a NUL.
        const bool is_mac = llvm::Triple(m_module.getTargetTriple()).isOSDarwin();
        llvm::Constant* stdout_address =
            m_module.getOrInsertGlobal(is_mac ? "__stdoutp" : "stdout", m_builder.getPtrTy());
        const llvm::FunctionCallee fwrite_fn = m_module.getOrInsertFunction(
            "fwrite", m_builder.getInt64Ty(), m_builder.getPtrTy(), m_builder.getInt64Ty(),
            m_builder.getInt64Ty(), m_builder.getPtrTy());
        m_builder.CreateCall(fwrite_fn,
                             {m_builder.CreateExtractValue(value, 0), m_builder.getInt64(1),
                              m_builder.CreateExtractValue(value, 1),
                              m_builder.CreateLoad(m_builder.getPtrTy(), stdout_address)});
        if (newline)
            genPrintf("\n", {});
    }

    void genPrintf(const std::string& format, std::vector<llvm::Value*> args)
    {
        const llvm::FunctionCallee printf_fn = m_module.getOrInsertFunction(
            "printf",
            llvm::FunctionType::get(m_builder.getInt32Ty(), {m_builder.getPtrTy()}, true));
        args.insert(args.begin(), genCLiteral(format));
        m_builder.CreateCall(printf_fn, args);
    }

    // Generates the functions that std/os.he declares to read the command line:
    //     extern fn helium_arg_count() -> int
    //     extern fn helium_arg(index: int) -> string
    void genArgFns()
    {
        m_argc = new llvm::GlobalVariable(m_module, m_builder.getInt64Ty(), false,
                                          llvm::GlobalValue::InternalLinkage,
                                          m_builder.getInt64(0), "helium.argc");
        m_argv = new llvm::GlobalVariable(
            m_module, m_builder.getPtrTy(), false, llvm::GlobalValue::InternalLinkage,
            llvm::ConstantPointerNull::get(m_builder.getPtrTy()), "helium.argv");

        newRuntimeFn("helium_arg_count", m_builder.getInt64Ty(), {});
        m_builder.CreateRet(m_builder.CreateLoad(m_builder.getInt64Ty(), m_argc));

        const llvm::Function* arg_fn =
            newRuntimeFn("helium_arg", m_builder.getPtrTy(), {m_builder.getInt64Ty()});
        llvm::Value* argv = m_builder.CreateLoad(m_builder.getPtrTy(), m_argv);
        m_builder.CreateRet(m_builder.CreateLoad(
            m_builder.getPtrTy(),
            m_builder.CreateGEP(m_builder.getPtrTy(), argv, arg_fn->getArg(0))));
    }

    struct Loop
    {
        llvm::BasicBlock* cond;
        llvm::BasicBlock* end;
    };

    const NodeProg& m_prog;
    llvm::LLVMContext m_context;
    llvm::Module m_module;
    llvm::IRBuilder<> m_builder;

    std::unordered_map<const NodeFn*, llvm::Function*> m_fns;
    std::unordered_map<const Var*, llvm::AllocaInst*> m_vars;
    std::unordered_map<const void*, llvm::StructType*> m_types; // by NodeStruct or NodeEnum
    std::map<std::string, llvm::Value*> m_strings;
    llvm::Function* m_alloc_fn = nullptr;
    llvm::Function* m_reserve_fn = nullptr;
    llvm::GlobalVariable* m_argc = nullptr;
    llvm::GlobalVariable* m_argv = nullptr;
    std::vector<Loop> m_loops; // innermost last
};
