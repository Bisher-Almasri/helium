//
// Created by Bisher Almasri on 2025-06-10.
//

#pragma once
#include "error.hpp"

#include <cctype>
#include <optional>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

enum class TokenType
{
    // KEYWORDS
    LET,
    IF,
    ELSE,
    ELIF,
    WHILE,
    BREAK,
    CONTINUE,
    FN,
    EXTERN,
    STRUCT,
    ENUM,
    MATCH,
    USE,
    NEW,
    NULL_,
    TRUE,
    FALSE,

    // BUILT-IN FUNCTIONS
    EXIT,
    PRINT,
    PRINTLN,

    // TYPES
    INT_TYPE,
    BYTE_TYPE,
    STRING_TYPE,
    BOOL_TYPE,
    VOID_TYPE,
    FUNC_TYPE,
    C_INT_TYPE,
    AUTO_TYPE,

    // IDENTIFIERS & CONSTANTS
    IDENT,
    INT_LIT,
    STRING_LIT,
    CHAR_LIT,

    // GROUPING SYMBOLS
    OPEN_PAREN,
    CLOSE_PAREN,
    OPEN_BRACKET,
    CLOSE_BRACKET,
    OPEN_SQUARE,
    CLOSE_SQUARE,
    COLON,
    COMMA,
    DOT,
    ARROW,

    // OPERATORS
    EQ,
    PLUS,
    MINUS,
    STAR,
    F_SLASH,
    PERCENT,
    EQ_EQ,
    NOT_EQ,
    LESS,
    GREATER,
    LESS_EQ,
    GREATER_EQ,
    AND_AND,
    OR_OR,
    NOT,

    END_OF_FILE
};

inline const std::unordered_map<std::string, TokenType> KEYWORDS{
    {"let", TokenType::LET},         {"if", TokenType::IF},
    {"else", TokenType::ELSE},       {"elif", TokenType::ELIF},
    {"while", TokenType::WHILE},     {"break", TokenType::BREAK},
    {"continue", TokenType::CONTINUE}, {"fn", TokenType::FN},
    {"extern", TokenType::EXTERN},   {"true", TokenType::TRUE},
    {"false", TokenType::FALSE},     {"exit", TokenType::EXIT},
    {"print", TokenType::PRINT},     {"println", TokenType::PRINTLN},
    {"int", TokenType::INT_TYPE},    {"string", TokenType::STRING_TYPE},
    {"bool", TokenType::BOOL_TYPE},  {"void", TokenType::VOID_TYPE},
    {"func", TokenType::FUNC_TYPE},  {"c_int", TokenType::C_INT_TYPE},
    {"auto", TokenType::AUTO_TYPE},  {"byte", TokenType::BYTE_TYPE},
    {"struct", TokenType::STRUCT},   {"enum", TokenType::ENUM},
    {"match", TokenType::MATCH},     {"use", TokenType::USE},
    {"new", TokenType::NEW},         {"null", TokenType::NULL_},
};

// Longer symbols come first, so that `==` isn't read as two `=`.
inline const std::vector<std::pair<std::string, TokenType>> SYMBOLS{
    {"->", TokenType::ARROW},        {"==", TokenType::EQ_EQ},
    {"!=", TokenType::NOT_EQ},       {"<=", TokenType::LESS_EQ},
    {">=", TokenType::GREATER_EQ},   {"&&", TokenType::AND_AND},
    {"||", TokenType::OR_OR},        {"(", TokenType::OPEN_PAREN},
    {")", TokenType::CLOSE_PAREN},   {"{", TokenType::OPEN_BRACKET},
    {"}", TokenType::CLOSE_BRACKET}, {":", TokenType::COLON},
    {",", TokenType::COMMA},         {"=", TokenType::EQ},
    {"+", TokenType::PLUS},          {"-", TokenType::MINUS},
    {"*", TokenType::STAR},          {"/", TokenType::F_SLASH},
    {"%", TokenType::PERCENT},       {"<", TokenType::LESS},
    {">", TokenType::GREATER},       {"!", TokenType::NOT},
    {"[", TokenType::OPEN_SQUARE},   {"]", TokenType::CLOSE_SQUARE},
    {".", TokenType::DOT},
};

inline std::string tokenTypeToString(const TokenType type)
{
    switch (type)
    {
    case TokenType::IDENT:
        return "identifier";
    case TokenType::INT_LIT:
        return "int literal";
    case TokenType::STRING_LIT:
        return "string literal";
    case TokenType::CHAR_LIT:
        return "character literal";
    case TokenType::END_OF_FILE:
        return "end of file";
    default:
        break;
    }

    for (const auto& [text, symbol] : SYMBOLS)
    {
        if (symbol == type)
            return "`" + text + "`";
    }
    for (const auto& [text, keyword] : KEYWORDS)
    {
        if (keyword == type)
            return "`" + text + "`";
    }
    return "unknown token";
}

// How tightly a binary operator binds, or nothing if the token isn't one.
inline std::optional<int> BinPrec(const TokenType type)
{
    switch (type)
    {
    case TokenType::OR_OR:
        return 1;
    case TokenType::AND_AND:
        return 2;
    case TokenType::EQ_EQ:
    case TokenType::NOT_EQ:
        return 3;
    case TokenType::LESS:
    case TokenType::GREATER:
    case TokenType::LESS_EQ:
    case TokenType::GREATER_EQ:
        return 4;
    case TokenType::PLUS:
    case TokenType::MINUS:
        return 5;
    case TokenType::STAR:
    case TokenType::F_SLASH:
    case TokenType::PERCENT:
        return 6;
    default:
        return {};
    }
}

struct Token
{
    TokenType type;
    Loc loc;
    std::string value{}; // only set for identifiers and literals
    bool newline_before = false;
};

class Tokenizer
{
  public:
    // Every token's location points at `file`, so it has to outlive them.
    Tokenizer(std::string src, const std::string* file) : m_src(std::move(src)), m_loc{file}
    {
    }

    // The result always ends with an END_OF_FILE token.
    std::vector<Token> tokenize()
    {
        while (true)
        {
            skipSpaceAndComments();
            m_start = m_loc;
            m_newline_before = m_newline;

            const char c = peek();
            if (m_idx >= m_src.size())
            {
                add(TokenType::END_OF_FILE);
                return std::move(m_tokens);
            }

            if (isIdentStart(c))
                readWord();
            else if (isDigit(c))
                readNumber();
            else if (c == '"')
                readString();
            else if (c == '\'')
                readChar();
            else
                readSymbol();
        }
    }

  private:
    static bool isDigit(const char c)
    {
        return std::isdigit(static_cast<unsigned char>(c));
    }

    static bool isIdentStart(const char c)
    {
        return std::isalpha(static_cast<unsigned char>(c)) || c == '_';
    }

    void add(const TokenType type, std::string value = {})
    {
        m_tokens.push_back({type, m_start, std::move(value), m_newline_before});
        m_newline = false;
    }

    void skipSpaceAndComments()
    {
        while (m_idx < m_src.size())
        {
            if (std::isspace(static_cast<unsigned char>(peek())))
            {
                consume();
            }
            else if (peek() == '/' && peek(1) == '/')
            {
                while (m_idx < m_src.size() && peek() != '\n')
                    consume();
            }
            else if (peek() == '/' && peek(1) == '*')
            {
                const Loc start = m_loc;
                consume();
                consume();
                while (!(peek() == '*' && peek(1) == '/'))
                {
                    if (m_idx >= m_src.size())
                        throw CompileError(start, "unterminated comment");
                    consume();
                }
                consume();
                consume();
            }
            else
            {
                return;
            }
        }
    }

    void readWord()
    {
        std::string word;
        while (isIdentStart(peek()) || isDigit(peek()))
            word.push_back(consume());

        if (const auto keyword = KEYWORDS.find(word); keyword != KEYWORDS.end())
            add(keyword->second);
        else
            add(TokenType::IDENT, word);
    }

    void readNumber()
    {
        std::string digits;
        while (isDigit(peek()))
            digits.push_back(consume());

        if (isIdentStart(peek()))
            throw CompileError(m_loc, std::string("unexpected `") + peek() + "` in a number");
        add(TokenType::INT_LIT, digits);
    }

    void readString()
    {
        std::string text;
        consume();
        while (peek() != '"')
        {
            if (m_idx >= m_src.size())
                throw CompileError(m_start, "unterminated string");

            text.push_back(readCharacter());
        }
        consume();
        add(TokenType::STRING_LIT, text);
    }

    void readChar()
    {
        consume();
        if (m_idx >= m_src.size() || peek() == '\'' || peek() == '\n')
            throw CompileError(m_start, "expected a character after `'`");
        const char c = readCharacter();
        if (peek() != '\'')
        {
            throw CompileError(m_start, "a character literal must be one byte, followed by `'`; "
                                        "use a string for anything longer");
        }
        consume();
        add(TokenType::CHAR_LIT, std::string(1, c));
    }

    // Reads one character of a string or character literal, which may be an escape.
    char readCharacter()
    {
        const Loc loc = m_loc;
        const char c = consume();
        if (c != '\\')
            return c;

        if (m_idx >= m_src.size())
            throw CompileError(m_start, "unterminated string");
        switch (const char escape = consume())
        {
        case 'n':
            return '\n';
        case 't':
            return '\t';
        case 'r':
            return '\r';
        case '0':
            return '\0';
        case '"':
        case '\'':
        case '\\':
            return escape;
        default:
            throw CompileError(loc, std::string("unknown escape `\\") + escape +
                                        "`; expected \\n, \\t, \\r, \\0, \\\", \\' or \\\\");
        }
    }

    void readSymbol()
    {
        for (const auto& [text, type] : SYMBOLS)
        {
            if (m_src.compare(m_idx, text.size(), text) == 0)
            {
                for (size_t i = 0; i < text.size(); i++)
                    consume();
                add(type);
                return;
            }
        }
        throw CompileError(m_start, std::string("unexpected character `") + peek() + "`");
    }

    // Returns '\0' past the end of the file.
    [[nodiscard]] char peek(const size_t offset = 0) const
    {
        return m_idx + offset < m_src.size() ? m_src[m_idx + offset] : '\0';
    }

    char consume()
    {
        const char c = m_src.at(m_idx++);
        if (c == '\n')
        {
            m_loc = {m_loc.file, m_loc.line + 1, 1};
            m_newline = true;
        }
        else
        {
            m_loc.col++;
        }
        return c;
    }

    const std::string m_src;
    size_t m_idx = 0;
    Loc m_loc;
    Loc m_start;                   // where the current token starts
    bool m_newline_before = false; // whether a newline came before the current token
    bool m_newline = false;        // whether a newline was read since the last token
    std::vector<Token> m_tokens;
};
