"""
optimizer.py - Basic Safe Code Optimizer for FWScript Intermediate Representation

Performs conservative, behavior-preserving checks under first-match semantics:
1. Exact duplicate rule detection and safe removal.
2. Unreachable / shadowed rule detection (reported with warnings).
3. Preserves original rule order and default policy.
"""

import copy
from pathlib import Path

from ir import generate_ir_from_source


def format_ir_rule(rule: dict) -> str:
    """Format an IR rule dictionary as a human-readable string."""
    if rule["type"] == "PROTOCOL":
        return f"{rule['action']} {rule['protocol']} PORT {rule['port']}"
    return f"{rule['action']} IP {rule['ip']}"


def _rule_selector_key(rule: dict) -> tuple:
    """Return a hashable key representing the exact traffic matched by a rule."""
    if rule["type"] == "PROTOCOL":
        return ("PROTOCOL", rule["protocol"], rule["port"])
    return ("IP", rule["ip"])


def optimize_ir(ir: dict) -> dict:
    """Analyze and safely optimize an FWScript IR dictionary.

    - Exact duplicates (identical selector and identical action) are safely removed.
    - Shadowed rules with a different action but an identical earlier selector are
      detected and reported as unreachable warnings without modifying rule order
      or altering semantics.
    """
    original_rules = copy.deepcopy(ir.get("rules", []))
    optimized_rules: list[dict] = []
    first_by_selector: dict[tuple, tuple[int, str]] = {}
    first_by_rule: dict[tuple, int] = {}

    duplicate_rules: list[dict] = []
    shadowed_rules: list[dict] = []
    messages: list[str] = []

    for index, rule in enumerate(original_rules, start=1):
        key = _rule_selector_key(rule)
        action = rule["action"]
        rule_key = (*key, action)
        rule_text = format_ir_rule(rule)

        if rule_key in first_by_rule:
            first_index = first_by_rule[rule_key]
            duplicate_rules.append(
                {
                    "rule_number": index,
                    "rule": rule_text,
                    "duplicate_of": first_index,
                    "message": (
                        f"Removed duplicate rule #{index} ({rule_text}); "
                        f"identical to rule #{first_index}."
                    ),
                }
            )
            messages.append(duplicate_rules[-1]["message"])
            continue

        if key in first_by_selector:
            first_index, first_text = first_by_selector[key]
            shadowed_rules.append(
                {
                    "rule_number": index,
                    "rule": rule_text,
                    "shadowed_by": first_index,
                    "shadowing_rule": first_text,
                    "message": (
                        f"Warning: Rule #{index} ({rule_text}) is shadowed and unreachable "
                        f"because earlier rule #{first_index} ({first_text}) already matches all the same traffic."
                    ),
                }
            )
            messages.append(
                f"Shadowed rule detected at #{index} ({rule_text}): shadowed by earlier rule #{first_index} ({first_text}). Kept with warning."
            )
        first_by_selector.setdefault(key, (index, rule_text))
        first_by_rule[rule_key] = index
        optimized_rules.append(copy.deepcopy(rule))

    if not messages:
        messages.append(
            f"No duplicate or shadowed rules detected. All {len(original_rules)} rule(s) are already optimal."
        )

    optimized_ir = {
        "firewall": ir.get("firewall"),
        "rules": optimized_rules,
        "default_policy": ir.get("default_policy"),
    }

    return {
        "original_ir": {
            "firewall": ir.get("firewall"),
            "rules": original_rules,
            "default_policy": ir.get("default_policy"),
        },
        "optimized_ir": optimized_ir,
        "report": {
            "original_rule_count": len(original_rules),
            "optimized_rule_count": len(optimized_rules),
            "duplicate_rules_removed": len(duplicate_rules),
            "shadowed_rules_detected": len(shadowed_rules),
            "duplicate_rules": duplicate_rules,
            "shadowed_rules": shadowed_rules,
            "messages": messages,
        },
    }


def main() -> None:
    """Optimize the IR for examples/sample.fw and print the report."""
    import json

    sample_path = Path(__file__).resolve().parent / "examples" / "sample.fw"
    ir = generate_ir_from_source(sample_path.read_text(encoding="utf-8"))
    result = optimize_ir(ir)
    print(json.dumps(result["report"], indent=2))


if __name__ == "__main__":
    main()
