"""
simulator.py - Software-Only Firewall Traffic Simulator for FWScript

Simulates network packets against an FWScript IR using top-to-bottom
first-match evaluation. IP rules match the packet's source IP address.
This simulator never reads or modifies any real OS firewall settings.
"""

from pathlib import Path

from ir import generate_ir_from_source


SAMPLE_PACKETS = [
    {"packet_number": 1, "protocol": "TCP", "port": 443, "source_ip": "192.168.1.10"},
    {"packet_number": 2, "protocol": "TCP", "port": 23, "source_ip": "192.168.1.10"},
    {"packet_number": 3, "protocol": "UDP", "port": 53, "source_ip": "192.168.1.10"},
    {"packet_number": 4, "protocol": "TCP", "port": 80, "source_ip": "192.168.1.10"},
    {"packet_number": 5, "protocol": "TCP", "port": 443, "source_ip": "192.168.1.50"},
]


def _format_rule(index: int, rule: dict) -> str:
    if rule["type"] == "PROTOCOL":
        return f"Rule #{index}: {rule['action']} {rule['protocol']} PORT {rule['port']}"
    return f"Rule #{index}: {rule['action']} IP {rule['ip']}"


def evaluate_packet(ir: dict, packet: dict) -> dict:
    """Evaluate a single packet against an FWScript IR using first-match order."""
    packet_number = packet.get("packet_number", 1)
    protocol = str(packet["protocol"]).upper()
    port = int(packet["port"])
    source_ip = str(packet["source_ip"])

    for index, rule in enumerate(ir.get("rules", []), start=1):
        if rule["type"] == "PROTOCOL":
            if rule["protocol"].upper() == protocol and int(rule["port"]) == port:
                rule_desc = _format_rule(index, rule)
                return {
                    "packet_number": packet_number,
                    "protocol": protocol,
                    "port": port,
                    "source_ip": source_ip,
                    "decision": rule["action"],
                    "matching_rule": rule_desc,
                    "explanation": (
                        f"Matched {rule_desc} (first-match order) for {protocol} destination port {port}."
                    ),
                }
        elif rule["type"] == "IP":
            if rule["ip"] == source_ip:
                rule_desc = _format_rule(index, rule)
                return {
                    "packet_number": packet_number,
                    "protocol": protocol,
                    "port": port,
                    "source_ip": source_ip,
                    "decision": rule["action"],
                    "matching_rule": rule_desc,
                    "explanation": (
                        f"Matched {rule_desc} against packet source IP {source_ip}."
                    ),
                }

    default_policy = ir.get("default_policy") or "DENY"
    return {
        "packet_number": packet_number,
        "protocol": protocol,
        "port": port,
        "source_ip": source_ip,
        "decision": default_policy,
        "matching_rule": "DEFAULT POLICY",
        "explanation": (
            f"No explicit rule matched; applied default policy ({default_policy})."
        ),
    }


def simulate_traffic(ir: dict, packets: list[dict] | None = None) -> list[dict]:
    """Simulate a list of packets (defaults to SAMPLE_PACKETS) against an IR."""
    packet_list = SAMPLE_PACKETS if packets is None else packets
    results: list[dict] = []

    for idx, packet in enumerate(packet_list, start=1):
        packet_with_num = {"packet_number": packet.get("packet_number", idx), **packet}
        results.append(evaluate_packet(ir, packet_with_num))

    return results


def main() -> None:
    """Run traffic simulation on examples/sample.fw using SAMPLE_PACKETS."""
    sample_path = Path(__file__).resolve().parent / "examples" / "sample.fw"
    ir = generate_ir_from_source(sample_path.read_text(encoding="utf-8"))
    for res in simulate_traffic(ir):
        print(
            f"Packet {res['packet_number']}: {res['protocol']} port {res['port']} "
            f"from {res['source_ip']} -> {res['decision']} ({res['matching_rule']})"
        )


if __name__ == "__main__":
    main()
