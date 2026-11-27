"""
ir.py - Intermediate Representation (IR) Generator for FWScript

Converts a parsed ProgramNode AST into a normalized dictionary-based IR
suitable for optimization and traffic simulation.
"""

from pathlib import Path

from parser import IPRuleNode, ProgramNode, ProtocolRuleNode, parse_source


def generate_ir(program: ProgramNode) -> dict:
    """Convert a ProgramNode AST into an intermediate representation dictionary."""
    ir_rules: list[dict] = []

    for rule in program.rules:
        if isinstance(rule, ProtocolRuleNode):
            ir_rules.append(
                {
                    "action": rule.action,
                    "type": "PROTOCOL",
                    "protocol": rule.protocol,
                    "port": rule.port,
                }
            )
        elif isinstance(rule, IPRuleNode):
            ir_rules.append(
                {
                    "action": rule.action,
                    "type": "IP",
                    "ip": rule.ip_address,
                }
            )
        else:
            raise TypeError(f"Unsupported AST rule node: {type(rule).__name__}")

    return {
        "firewall": program.firewall_name,
        "rules": ir_rules,
        "default_policy": program.default_policy,
    }


def generate_ir_from_source(source: str) -> dict:
    """Lex, parse, and generate IR from FWScript source code."""
    program = parse_source(source)
    return generate_ir(program)


def main() -> None:
    """Generate and print IR for examples/sample.fw."""
    import json

    sample_path = Path(__file__).resolve().parent / "examples" / "sample.fw"
    source = sample_path.read_text(encoding="utf-8")
    ir = generate_ir_from_source(source)
    print(json.dumps(ir, indent=2))


if __name__ == "__main__":
    main()
