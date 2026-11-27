"""
lexer.py - Lexical Analyzer for FWScript (Firewall Rule Compiler)

Converts FWScript source code into a sequence of Token objects while
tracking 1-based line and column positions.
"""

from dataclasses import dataclass
from pathlib import Path
import re


KEYWORDS = frozenset({"FIREWALL", "ALLOW", "DENY", "DEFAULT", "PORT", "IP"})
PROTOCOLS = frozenset({"TCP", "UDP"})

_OCTET = r"(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])"

_TOKEN_SPECIFICATION = [
    ("IP_ADDRESS", rf"{_OCTET}(?:\.{_OCTET}){{3}}(?![\d.])"),
    ("INVALID_IP", r"\d+(?:\.\d+)+"),
    ("NUMBER", r"\d+"),
    ("WORD", r"[A-Za-z_][A-Za-z0-9_]*"),
    ("LEFT_BRACE", r"\{"),
    ("RIGHT_BRACE", r"\}"),
    ("SEMICOLON", r";"),
    ("NEWLINE", r"\r\n|[\r\n]"),
    ("WHITESPACE", r"[ \t]+"),
    ("MISMATCH", r"."),
]

_MASTER_REGEX = re.compile(
    "|".join(f"(?P<{name}>{pattern})" for name, pattern in _TOKEN_SPECIFICATION)
)


@dataclass(frozen=True)
class Token:
    """Represents a single lexical token in FWScript."""

    type: str
    value: str
    line: int
    column: int

    def to_dict(self) -> dict:
        """Return a JSON-serializable dictionary representation of the token."""
        return {
            "type": self.type,
            "value": self.value,
            "line": self.line,
            "column": self.column,
        }


class LexerError(Exception):
    """Raised when the lexer encounters an invalid character or malformed token."""

    def __init__(self, message: str, line: int, column: int) -> None:
        self.message = message
        self.line = line
        self.column = column
        super().__init__(f"Lexical error at line {line}, column {column}: {message}")


class Lexer:
    """Regex-based lexical analyzer for FWScript source code."""

    def tokenize(self, source: str) -> list[Token]:
        """Scan source code and return a list of recognized Token objects."""
        tokens: list[Token] = []
        line = 1
        line_start = 0

        for match in _MASTER_REGEX.finditer(source):
            kind = match.lastgroup
            value = match.group()
            column = match.start() - line_start + 1

            if kind == "NEWLINE":
                line += 1
                line_start = match.end()
            elif kind == "WHITESPACE":
                continue
            elif kind == "WORD":
                if value in KEYWORDS:
                    token_type = "KEYWORD"
                elif value in PROTOCOLS:
                    token_type = "PROTOCOL"
                else:
                    token_type = "IDENTIFIER"
                tokens.append(Token(token_type, value, line, column))
            elif kind == "INVALID_IP":
                raise LexerError(f"invalid IPv4 address '{value}'", line, column)
            elif kind == "MISMATCH":
                raise LexerError(f"unexpected character {value!r}", line, column)
            else:
                tokens.append(Token(kind, value, line, column))

        return tokens


def tokenize(source: str) -> list[Token]:
    """Convenience function to tokenize a FWScript source string."""
    return Lexer().tokenize(source)


def main() -> None:
    """Run the lexer against examples/sample.fw and print the resulting tokens."""
    sample_path = Path(__file__).resolve().parent / "examples" / "sample.fw"
    source = sample_path.read_text(encoding="utf-8")
    tokens = tokenize(source)
    for index, token in enumerate(tokens, start=1):
        print(f"{index:>2}. {token.type:<12} {token.value:<16} (line {token.line}, col {token.column})")


if __name__ == "__main__":
    main()
