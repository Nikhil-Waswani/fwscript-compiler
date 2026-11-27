"""
parser.py - Recursive-Descent Syntax Analyzer & AST Builder for FWScript

Grammar:
    Program      -> FIREWALL IDENTIFIER LEFT_BRACE Rules RIGHT_BRACE
    Rules        -> Rule Rules | empty
    Rule         -> Action ProtocolRule SEMICOLON
                  | Action IPRule SEMICOLON
                  | DEFAULT DENY SEMICOLON
    Action       -> ALLOW | DENY
    ProtocolRule -> TCP PORT NUMBER | UDP PORT NUMBER
    IPRule       -> IP IP_ADDRESS
"""

from dataclasses import dataclass, field
from pathlib import Path

from lexer import Token, tokenize


@dataclass(frozen=True)
class ProtocolRuleNode:
    """AST node representing a protocol-and-port firewall rule."""

    action: str
    protocol: str
    port: int
    line: int
    column: int

    def to_dict(self) -> dict:
        return {
            "type": "Rule",
            "rule_kind": "protocol",
            "action": self.action,
            "protocol": self.protocol,
            "port": self.port,
            "line": self.line,
            "column": self.column,
        }


@dataclass(frozen=True)
class IPRuleNode:
    """AST node representing an IP-based firewall rule."""

    action: str
    ip_address: str
    line: int
    column: int

    def to_dict(self) -> dict:
        return {
            "type": "Rule",
            "rule_kind": "ip",
            "action": self.action,
            "ip_address": self.ip_address,
            "line": self.line,
            "column": self.column,
        }


@dataclass(frozen=True)
class DefaultPolicyNode:
    """Internal AST node for a DEFAULT DENY statement during parsing."""

    policy: str
    line: int
    column: int


@dataclass
class ProgramNode:
    """Root AST node representing a complete FWScript firewall program."""

    firewall_name: str
    rules: list[ProtocolRuleNode | IPRuleNode] = field(default_factory=list)
    default_policy: str | None = None
    line: int = 1
    column: int = 1

    def to_dict(self) -> dict:
        return {
            "type": "Program",
            "firewall_name": self.firewall_name,
            "rules": [rule.to_dict() for rule in self.rules],
            "default_policy": self.default_policy,
        }


class ParserError(Exception):
    """Raised when the parser encounters a syntax error."""

    def __init__(self, message: str, line: int, column: int) -> None:
        self.message = message
        self.line = line
        self.column = column
        super().__init__(f"Syntax error at line {line}, column {column}: {message}")


class Parser:
    """Recursive-descent parser for FWScript token streams."""

    def __init__(self, tokens: list[Token], source: str | None = None) -> None:
        self.tokens = tokens
        self.source = source
        self.pos = 0

    def current_token(self) -> Token | None:
        """Inspect the current token without consuming it."""
        if self.pos < len(self.tokens):
            return self.tokens[self.pos]
        return None

    def advance(self) -> Token | None:
        """Consume and return the current token, moving to the next position."""
        token = self.current_token()
        if token is not None:
            self.pos += 1
        return token

    def _eof_position(self) -> tuple[int, int]:
        """Use the actual source end when available, including trailing whitespace."""
        if self.source is not None:
            normalized = self.source.replace("\r\n", "\n").replace("\r", "\n")
            return normalized.count("\n") + 1, len(normalized.rpartition("\n")[2]) + 1
        if not self.tokens:
            return (1, 1)
        last = self.tokens[-1]
        return (last.line, last.column + len(last.value))

    def _error(self, message: str, token: Token | None = None) -> ParserError:
        if token is None:
            line, column = self._eof_position()
        else:
            line, column = token.line, token.column
        return ParserError(message, line, column)

    def match(self, token_type: str, value: str | None = None) -> Token | None:
        """Consume and return the current token if it matches type (and optional value)."""
        token = self.current_token()
        if token is None or token.type != token_type:
            return None
        if value is not None and token.value != value:
            return None
        self.pos += 1
        return token

    def expect(
        self,
        token_type: str,
        value: str | None = None,
        error_message: str | None = None,
    ) -> Token:
        """Require the current token to match type (and optional value), else raise ParserError."""
        token = self.current_token()
        if token is None:
            expected_desc = f"'{value}'" if value else token_type
            msg = error_message or f"expected {expected_desc}, but reached end of input"
            raise self._error(msg, None)

        if token.type != token_type or (value is not None and token.value != value):
            expected_desc = f"'{value}'" if value else token_type
            msg = error_message or f"expected {expected_desc}, but found '{token.value}'"
            raise self._error(msg, token)

        self.pos += 1
        return token

    def parse(self) -> ProgramNode:
        """Parse a complete FWScript program and return its ProgramNode AST."""
        program = self.parse_program()
        extra = self.current_token()
        if extra is not None:
            raise self._error(
                f"unexpected token '{extra.value}' after closing brace '}}'",
                extra,
            )
        return program

    def parse_program(self) -> ProgramNode:
        """Program -> FIREWALL IDENTIFIER LEFT_BRACE Rules RIGHT_BRACE"""
        fw_token = self.expect(
            "KEYWORD",
            "FIREWALL",
            "program must start with the 'FIREWALL' keyword",
        )
        name_token = self.expect(
            "IDENTIFIER",
            error_message=(
                f"a firewall identifier (name) is required after 'FIREWALL', "
                f"but found '{self.current_token().value}'"
                if self.current_token()
                else "a firewall identifier (name) is required after 'FIREWALL'"
            ),
        )
        self.expect(
            "LEFT_BRACE",
            error_message=(
                f"expected opening brace '{{' after firewall name '{name_token.value}', "
                f"but found '{self.current_token().value}'"
                if self.current_token()
                else f"expected opening brace '{{' after firewall name '{name_token.value}'"
            ),
        )

        rules, default_policy = self.parse_rules()

        self.expect(
            "RIGHT_BRACE",
            error_message="missing closing brace '}' at end of firewall block",
        )

        return ProgramNode(
            firewall_name=name_token.value,
            rules=rules,
            default_policy=default_policy,
            line=fw_token.line,
            column=fw_token.column,
        )

    def parse_rules(self) -> tuple[list[ProtocolRuleNode | IPRuleNode], str | None]:
        """Rules -> Rule Rules | empty"""
        rules: list[ProtocolRuleNode | IPRuleNode] = []
        default_policy: str | None = None

        while True:
            token = self.current_token()
            if token is None or token.type == "RIGHT_BRACE":
                break

            parsed = self.parse_rule()
            if isinstance(parsed, DefaultPolicyNode):
                default_policy = parsed.policy
            else:
                rules.append(parsed)

        return rules, default_policy

    def parse_rule(self) -> ProtocolRuleNode | IPRuleNode | DefaultPolicyNode:
        """Rule -> Action ProtocolRule SEMICOLON | Action IPRule SEMICOLON | DEFAULT DENY SEMICOLON"""
        token = self.current_token()
        if token is None:
            raise self._error("unexpected end of input while parsing rule")

        if token.type == "KEYWORD" and token.value == "DEFAULT":
            return self.parse_default_rule()

        if token.type == "KEYWORD" and token.value in ("ALLOW", "DENY"):
            action_token = self.advance()
            next_token = self.current_token()
            if next_token is None:
                raise self._error(
                    f"incomplete rule after '{action_token.value}': expected protocol ('TCP' or 'UDP') or 'IP'",
                    None,
                )

            if next_token.type == "PROTOCOL":
                rule = self.parse_protocol_rule(action_token)
            elif next_token.type == "KEYWORD" and next_token.value == "IP":
                rule = self.parse_ip_rule(action_token)
            else:
                raise self._error(
                    f"invalid rule structure after '{action_token.value}': "
                    f"expected protocol ('TCP' or 'UDP') or 'IP', but found '{next_token.value}'",
                    next_token,
                )

            self._expect_semicolon()
            return rule

        raise self._error(
            f"unexpected token '{token.value}': expected 'ALLOW', 'DENY', 'DEFAULT', or '}}'",
            token,
        )

    def parse_protocol_rule(self, action_token: Token) -> ProtocolRuleNode:
        """ProtocolRule -> (TCP | UDP) PORT NUMBER"""
        protocol_token = self.expect(
            "PROTOCOL",
            error_message="expected protocol 'TCP' or 'UDP'",
        )
        self.expect(
            "KEYWORD",
            "PORT",
            error_message=(
                f"expected 'PORT' after protocol '{protocol_token.value}', "
                f"but found '{self.current_token().value}'"
                if self.current_token()
                else f"expected 'PORT' after protocol '{protocol_token.value}'"
            ),
        )
        port_token = self.expect(
            "NUMBER",
            error_message=(
                f"expected port number after 'PORT', but found '{self.current_token().value}'"
                if self.current_token()
                else "expected port number after 'PORT'"
            ),
        )
        port_error = "port number must be between 0 and 65535"
        try:
            port = int(port_token.value)
        except ValueError:
            raise self._error(port_error, port_token) from None
        if port > 65535:
            raise self._error(port_error, port_token)
        return ProtocolRuleNode(
            action=action_token.value,
            protocol=protocol_token.value,
            port=port,
            line=action_token.line,
            column=action_token.column,
        )

    def parse_ip_rule(self, action_token: Token) -> IPRuleNode:
        """IPRule -> IP IP_ADDRESS"""
        self.expect("KEYWORD", "IP")
        ip_token = self.expect(
            "IP_ADDRESS",
            error_message=(
                f"expected valid IPv4 address after 'IP', but found '{self.current_token().value}'"
                if self.current_token()
                else "expected valid IPv4 address after 'IP'"
            ),
        )
        return IPRuleNode(
            action=action_token.value,
            ip_address=ip_token.value,
            line=action_token.line,
            column=action_token.column,
        )

    def parse_default_rule(self) -> DefaultPolicyNode:
        """DEFAULT DENY SEMICOLON"""
        default_token = self.expect("KEYWORD", "DEFAULT")
        next_token = self.current_token()
        if next_token is None:
            raise self._error("expected 'DENY' after 'DEFAULT'", None)
        if next_token.type != "KEYWORD" or next_token.value != "DENY":
            raise self._error(
                f"invalid default policy '{next_token.value}': only 'DEFAULT DENY;' is permitted",
                next_token,
            )
        self.advance()
        self._expect_semicolon()
        return DefaultPolicyNode(
            policy="DENY",
            line=default_token.line,
            column=default_token.column,
        )

    def _expect_semicolon(self) -> Token:
        token = self.current_token()
        if token is None:
            raise self._error("missing semicolon ';' at end of statement", None)
        if token.type != "SEMICOLON":
            raise self._error(
                f"missing semicolon ';' (expected ';' before '{token.value}')",
                token,
            )
        self.pos += 1
        return token


def parse(tokens: list[Token], source: str | None = None) -> ProgramNode:
    """Parse a list of FWScript tokens into a ProgramNode AST."""
    return Parser(tokens, source).parse()


def parse_source(source: str) -> ProgramNode:
    """Lex and parse FWScript source code into a ProgramNode AST."""
    tokens = tokenize(source)
    return parse(tokens, source)


def format_ast_tree(program: ProgramNode) -> str:
    """Format a ProgramNode AST into a readable tree-style string."""
    lines = [
        "PROGRAM",
        f"  FIREWALL: {program.firewall_name}",
    ]
    for rule in program.rules:
        lines.append("    RULE")
        lines.append(f"      ACTION: {rule.action}")
        if isinstance(rule, ProtocolRuleNode):
            lines.append(f"      PROTOCOL: {rule.protocol}")
            lines.append(f"      PORT: {rule.port}")
        else:
            lines.append(f"      IP: {rule.ip_address}")

    if program.default_policy is not None:
        lines.append(f"    DEFAULT POLICY: {program.default_policy}")

    return "\n".join(lines)


def main() -> None:
    """Parse examples/sample.fw and print the resulting AST tree."""
    sample_path = Path(__file__).resolve().parent / "examples" / "sample.fw"
    source = sample_path.read_text(encoding="utf-8")
    ast = parse_source(source)
    print(format_ast_tree(ast))


if __name__ == "__main__":
    main()
